import { createHash } from "node:crypto";
import { z } from "zod";
import { audit, pool, q, q1, tx, type Db } from "./db";
import { ApiError, conflict, forbidden, notFound } from "./http";
import { personView, type User } from "./auth";
import { addDays, checkEligibility, payable, today } from "./rating";
import { canActFor } from "./quotes";
import { notify } from "./notify";

export const COSIGN_LIMIT = "10000.00"; // approvals paying more than this need a second officer
export const APPEAL_WINDOW_DAYS = 30;
export const MAX_DOC_BYTES = 2 * 1024 * 1024;
export const ALLOWED_MIME = ["application/pdf", "image/png", "image/jpeg", "text/plain"];
const OPEN = ["incomplete", "under_review", "awaiting_cosign", "appealed"];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Claim = Record<string, any>;

/** Least-loaded claims officer, optionally skipping one (an appeal goes to someone new). */
async function pickOfficer(db: Db, exclude: string | null = null) {
  await db.query("SELECT pg_advisory_xact_lock(4201)");
  const r = await q1<{ id: string }>(
    `SELECT u.id FROM users u LEFT JOIN claims c ON c.assigned_officer = u.id AND c.status = ANY($1)
     WHERE u.role = 'claims_officer' AND u.id IS DISTINCT FROM $2 GROUP BY u.id ORDER BY count(c.id), u.id LIMIT 1`, [OPEN, exclude], db);
  return r?.id ?? null;
}

async function missingDocs(db: Db, claim: Claim) {
  const r = await q1<{ missing: string[] }>(
    `SELECT ARRAY(SELECT unnest(cv.required_docs) EXCEPT SELECT d.doc_type FROM documents d WHERE d.claim_id = $1) AS missing
     FROM policies p JOIN coverages cv ON cv.product_code = p.product_code AND cv.code = $3 WHERE p.id = $2`,
    [claim.id, claim.policy_id, claim.coverage_code], db);
  return (r?.missing ?? []).sort();
}

const submitSchema = z.object({
  policy_id: z.string(),
  coverage_code: z.string(),
  loss_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
  cause: z.string(),
  description: z.string().trim().min(10, "Describe what happened (10+ characters)").max(2000),
  amount_claimed: z.union([z.string(), z.number()]).transform(String).pipe(z.string().regex(/^\d+(\.\d{1,2})?$/, "Use an amount with up to 2 decimals")),
});

/** Eligibility first (every rule, explained), then the duplicate guard, then routing to an officer. */
export async function submitClaim(user: User, raw: unknown) {
  const b = submitSchema.parse(raw);
  return tx(async (c) => {
    const p = await q1("SELECT * FROM policies WHERE id = $1 FOR SHARE", [b.policy_id], c);
    if (!p) throw notFound("Policy");
    if (!["admin"].includes(user.role) && !(await canActFor(user, p.holder_id, c))) throw forbidden("You can only claim on your own policies");
    const product = await q1("SELECT causes, report_window_days FROM products WHERE code = $1", [p.product_code], c);
    if (!product!.causes.includes(b.cause)) throw new ApiError(400, "invalid_input", `Cause must be one of: ${product!.causes.join(", ")}`);
    const coverage = await q1<{ code: string; waiting_days: number }>(
      `SELECT cv.code, cv.waiting_days FROM policy_coverages pc JOIN coverages cv ON cv.product_code = $3 AND cv.code = pc.coverage_code
       WHERE pc.policy_id = $1 AND pc.coverage_code = $2`, [p.id, b.coverage_code, p.product_code], c);
    const excluded = await q<{ cause: string; description: string }>("SELECT cause, description FROM exclusions WHERE product_code = $1", [p.product_code], c);
    const elig = checkEligibility({
      policy: { effective_date: p.effective_date, expiry_date: p.expiry_date, status: p.status },
      coverage, excludedCauses: excluded,
      claim: { loss_date: b.loss_date, cause: b.cause, amount_claimed: b.amount_claimed, reported_on: today() },
      reportWindowDays: product!.report_window_days,
    });
    if (!elig.eligible) throw new ApiError(422, "not_eligible", "This loss is not covered by the policy", elig.checks.filter((x) => !x.ok));

    const officer = await pickOfficer(c);
    const claim = await q1<Claim>(
      `INSERT INTO claims (policy_id, holder_id, coverage_code, loss_date, cause, description, amount_claimed, status, eligibility, assigned_officer)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'incomplete',$8,$9) RETURNING *`,
      [p.id, p.holder_id, b.coverage_code, b.loss_date, b.cause, b.description, b.amount_claimed, elig, officer], c);
    const missing = await missingDocs(c, claim!);
    await audit(c, "claim", claim!.id, "submitted", user.id, { amount: b.amount_claimed, assigned_to: officer });
    await notify(c, p.holder_id, `Claim ${claim!.id} received`, `Please upload: ${missing.join(", ")}.`);
    return { ...claim, missing_docs: missing };
  });
}

// ---------- access ----------

/** Record-level view rules for a claim and its evidence. */
export async function canViewClaim(user: User, claim: Claim) {
  switch (user.role) {
    case "admin":
    case "underwriter":
      return true;
    case "policyholder":
      return claim.holder_id === user.id;
    case "agent":
      return canActFor(user, claim.holder_id);
    case "claims_officer":
      return claim.assigned_officer === user.id || claim.status === "awaiting_cosign" || claim.decided_by === user.id;
    case "finance":
      return ["approved", "settled"].includes(claim.status);
  }
}

/** Evidence is narrower than the claim: no agents, underwriters or finance. */
function canOpenDocument(user: User, claim: Claim) {
  if (user.role === "admin") return true;
  if (user.role === "policyholder") return claim.holder_id === user.id;
  if (user.role === "claims_officer") return claim.assigned_officer === user.id || claim.status === "awaiting_cosign";
  return false;
}

const pageSchema = z.object({
  status: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export async function listClaims(user: User, raw: Record<string, string>) {
  const f = pageSchema.parse(raw);
  const where: string[] = [];
  const args: unknown[] = [];
  const add = (sql: string, v: unknown) => { args.push(v); where.push(sql.replace("?", `$${args.length}`)); };
  if (user.role === "policyholder") add("c.holder_id = ?", user.id);
  else if (user.role === "agent") add("h.agent_id = ?", user.id);
  else if (user.role === "claims_officer") add("(c.assigned_officer = ? OR c.status = 'awaiting_cosign')", user.id);
  else if (user.role === "finance") where.push("c.status IN ('approved','settled')");
  if (f.status) add("c.status = ?", f.status);
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = await q1<{ n: number }>(`SELECT count(*)::int AS n FROM claims c JOIN users h ON h.id = c.holder_id ${w}`, args);
  args.push(f.limit, f.offset);
  const data = await q(
    `SELECT c.id, c.policy_id, c.coverage_code, c.loss_date, c.cause, c.amount_claimed, c.assessed_amount, c.payable_amount, c.status,
            c.assigned_officer, o.name AS officer_name, c.first_approver, c.created_at, c.decided_at, h.name AS holder_name, p.product_code,
            s.id AS settlement_id, s.status AS settlement_status
     FROM claims c JOIN users h ON h.id = c.holder_id JOIN policies p ON p.id = c.policy_id
     LEFT JOIN users o ON o.id = c.assigned_officer LEFT JOIN settlements s ON s.claim_id = c.id
     ${w} ORDER BY c.created_at DESC LIMIT $${args.length - 1} OFFSET $${args.length}`, args);
  return { data, total: total!.n, limit: f.limit, offset: f.offset };
}

export async function getClaim(user: User, id: string) {
  const c = await q1<Claim>("SELECT * FROM claims WHERE id = $1", [id]);
  if (!c) throw notFound("Claim");
  if (!(await canViewClaim(user, c))) throw forbidden();
  const [policy, coverage, docs, settlement, timeline, holder, missing, paid] = await Promise.all([
    q1("SELECT p.id, p.product_code, pr.name AS product_name, p.effective_date, p.expiry_date, p.sum_insured FROM policies p JOIN products pr ON pr.code = p.product_code WHERE p.id = $1", [c.policy_id]),
    q1(`SELECT pc.coverage_code AS code, cv.name, pc.limit_amount, pc.deductible, cv.required_docs FROM policy_coverages pc
        JOIN policies p ON p.id = pc.policy_id JOIN coverages cv ON cv.product_code = p.product_code AND cv.code = pc.coverage_code
        WHERE pc.policy_id = $1 AND pc.coverage_code = $2`, [c.policy_id, c.coverage_code]),
    q("SELECT d.id, d.doc_type, d.filename, d.mime, d.size_bytes, d.sha256, d.created_at, u.name AS uploaded_by FROM documents d JOIN users u ON u.id = d.uploaded_by WHERE d.claim_id = $1 ORDER BY d.created_at", [id]),
    q1("SELECT * FROM settlements WHERE claim_id = $1", [id]),
    q("SELECT a.action, a.actor, u.name AS actor_name, a.detail, a.at FROM audit_log a LEFT JOIN users u ON u.id = a.actor WHERE a.entity = 'claim' AND a.entity_id = $1 ORDER BY a.at", [id]),
    q1("SELECT id, name, email, phone, national_id FROM users WHERE id = $1", [c.holder_id]),
    missingDocs(pool, c),
    alreadyPaid(c),
  ]);
  // Older records filed before checks were stored get the same rules re-run against their filing date.
  let eligibility = c.eligibility;
  if (!eligibility?.checks?.length) {
    const [pol, cov, ex, prod] = await Promise.all([
      q1("SELECT effective_date, expiry_date, status, product_code FROM policies WHERE id = $1", [c.policy_id]),
      q1<{ code: string; waiting_days: number }>("SELECT cv.code, cv.waiting_days FROM coverages cv JOIN policies p ON p.product_code = cv.product_code WHERE p.id = $1 AND cv.code = $2", [c.policy_id, c.coverage_code]),
      q<{ cause: string; description: string }>("SELECT e.cause, e.description FROM exclusions e JOIN policies p ON p.product_code = e.product_code WHERE p.id = $1", [c.policy_id]),
      q1("SELECT pr.report_window_days FROM products pr JOIN policies p ON p.product_code = pr.code WHERE p.id = $1", [c.policy_id]),
    ]);
    eligibility = {
      ...checkEligibility({
        policy: { effective_date: pol!.effective_date, expiry_date: pol!.expiry_date, status: pol!.status }, coverage: cov, excludedCauses: ex,
        claim: { loss_date: c.loss_date, cause: c.cause, amount_claimed: c.amount_claimed, reported_on: new Date(c.created_at).toISOString().slice(0, 10) },
        reportWindowDays: prod!.report_window_days,
      }),
      rechecked: true,
    };
  }
  return { ...c, eligibility, policy, coverage, documents: docs, settlement, timeline, missing_docs: missing, paid_on_coverage: paid, holder: personView(user, holder as { id: string }) };
}

// ---------- evidence ----------

export async function uploadDocument(user: User, claimId: string, form: FormData) {
  const file = form.get("file");
  const docType = String(form.get("doc_type") ?? "");
  if (!(file instanceof File)) throw new ApiError(400, "invalid_input", "Attach a file in the 'file' field");
  if (!/^[a-z_]{2,40}$/.test(docType)) throw new ApiError(400, "invalid_input", "doc_type is required");
  if (file.size === 0 || file.size > MAX_DOC_BYTES) throw new ApiError(413, "file_too_large", "Files must be between 1 byte and 2 MB");
  if (!ALLOWED_MIME.includes(file.type)) throw new ApiError(415, "unsupported_type", "Upload a PDF, PNG, JPEG or plain-text file");
  const bytes = Buffer.from(await file.arrayBuffer());
  const filename = file.name.replace(/[^\w.\- ]/g, "_").slice(0, 120) || "upload";

  return tx(async (c) => {
    const claim = await q1<Claim>("SELECT * FROM claims WHERE id = $1 FOR UPDATE", [claimId], c);
    if (!claim) throw notFound("Claim");
    const allowed = claim.holder_id === user.id || (user.role === "claims_officer" && claim.assigned_officer === user.id);
    if (!allowed) throw forbidden("Only the claimant or the assigned officer can add evidence");
    if (!["incomplete", "under_review", "appealed"].includes(claim.status)) throw conflict(`Evidence is closed: claim is ${claim.status}`, "claim_closed");
    const doc = await q1(
      `INSERT INTO documents (claim_id, doc_type, filename, mime, size_bytes, sha256, content, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, claim_id, doc_type, filename, mime, size_bytes, sha256, created_at`,
      [claimId, docType, filename, file.type, bytes.length, createHash("sha256").update(bytes).digest("hex"), bytes, user.id], c);
    await audit(c, "claim", claimId, "document_added", user.id, { doc_type: docType, sha256: doc!.sha256.slice(0, 12) });
    const missing = await missingDocs(c, claim);
    let status = claim.status;
    if (status === "incomplete" && missing.length === 0) {
      status = (await q1("UPDATE claims SET status = 'under_review' WHERE id = $1 RETURNING status", [claimId], c))!.status;
      await audit(c, "claim", claimId, "complete", user.id);
      if (claim.assigned_officer) await notify(c, claim.assigned_officer, `Claim ${claimId} ready for review`, "All required documents are in.");
    }
    return { document: doc, claim_status: status, missing_docs: missing };
  });
}

/** Streams a document after a record-level check. Every attempt, allowed or not, is logged. */
export async function openDocument(user: User, docId: string) {
  if (!/^[0-9a-f-]{36}$/.test(docId)) throw notFound("Document");
  const doc = await q1("SELECT d.*, c.holder_id, c.assigned_officer, c.status FROM documents d JOIN claims c ON c.id = d.claim_id WHERE d.id = $1", [docId]);
  if (!doc) throw notFound("Document");
  const allowed = canOpenDocument(user, doc);
  await tx(async (c) => {
    await c.query("INSERT INTO doc_access_log (document_id, user_id, allowed) VALUES ($1, $2, $3)", [docId, user.id, allowed]);
    if (!allowed) await audit(c, "document", docId, "access_denied", user.id, { claim: doc.claim_id });
  });
  if (!allowed) throw forbidden("You are not allowed to open this document");
  return new Response(new Uint8Array(doc.content), {
    headers: {
      "content-type": doc.mime,
      "content-disposition": `${doc.mime === "application/pdf" || doc.mime.startsWith("image/") ? "inline" : "attachment"}; filename="${doc.filename}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}

// ---------- assessment and decisions ----------

/** Payable already committed on the same coverage this term (other approved, co-sign pending or settled claims). */
async function alreadyPaid(c: Claim, db?: Db) {
  const r = await q1<{ s: string }>(
    `SELECT COALESCE(sum(payable_amount), 0)::text AS s FROM claims
     WHERE policy_id = $1 AND coverage_code = $2 AND id <> $3 AND status IN ('approved','awaiting_cosign','settled')`,
    [c.policy_id, c.coverage_code, c.id], db);
  return r!.s;
}

const versioned = z.object({ version: z.coerce.number().int() });
const assessSchema = versioned.extend({
  assessed_amount: z.union([z.string(), z.number()]).transform(String).pipe(z.string().regex(/^\d+(\.\d{1,2})?$/)),
  note: z.string().trim().min(3).max(1000),
});

async function lockForOfficer(c: Db, user: User, id: string, version: number) {
  const claim = await q1<Claim>("SELECT * FROM claims WHERE id = $1 FOR UPDATE", [id], c);
  if (!claim) throw notFound("Claim");
  if (claim.version !== version) throw conflict("The claim changed since you loaded it; reload and try again", "stale_version", { current_version: claim.version });
  return claim;
}

export async function assessClaim(user: User, id: string, raw: unknown) {
  const b = assessSchema.parse(raw);
  return tx(async (c) => {
    const claim = await lockForOfficer(c, user, id, b.version);
    if (user.role !== "admin" && claim.assigned_officer !== user.id) throw forbidden("Only the assigned officer can assess this claim");
    if (!["under_review", "appealed"].includes(claim.status)) throw conflict(`Claim is ${claim.status}; it cannot be assessed now`, "invalid_transition");
    const cov = await q1("SELECT limit_amount, deductible FROM policy_coverages WHERE policy_id = $1 AND coverage_code = $2", [claim.policy_id, claim.coverage_code], c);
    const pay = payable(b.assessed_amount, cov!.limit_amount, cov!.deductible, await alreadyPaid(claim, c));
    const out = await q1(
      "UPDATE claims SET assessed_amount = $2, payable_amount = $3, assessment_note = $4, version = version + 1 WHERE id = $1 RETURNING *",
      [id, b.assessed_amount, pay, b.note], c);
    await audit(c, "claim", id, "assessed", user.id, { assessed: b.assessed_amount, payable: pay });
    return out;
  });
}

const decideSchema = versioned.extend({ decision: z.enum(["approve", "reject"]), reason: z.string().trim().min(5, "Give a reason (5+ characters)").max(1000) });

/**
 * Approve or reject. The row lock plus the version check means two officers acting at once get one
 * success and one 409. Payouts above the co-sign limit need a second, different officer.
 */
export async function decideClaim(user: User, id: string, raw: unknown) {
  const b = decideSchema.parse(raw);
  return tx(async (c) => {
    const claim = await lockForOfficer(c, user, id, b.version);
    const cosigning = claim.status === "awaiting_cosign";
    if (cosigning) {
      if (claim.first_approver === user.id) throw conflict("A second officer must co-sign this approval", "cosign_required");
    } else if (["under_review", "appealed"].includes(claim.status)) {
      if (user.role !== "admin" && claim.assigned_officer !== user.id) throw forbidden("Only the assigned officer can decide this claim");
    } else {
      throw conflict(`Claim is already ${claim.status}`, claim.status === "approved" || claim.status === "settled" ? "already_approved" : "invalid_transition");
    }

    let status: string;
    if (b.decision === "reject") status = "rejected";
    else {
      if (claim.payable_amount === null) throw conflict("Assess the claim before approving it", "assessment_required");
      if (Number(claim.payable_amount) <= 0) throw conflict("Nothing is payable after the deductible; reject instead", "nothing_payable");
      const missing = await missingDocs(c, claim);
      if (missing.length) throw conflict(`Missing evidence: ${missing.join(", ")}`, "evidence_missing");
      const needsCosign = !cosigning && Number(claim.payable_amount) > Number(COSIGN_LIMIT);
      status = needsCosign ? "awaiting_cosign" : "approved";
    }
    const out = status === "awaiting_cosign"
      ? await q1("UPDATE claims SET status = $2, first_approver = $3 WHERE id = $1 RETURNING *", [id, status, user.id], c)
      : await q1("UPDATE claims SET status = $2, decided_by = $3, decision_reason = $4, decided_at = now() WHERE id = $1 RETURNING *", [id, status, user.id, b.reason], c);
    const action = status === "awaiting_cosign" ? "first_approval" : cosigning && status === "approved" ? "cosigned" : status;
    await audit(c, "claim", id, action, user.id, { reason: b.reason, payable: claim.payable_amount });
    if (status === "approved") await notify(c, claim.holder_id, `Claim ${id} approved`, `We will pay ${claim.payable_amount}. ${b.reason}`);
    if (status === "rejected") await notify(c, claim.holder_id, `Claim ${id} decision`, `Your claim was not approved: ${b.reason} You can appeal within ${APPEAL_WINDOW_DAYS} days.`);
    return out;
  });
}

const appealSchema = z.object({ reason: z.string().trim().min(10, "Explain why the decision is wrong (10+ characters)").max(2000) });

/** One appeal, within the window, reviewed by a different officer. */
export async function appealClaim(user: User, id: string, raw: unknown) {
  const b = appealSchema.parse(raw);
  return tx(async (c) => {
    const claim = await q1<Claim>("SELECT * FROM claims WHERE id = $1 FOR UPDATE", [id], c);
    if (!claim) throw notFound("Claim");
    if (claim.holder_id !== user.id) throw forbidden("Only the claimant can appeal");
    if (claim.status !== "rejected") throw conflict(`Only rejected claims can be appealed (this one is ${claim.status})`, "invalid_transition");
    if (claim.appeal_count >= 1) throw conflict("This claim has already been appealed once", "appeal_used");
    const deadline = addDays(new Date(claim.decided_at).toISOString().slice(0, 10), APPEAL_WINDOW_DAYS);
    if (today() > deadline) throw conflict(`The appeal window closed on ${deadline}`, "appeal_window_closed");
    const officer = await pickOfficer(c, claim.decided_by);
    const out = await q1(
      "UPDATE claims SET status = 'appealed', appeal_count = appeal_count + 1, appeal_reason = $2, assigned_officer = $3, first_approver = NULL WHERE id = $1 RETURNING *",
      [id, b.reason, officer], c);
    await audit(c, "claim", id, "appealed", user.id, { reassigned_to: officer, previous_decider: claim.decided_by });
    if (officer) await notify(c, officer, `Appeal on ${id}`, b.reason);
    return out;
  });
}
