import { beforeAll, describe, expect, it } from "vitest";
import { q, q1 } from "@/lib/db";
import { ctx, req, resetDb } from "./helpers";
import * as analytics from "@/app/api/analytics/route";
import * as integrity from "@/app/api/integrity/route";
import * as audit from "@/app/api/audit/route";
import * as notifications from "@/app/api/notifications/route";
import * as health from "@/app/api/health/route";

const get = async (mod: { GET: (r: Request, c: never) => Promise<Response> }, user?: string, path = "/x") => {
  const res: Response = await mod.GET(req("GET", path, user), ctx({}) as never);
  return { status: res.status, json: await res.json() };
};

beforeAll(resetDb);

describe("analytics", () => {
  it("reports volumes, processing time, risk and anomaly indicators without changing anything", async () => {
    const before = await q("SELECT id, status, version FROM claims ORDER BY id");
    const r = await get(analytics, "u-admin");
    expect(r.status).toBe(200);
    expect(r.json.monthly.reduce((s: number, m: { claims: number }) => s + m.claims, 0)).toBe(9);
    const motor = r.json.risk.find((x: { product_code: string }) => x.product_code === "motor");
    expect(motor).toMatchObject({ policies: 2, claims: 5, paid: "3000.00", frequency: "2.50" });
    const flagged = Object.fromEntries(r.json.anomalies.map((a: { id: string; flags: string[] }) => [a.id, a.flags]));
    expect(flagged["CLM-2026-0009"]).toContain("early_loss");
    expect(flagged["CLM-2026-0006"]).toContain("near_limit");
    expect(flagged["CLM-2026-0008"]).toContain("repeat_claimant");
    expect(r.json.note).toMatch(/Indicators only/);
    expect(await q("SELECT id, status, version FROM claims ORDER BY id")).toEqual(before);
    expect((await get(analytics, "u-nadia")).status).toBe(403);
  });
});

describe("integrity checks", () => {
  it("finds the seeded wrong premium and failed payout", async () => {
    const r = await get(integrity, "u-admin");
    const by = Object.fromEntries(r.json.map((f: { check: string; items: unknown[] }) => [f.check, f.items]));
    expect(by.premium_mismatch).toEqual([{ policy_id: "POL-2026-0003", stored: "912.40", recomputed: "945.47", rule: "motor v1" }]);
    expect(by.failed_settlement).toHaveLength(1);
    expect(by.duplicate_settlement).toHaveLength(0);
    expect(by.approved_without_evidence).toHaveLength(0);
    expect((await get(integrity, "u-grace")).status).toBe(403);
  });

  it("flags an approval whose evidence went missing", async () => {
    // simulate the incident: evidence row lost behind the application's back
    await q("DELETE FROM documents WHERE claim_id = 'CLM-2026-0006'");
    const r = await get(integrity, "u-admin");
    const f = r.json.find((x: { check: string }) => x.check === "approved_without_evidence");
    expect(f.items).toEqual([{ claim_id: "CLM-2026-0006", status: "approved", missing: ["photo"] }]);
  });
});

describe("audit trail", () => {
  it("is append-only at the database level", async () => {
    await expect(q("UPDATE audit_log SET action = 'edited'")).rejects.toThrow(/append-only/);
    await expect(q("DELETE FROM audit_log")).rejects.toThrow(/append-only/);
    await expect(q("TRUNCATE audit_log")).rejects.toThrow(/append-only/);
    expect((await q1("SELECT count(*)::int AS n FROM audit_log"))!.n).toBe(35);
  });

  it("is paginated and filterable for admins only", async () => {
    const r = await get(audit, "u-admin", "/api/audit?entity=claim&limit=1");
    expect(r.json.total).toBe(32);
    expect(r.json.data).toHaveLength(1);
    expect((await get(audit, "u-ravi")).status).toBe(403);
    expect((await get(audit, undefined)).status).toBe(401);
  });
});

describe("notifications and health", () => {
  it("shows people their own outbox", async () => {
    const ben = await get(notifications, "u-ben");
    expect(ben.json.every((n: { user_id: string }) => n.user_id === "u-ben")).toBe(true);
    expect((await get(notifications, "u-admin")).json.length).toBe(3);
  });
  it("reports health with request ids", async () => {
    const res: Response = await health.GET(req("GET", "/api/health"), ctx({}));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toBeTruthy();
  });
});
