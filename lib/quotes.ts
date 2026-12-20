import { z } from "zod";
import { audit, q, q1, tx, type Db } from "./db";
import { ApiError, conflict, forbidden, notFound } from "./http";
import type { User } from "./auth";
import { addDays, priceQuote, termEnd, today, type QuoteInputs, type RuleFactors } from "./rating";
import { charge, ProviderError, verifyIdentity, type Simulate } from "./sandbox";
import { notify } from "./notify";

export const QUOTE_VALID_DAYS = 30;

const amount = z.union([z.string(), z.number()]).transform((v) => String(v)).pipe(z.string().regex(/^\d+(\.\d{1,2})?$/, "Use a positive amount with up to 2 decimals"));
export const quoteInputSchema = z.object({
  sum_insured: amount,
  age: z.coerce.number().int(),
  region: z.string().min(1),
  prior_claims: z.coerce.number().int().min(0).max(20),
  addons: z.array(z.string()).max(5).default([]),
});
const createSchema = quoteInputSchema.extend({ product_code: z.string(), holder_id: z.string().optional() });

export type Rule = { id: string; product_code: string; version: number; factors: RuleFactors };
export const activeRule = (product: string, db?: Db) =>
  q1<Rule>("SELECT id, product_code, version, factors FROM rating_rules WHERE product_code = $1 AND status = 'active'", [product], db);

/** Who may act for a policyholder: the holder, their servicing agent, or an admin. */
export async function canActFor(user: User, holderId: string, db?: Db) {
  if (user.role === "admin" || user.id === holderId) return true;
  if (user.role !== "agent") return false;
  return !!(await q1("SELECT 1 FROM users WHERE id = $1 AND agent_id = $2", [holderId, user.id], db));
}

/** Prices without saving, for the live breakdown in the quote builder. */
export async function previewQuote(raw: unknown) {
  const b = createSchema.parse(raw);
  const rule = await activeRule(b.product_code);
  if (!rule) throw notFound("Product");
  const p = priceQuote(rule.factors, { sum_insured: b.sum_insured, age: b.age, region: b.region, prior_claims: b.prior_claims, addons: [...new Set(b.addons)].sort() });
  return { ...p, rule_id: rule.id, rule_version: rule.version, status: p.referralReasons.length ? "referred" : "quoted" };
}

export async function createQuote(user: User, raw: unknown, opts: { renewalOf?: string; validUntil?: string; db?: Db } = {}) {
  const b = createSchema.parse(raw);
  const holderId = user.role === "policyholder" ? user.id : b.holder_id;
  if (!holderId) throw new ApiError(400, "invalid_input", "holder_id is required");
  const holder = await q1<{ role: string }>("SELECT role FROM users WHERE id = $1", [holderId], opts.db);
  if (!holder || holder.role !== "policyholder") throw notFound("Policyholder");
  if (!(await canActFor(user, holderId, opts.db))) throw forbidden("You can only quote for your own clients");
  const rule = await activeRule(b.product_code, opts.db);
  if (!rule) throw notFound("Product");
  const inputs: QuoteInputs = { sum_insured: b.sum_insured, age: b.age, region: b.region, prior_claims: b.prior_claims, addons: [...new Set(b.addons)].sort() };
  const p = priceQuote(rule.factors, inputs);
  const status = p.referralReasons.length ? "referred" : "quoted";
  const run = async (db: Db) => {
    const quote = await q1(
      `INSERT INTO quotes (holder_id, created_by, product_code, rule_id, inputs, breakdown, net_premium, tax, total_premium, risk_score, referral_reasons, status, renewal_of, valid_until)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [holderId, user.id, b.product_code, rule.id, inputs, p.breakdown, p.net, p.tax, p.total, p.riskScore, p.referralReasons, status,
        opts.renewalOf ?? null, opts.validUntil ?? addDays(today(), QUOTE_VALID_DAYS)], db);
    await audit(db, "quote", quote!.id, status === "referred" ? "referred" : "quoted", user.id, { rule: rule.id, total: p.total, risk_score: p.riskScore });
    if (status === "referred") await notify(db, holderId, `Quote ${quote!.id} is with an underwriter`, `Your quote needs an underwriter's review: ${p.referralReasons.join("; ")}.`);
    return quote!;
  };
  return opts.db ? run(opts.db) : tx(run);
}

const decisionSchema = z.object({ decision: z.enum(["approve", "decline"]), note: z.string().trim().min(3, "Add a short note").max(500) });

export async function decideQuote(user: User, id: string, raw: unknown) {
  const b = decisionSchema.parse(raw);
  return tx(async (c) => {
    const qt = await q1("SELECT * FROM quotes WHERE id = $1 FOR UPDATE", [id], c);
    if (!qt) throw notFound("Quote");
    if (qt.status !== "referred") throw conflict(`Quote is ${qt.status}, not referred`, "invalid_transition");
    const status = b.decision === "approve" ? "quoted" : "declined";
    const out = await q1("UPDATE quotes SET status = $2, uw_by = $3, uw_note = $4 WHERE id = $1 RETURNING *", [id, status, user.id, b.note], c);
    await audit(c, "quote", id, b.decision === "approve" ? "uw_approved" : "uw_declined", user.id, { note: b.note });
    await notify(c, qt.holder_id, `Quote ${id} ${b.decision === "approve" ? "approved" : "declined"}`, b.note);
    return out;
  });
}

const acceptSchema = z.object({
  idempotency_key: z.string().min(8).max(100),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  simulate: z.enum(["ok", "fail", "timeout"]).optional(),
});

async function policyForPayment(key: string) {
  const pay = await q1<{ policy_id: string; quote_id: string }>("SELECT policy_id, quote_id FROM premium_payments WHERE idempotency_key = $1", [key]);
  return pay ? { policy: await q1("SELECT * FROM policies WHERE id = $1", [pay.policy_id]), replay: true, quoteId: pay.quote_id } : null;
}

/** Runs the mock identity check once per person; a failed result blocks purchase. */
async function ensureKyc(holderId: string) {
  const u = await q1<{ kyc_status: string; national_id: string }>("SELECT kyc_status, national_id FROM users WHERE id = $1", [holderId]);
  if (u!.kyc_status === "verified") return;
  const r = await verifyIdentity(u!.national_id);
  await tx(async (c) => {
    await c.query("INSERT INTO kyc_checks (user_id, result, reason) VALUES ($1, $2, $3)", [holderId, r.result, r.reason]);
    await c.query("UPDATE users SET kyc_status = $2 WHERE id = $1", [holderId, r.result]);
    await audit(c, "user", holderId, `kyc_${r.result}`, null, { reason: r.reason });
  });
  if (r.result !== "verified") throw new ApiError(422, "kyc_failed", `Identity check failed: ${r.reason}`);
}

/** Accept → identity check → premium charge → issue policy. Charge and issue commit together. */
export async function acceptQuote(user: User, id: string, raw: unknown) {
  const b = acceptSchema.parse(raw);
  const prior = await policyForPayment(b.idempotency_key);
  if (prior) {
    if (prior.quoteId !== id) throw conflict("Idempotency key was already used for another quote", "key_reused");
    return prior;
  }
  const qt = await q1("SELECT holder_id FROM quotes WHERE id = $1", [id]);
  if (!qt) throw notFound("Quote");
  if (qt.holder_id !== user.id) throw forbidden("Only the policyholder can accept and pay for a quote");
  await ensureKyc(user.id);

  return tx(async (c) => {
    const quote = await q1("SELECT * FROM quotes WHERE id = $1 FOR UPDATE", [id], c);
    if (quote!.status === "accepted") {
      const again = await q1("SELECT policy_id FROM premium_payments WHERE idempotency_key = $1", [b.idempotency_key], c);
      if (again) return { policy: await q1("SELECT * FROM policies WHERE id = $1", [again.policy_id], c), replay: true };
      throw conflict("Quote was already accepted", "already_accepted");
    }
    if (quote!.status !== "quoted") throw conflict(`Quote is ${quote!.status} and cannot be accepted`, "invalid_transition");
    if (quote!.valid_until < today()) throw conflict(`Quote expired on ${quote!.valid_until}`, "quote_expired");
    const rule = await q1("SELECT status FROM rating_rules WHERE id = $1", [quote!.rule_id], c);
    if (!quote!.renewal_of && rule!.status !== "active") throw conflict("Rates changed since this quote; ask for a new quote", "rule_retired");

    const product = await q1<{ term_months: number }>("SELECT term_months FROM products WHERE code = $1", [quote!.product_code], c);
    let effective = b.start_date ?? today();
    if (quote!.renewal_of) {
      const old = await q1<{ expiry_date: string }>("SELECT expiry_date FROM policies WHERE id = $1", [quote!.renewal_of], c);
      effective = addDays(old!.expiry_date, 1);
    } else if (effective < today() || effective > addDays(today(), 60)) {
      throw new ApiError(400, "invalid_input", "Start date must be between today and 60 days from now");
    }
    const expiry = termEnd(effective, product!.term_months);

    let providerRef: string;
    try {
      ({ providerRef } = await charge(quote!.total_premium, b.idempotency_key, b.simulate as Simulate | undefined));
    } catch (e) {
      if (e instanceof ProviderError) throw new ApiError(402, "payment_failed", e.message);
      throw e;
    }
    const inputs = quote!.inputs as QuoteInputs;
    const policy = await q1(
      `INSERT INTO policies (holder_id, agent_id, product_code, quote_id, rule_id, inputs, sum_insured, annual_premium, effective_date, expiry_date, renewed_from)
       SELECT $1, u.agent_id, $2, $3, $4, $5, $6, $7, $8, $9, $10 FROM users u WHERE u.id = $1 RETURNING *`,
      [quote!.holder_id, quote!.product_code, id, quote!.rule_id, inputs, inputs.sum_insured, quote!.net_premium, effective, expiry, quote!.renewal_of], c);
    await c.query(
      `INSERT INTO policy_coverages (policy_id, coverage_code, limit_amount, deductible)
       SELECT $1, code, COALESCE(limit_amount, $3), deductible FROM coverages
       WHERE product_code = $2 AND (kind = 'primary' OR code = ANY($4))`,
      [policy!.id, quote!.product_code, inputs.sum_insured, inputs.addons]);
    await c.query(
      "INSERT INTO premium_payments (idempotency_key, quote_id, policy_id, kind, amount, provider_ref, status) VALUES ($1,$2,$3,'premium',$4,$5,'succeeded')",
      [b.idempotency_key, id, policy!.id, quote!.total_premium, providerRef]);
    await c.query("UPDATE quotes SET status = 'accepted' WHERE id = $1", [id]);
    await audit(c, "policy", policy!.id, "issued", user.id, { quote: id, premium: quote!.total_premium, renewal_of: quote!.renewal_of });
    await notify(c, quote!.holder_id, `Policy ${policy!.id} issued`, `Cover runs ${effective} to ${expiry}. Premium paid: ${quote!.total_premium}.`);
    return { policy, replay: false };
  });
}

export async function listQuotes(user: User, status?: string) {
  const where: string[] = [];
  const args: unknown[] = [];
  if (user.role === "policyholder") { args.push(user.id); where.push(`q.holder_id = $${args.length}`); }
  else if (user.role === "agent") { args.push(user.id); where.push(`u.agent_id = $${args.length}`); }
  else if (!["underwriter", "admin"].includes(user.role)) throw forbidden();
  if (status) { args.push(status); where.push(`q.status = $${args.length}`); }
  return q(
    `SELECT q.*, u.name AS holder_name, p.name AS product_name, r.version AS rule_version
     FROM quotes q JOIN users u ON u.id = q.holder_id JOIN products p ON p.code = q.product_code JOIN rating_rules r ON r.id = q.rule_id
     ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY q.created_at DESC LIMIT 100`, args);
}
