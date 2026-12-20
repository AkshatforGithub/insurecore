import { z } from "zod";
import { audit, q, q1, tx } from "./db";
import { ApiError, conflict, notFound } from "./http";
import type { User } from "./auth";
import { payout, ProviderError, type Simulate } from "./sandbox";
import { notify } from "./notify";

const settleSchema = z.object({ idempotency_key: z.string().min(8).max(100), simulate: z.enum(["ok", "fail", "timeout"]).optional() });

/**
 * Pays an approved claim exactly once.
 * - settlements.claim_id is UNIQUE and the claim row is locked, so a second payout cannot be created.
 * - The same idempotency key replays the stored result.
 * - A failed or timed-out payout is recorded and retried on the same row with the same provider key,
 *   which the provider dedupes, so a retry never pays twice.
 */
export async function settleClaim(user: User, id: string, raw: unknown) {
  const b = settleSchema.parse(raw);
  const byKey = await q1("SELECT * FROM settlements WHERE idempotency_key = $1", [b.idempotency_key]);
  if (byKey && byKey.claim_id !== id) throw conflict("Idempotency key was already used for another claim", "key_reused");
  if (byKey?.status === "succeeded") return { settlement: byKey, replay: true };

  const result = await tx(async (c) => {
    const claim = await q1("SELECT * FROM claims WHERE id = $1 FOR UPDATE", [id], c);
    if (!claim) throw notFound("Claim");
    let s = await q1("SELECT * FROM settlements WHERE claim_id = $1", [id], c);
    if (claim.status === "settled") {
      if (s?.idempotency_key === b.idempotency_key) return { settlement: s, replay: true };
      throw conflict(`Claim was already paid (${s?.id})`, "already_settled", { settlement_id: s?.id });
    }
    if (claim.status !== "approved") throw conflict(`Claim is ${claim.status}; only approved claims can be paid`, "not_approved");
    if (claim.decided_by === user.id) throw conflict("The approver cannot also release the payment", "segregation_of_duties");
    if (!s) {
      s = await q1(
        "INSERT INTO settlements (claim_id, idempotency_key, amount, status, created_by) VALUES ($1, $2, $3, 'pending', $4) RETURNING *",
        [id, b.idempotency_key, claim.payable_amount, user.id], c);
    }
    await c.query("UPDATE settlements SET attempts = attempts + 1 WHERE id = $1", [s!.id]);
    try {
      const r = await payout(s!.amount, s!.idempotency_key, b.simulate as Simulate | undefined);
      const paid = await q1(
        "UPDATE settlements SET status = 'succeeded', provider_ref = $2, last_error = NULL, paid_at = now() WHERE id = $1 RETURNING *", [s!.id, r.providerRef], c);
      await c.query("UPDATE claims SET status = 'settled' WHERE id = $1", [id]);
      await audit(c, "settlement", s!.id, "paid", user.id, { claim: id, amount: s!.amount, attempt: s!.attempts + 1 });
      await audit(c, "claim", id, "settled", user.id, { settlement: s!.id, amount: s!.amount });
      await notify(c, claim.holder_id, `Claim ${id} paid`, `${s!.amount} is on its way (ref ${r.providerRef}).`);
      return { settlement: paid, replay: false };
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      const failed = await q1("UPDATE settlements SET status = 'failed', last_error = $2 WHERE id = $1 RETURNING *", [s!.id, e.message], c);
      await audit(c, "settlement", s!.id, "payout_failed", user.id, { claim: id, error: e.message });
      return { settlement: failed, replay: false, failure: e };
    }
  });
  if ("failure" in result && result.failure) {
    throw new ApiError(502, result.failure.kind === "timeout" ? "payout_timeout" : "payout_failed",
      `${result.failure.message}. The settlement is saved as failed; retry when ready.`, { settlement_id: result.settlement!.id });
  }
  return result;
}

export const listSettlements = () =>
  q(`SELECT s.*, c.holder_id, u.name AS holder_name, c.policy_id, c.coverage_code FROM settlements s
     JOIN claims c ON c.id = s.claim_id JOIN users u ON u.id = c.holder_id ORDER BY s.created_at DESC LIMIT 200`);
