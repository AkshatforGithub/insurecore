import { z } from "zod";
import { audit, q, q1, tx } from "./db";
import { ApiError, conflict, forbidden, notFound } from "./http";
import { personView, type User } from "./auth";
import { addDays, priceQuote, proRata, today, type QuoteInputs, type RuleFactors } from "./rating";
import { canActFor, createQuote } from "./quotes";
import { charge } from "./sandbox";
import { notify } from "./notify";

export const RENEWAL_WINDOW_DAYS = 60;

const POLICY_SELECT = `
  SELECT p.*, u.name AS holder_name, pr.name AS product_name, r.version AS rule_version,
         CASE WHEN p.status <> 'active' THEN p.status WHEN p.expiry_date < current_date THEN 'expired'
              WHEN p.effective_date > current_date THEN 'upcoming' ELSE 'active' END AS live_status,
         (p.expiry_date - current_date) AS days_left,
         (SELECT json_agg(json_build_object('code', pc.coverage_code, 'name', c.name, 'kind', c.kind, 'limit', pc.limit_amount, 'deductible', pc.deductible) ORDER BY c.kind DESC, c.code)
            FROM policy_coverages pc JOIN coverages c ON c.product_code = p.product_code AND c.code = pc.coverage_code WHERE pc.policy_id = p.id) AS coverages
  FROM policies p JOIN users u ON u.id = p.holder_id JOIN products pr ON pr.code = p.product_code JOIN rating_rules r ON r.id = p.rule_id`;

export async function listPolicies(user: User) {
  if (user.role === "policyholder") return q(`${POLICY_SELECT} WHERE p.holder_id = $1 ORDER BY p.issued_at DESC`, [user.id]);
  if (user.role === "agent") return q(`${POLICY_SELECT} WHERE p.agent_id = $1 ORDER BY p.issued_at DESC`, [user.id]);
  return q(`${POLICY_SELECT} ORDER BY p.issued_at DESC LIMIT 200`);
}

export async function getPolicy(user: User, id: string) {
  const p = await q1(`${POLICY_SELECT} WHERE p.id = $1`, [id]);
  if (!p) throw notFound("Policy");
  if (["policyholder", "agent"].includes(user.role) && !(await canActFor(user, p.holder_id))) throw forbidden();
  const [endorsements, claims, renewal, holder] = await Promise.all([
    q("SELECT * FROM endorsements WHERE policy_id = $1 ORDER BY created_at DESC", [id]),
    q("SELECT id, coverage_code, loss_date, amount_claimed, status, created_at FROM claims WHERE policy_id = $1 ORDER BY created_at DESC", [id]),
    q1("SELECT id, status, total_premium, valid_until FROM quotes WHERE renewal_of = $1 AND status IN ('quoted','referred','accepted')", [id]),
    q1("SELECT id, name, email, phone, national_id, kyc_status FROM users WHERE id = $1", [p.holder_id]),
  ]);
  return { ...p, holder: personView(user, holder as { id: string }), endorsements, claims, renewal };
}

const endorseSchema = z.object({
  version: z.coerce.number().int(),
  sum_insured: z.union([z.string(), z.number()]).transform(String).pipe(z.string().regex(/^\d+(\.\d{1,2})?$/)).optional(),
  addons: z.array(z.string()).max(5).optional(),
  effective_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** Mid-term change. Optimistic locking on policies.version stops two edits from overwriting each other. */
export async function endorsePolicy(user: User, id: string, raw: unknown) {
  const b = endorseSchema.parse(raw);
  if (b.sum_insured === undefined && b.addons === undefined) throw new ApiError(400, "invalid_input", "Change the sum insured or the add-ons");
  return tx(async (c) => {
    const p = await q1("SELECT * FROM policies WHERE id = $1 FOR UPDATE", [id], c);
    if (!p) throw notFound("Policy");
    if (!(await canActFor(user, p.holder_id, c))) throw forbidden();
    if (p.version !== b.version) throw conflict("The policy changed since you loaded it; reload and try again", "stale_version", { current_version: p.version });
    const changeDate = b.effective_date ?? today();
    if (p.status !== "active" || p.expiry_date < today()) throw conflict("Only in-force policies can be endorsed", "policy_not_active");
    if (changeDate < today()) throw new ApiError(400, "invalid_input", "Endorsements cannot be backdated");

    const rule = await q1<{ factors: RuleFactors }>("SELECT factors FROM rating_rules WHERE id = $1", [p.rule_id], c);
    const before = p.inputs as QuoteInputs;
    const after: QuoteInputs = { ...before, sum_insured: b.sum_insured ?? before.sum_insured, addons: b.addons ? [...new Set(b.addons)].sort() : before.addons };
    const priced = priceQuote(rule!.factors, after);
    if (priced.referralReasons.length) throw conflict(`This change needs underwriting: ${priced.referralReasons.join("; ")}`, "needs_underwriting");
    const delta = proRata(p.annual_premium, priced.net, p.effective_date, p.expiry_date, changeDate);

    const removed = before.addons.filter((a) => !after.addons.includes(a));
    if (removed.length) {
      const used = await q1("SELECT 1 FROM claims WHERE policy_id = $1 AND coverage_code = ANY($2) AND status <> 'withdrawn' LIMIT 1", [id, removed], c);
      if (used) throw conflict("A coverage with claims on it cannot be removed", "coverage_in_use");
      await c.query("DELETE FROM policy_coverages WHERE policy_id = $1 AND coverage_code = ANY($2)", [id, removed]);
    }
    await c.query(
      `INSERT INTO policy_coverages (policy_id, coverage_code, limit_amount, deductible)
       SELECT $1, code, COALESCE(limit_amount, $3), deductible FROM coverages WHERE product_code = $2 AND (kind = 'primary' OR code = ANY($4))
       ON CONFLICT (policy_id, coverage_code) DO UPDATE SET limit_amount = EXCLUDED.limit_amount`,
      [id, p.product_code, after.sum_insured, after.addons]);
    const updated = await q1(
      "UPDATE policies SET inputs = $2, sum_insured = $3, annual_premium = $4, version = version + 1 WHERE id = $1 RETURNING *",
      [id, after, after.sum_insured, priced.net], c);
    const end = await q1(
      `INSERT INTO endorsements (policy_id, effective_date, change, before, after, old_premium, new_premium, premium_delta, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [id, changeDate, { sum_insured: b.sum_insured, addons: b.addons }, before, after, p.annual_premium, priced.net, delta, user.id], c);
    if (Number(delta) !== 0) {
      const kind = Number(delta) > 0 ? "endorsement" : "refund";
      const { providerRef } = await charge(delta, `end-${end!.id}`);
      await c.query(
        "INSERT INTO premium_payments (idempotency_key, policy_id, kind, amount, provider_ref, status) VALUES ($1,$2,$3,$4,$5,'succeeded')",
        [`end-${end!.id}`, id, kind, delta, providerRef]);
    }
    await audit(c, "policy", id, "endorsed", user.id, { endorsement: end!.id, delta, version: updated!.version });
    await notify(c, p.holder_id, `Policy ${id} updated`, `Change from ${changeDate}. Premium adjustment: ${delta}.`);
    return { policy: updated, endorsement: end };
  });
}

/** Renewal offer priced on today's active rule, one year older, with this term's claims counted. */
export async function renewPolicy(user: User, id: string) {
  return tx(async (c) => {
    const p = await q1("SELECT * FROM policies WHERE id = $1 FOR UPDATE", [id], c);
    if (!p) throw notFound("Policy");
    if (!(await canActFor(user, p.holder_id, c))) throw forbidden();
    if (p.status !== "active" || p.expiry_date < today()) throw conflict("Only in-force policies can be renewed", "policy_not_active");
    if (addDays(p.expiry_date, -RENEWAL_WINDOW_DAYS) > today()) throw conflict(`Renewal opens ${RENEWAL_WINDOW_DAYS} days before expiry (${addDays(p.expiry_date, -RENEWAL_WINDOW_DAYS)})`, "renewal_not_open");
    const claims = await q1<{ n: number }>("SELECT count(*)::int AS n FROM claims WHERE policy_id = $1 AND status IN ('approved','settled')", [id], c);
    const inp = p.inputs as QuoteInputs;
    return createQuote(
      user,
      { ...inp, product_code: p.product_code, holder_id: p.holder_id, age: Math.min(100, inp.age + 1), prior_claims: inp.prior_claims + claims!.n },
      { renewalOf: id, validUntil: p.expiry_date, db: c });
  });
}
