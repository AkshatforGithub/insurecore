import { beforeAll, describe, expect, it } from "vitest";
import { q, q1 } from "@/lib/db";
import { call, resetDb } from "./helpers";
import * as assess from "@/app/api/claims/[id]/assess/route";
import * as decision from "@/app/api/claims/[id]/decision/route";
import * as appeal from "@/app/api/claims/[id]/appeal/route";
import * as settle from "@/app/api/claims/[id]/settle/route";

const ver = async (id: string) => (await q1<{ version: number }>("SELECT version FROM claims WHERE id = $1", [id]))!.version;

beforeAll(resetDb);

describe("assessment and decisions", () => {
  it("assesses with limit and deductible applied; approval needs an assessment and the right officer", async () => {
    const id = "CLM-2026-0008"; // water damage, Ravi, 8400 claimed, limit 25000, deductible 750, 4250 already paid on this coverage
    expect((await call(decision, "u-ravi", { version: await ver(id), decision: "approve", reason: "Looks fine" }, { id })).json.error.code).toBe("assessment_required");
    expect((await call(assess, "u-sofia", { version: await ver(id), assessed_amount: "8000", note: "x-check" }, { id })).status).toBe(403);
    const a = await call(assess, "u-ravi", { version: await ver(id), assessed_amount: "8000", note: "Roofer quote checked" }, { id });
    expect(a.json.payable_amount).toBe("7250.00");
    const stale = await call(assess, "u-ravi", { version: a.json.version - 1, assessed_amount: "7000", note: "again" }, { id });
    expect(stale.json.error.code).toBe("stale_version");
  });

  it("two simultaneous approvals: exactly one wins", async () => {
    const id = "CLM-2026-0008";
    const v = await ver(id);
    const both = await Promise.all([1, 2].map(() => call(decision, "u-ravi", { version: v, decision: "approve", reason: "Storm damage covered" }, { id })));
    expect(both.map((b) => b.status).sort()).toEqual([200, 409]);
    expect((await q1("SELECT status FROM claims WHERE id = $1", [id]))!.status).toBe("approved");
    const again = await call(decision, "u-ravi", { version: await ver(id), decision: "approve", reason: "Approve twice" }, { id });
    expect(again.json.error.code).toBe("already_approved");
    expect((await q("SELECT 1 FROM audit_log WHERE entity_id = $1 AND action = 'approved'", [id])).length).toBe(1);
  });

  it("large payouts need a second, different officer", async () => {
    const id = "CLM-2026-0007"; // 39000 payable, first approval by Ravi
    const self = await call(decision, "u-ravi", { version: await ver(id), decision: "approve", reason: "Co-sign myself" }, { id });
    expect(self.json.error.code).toBe("cosign_required");
    const ok = await call(decision, "u-sofia", { version: await ver(id), decision: "approve", reason: "Adjuster report agrees" }, { id });
    expect(ok.json).toMatchObject({ status: "approved", first_approver: "u-ravi", decided_by: "u-sofia" });
    // and the database refuses a one-person approval even if code is bypassed
    await expect(q("UPDATE claims SET decided_by = first_approver WHERE id = $1", [id])).rejects.toThrow();
  });

  it("an evidence gap blocks approval", async () => {
    const id = "CLM-2026-0009"; // incomplete
    expect((await call(decision, "u-sofia", { version: await ver(id), decision: "approve", reason: "Approve early" }, { id })).json.error.code).toBe("invalid_transition");
  });
});

describe("appeals", () => {
  it("one appeal within 30 days, reviewed by a different officer", async () => {
    const id = "CLM-2026-0005"; // rejected by Ravi 5 days ago
    expect((await call(appeal, "u-nadia", { reason: "Not my claim but let me try" }, { id })).status).toBe(403);
    const a = await call(appeal, "u-ben", { reason: "Repair history shows the door was fixed last year, receipt attached." }, { id });
    expect(a.json).toMatchObject({ status: "appealed", assigned_officer: "u-sofia", appeal_count: 1 });
    const r = await call(decision, "u-sofia", { version: await ver(id), decision: "reject", reason: "Receipt is for a different vehicle." }, { id });
    expect(r.json.status).toBe("rejected");
    expect((await call(appeal, "u-ben", { reason: "Second appeal attempt here" }, { id })).json.error.code).toBe("appeal_used");
  });

  it("the window closes after 30 days", async () => {
    const r = await call(appeal, "u-nadia", { reason: "The rust was already declared at purchase." }, { id: "CLM-2026-0004" });
    expect(r.json.error.code).toBe("appeal_window_closed");
  });
});

describe("settlement", () => {
  it("pays once: replay returns the same payment, another key is refused", async () => {
    const id = "CLM-2026-0008";
    expect((await call(settle, "u-ravi", { idempotency_key: "stl-test-0001" }, { id })).status).toBe(403);
    const first = await call(settle, "u-grace", { idempotency_key: "stl-test-0001" }, { id });
    expect(first.status).toBe(201);
    expect(first.json.settlement).toMatchObject({ status: "succeeded", amount: "7250.00", attempts: 1 });
    const replay = await call(settle, "u-grace", { idempotency_key: "stl-test-0001" }, { id });
    expect(replay.status).toBe(200);
    expect(replay.json).toMatchObject({ replay: true, settlement: { id: first.json.settlement.id } });
    const other = await call(settle, "u-grace", { idempotency_key: "stl-test-0002" }, { id });
    expect(other.json.error.code).toBe("already_settled");
    expect((await q1("SELECT status FROM claims WHERE id = $1", [id]))!.status).toBe("settled");
  });

  it("simultaneous payouts with different keys still pay once", async () => {
    const id = "CLM-2026-0007";
    const both = await Promise.all(["race-key-aaaa", "race-key-bbbb"].map((k) => call(settle, "u-grace", { idempotency_key: k }, { id })));
    expect(both.map((b) => b.status).sort()).toEqual([201, 409]);
    expect((await q("SELECT 1 FROM settlements WHERE claim_id = $1", [id])).length).toBe(1);
  });

  it("a timed-out payout is recorded and retried on the same row", async () => {
    const id = "CLM-2026-0006"; // seeded failed attempt
    const t = await call(settle, "u-grace", { idempotency_key: "retry-key-0001", simulate: "timeout" }, { id });
    expect(t.status).toBe(502);
    expect(t.json.error.code).toBe("payout_timeout");
    const f = await call(settle, "u-grace", { idempotency_key: "retry-key-0002", simulate: "fail" }, { id });
    expect(f.json.error.code).toBe("payout_failed");
    const ok = await call(settle, "u-grace", { idempotency_key: "retry-key-0003" }, { id });
    expect(ok.json.settlement).toMatchObject({ id: "STL-00004", status: "succeeded", attempts: 4, idempotency_key: "seed-stl-4" });
    expect((await q("SELECT 1 FROM settlements WHERE claim_id = $1", [id])).length).toBe(1);
  });

  it("unapproved claims cannot be paid", async () => {
    expect((await call(settle, "u-grace", { idempotency_key: "nope-key-0001" }, { id: "CLM-2026-0009" })).json.error.code).toBe("not_approved");
  });
});
