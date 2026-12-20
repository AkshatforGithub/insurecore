import { beforeAll, describe, expect, it } from "vitest";
import { q1 } from "@/lib/db";
import { addDays, today } from "@/lib/rating";
import { ctx, req, resetDb } from "./helpers";
import * as quotes from "@/app/api/quotes/route";
import * as decision from "@/app/api/quotes/[id]/decision/route";
import * as accept from "@/app/api/quotes/[id]/accept/route";
import * as rules from "@/app/api/rules/route";
import * as review from "@/app/api/rules/[id]/route";
import * as endorse from "@/app/api/policies/[id]/endorse/route";
import * as renew from "@/app/api/policies/[id]/renew/route";
import * as policy from "@/app/api/policies/[id]/route";

const motor = { product_code: "motor", sum_insured: "20000", age: 40, region: "suburban", prior_claims: 0, addons: ["glass"] };
const post = async (mod: { POST: (r: Request, c: never) => Promise<Response> }, path: string, user: string | undefined, b: unknown, params?: Record<string, string>) => {
  const res: Response = await mod.POST(req("POST", path, user, b), ctx(params ?? {}) as never);
  return { status: res.status, json: await res.json() };
};

beforeAll(resetDb);

describe("quotes and policy issue", () => {
  it("agent quotes for a client; staff without the role are refused", async () => {
    const r = await post(quotes, "/api/quotes", "u-tomas", { ...motor, holder_id: "u-ben" });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ status: "quoted", holder_id: "u-ben", total_premium: "680.40", rule_id: "rr-motor-1" });
    expect((await post(quotes, "/api/quotes", "u-ravi", { ...motor, holder_id: "u-ben" })).status).toBe(403);
    expect((await post(quotes, "/api/quotes", "u-tomas", { ...motor, holder_id: "u-ben", sum_insured: "-5" })).status).toBe(400);
  });

  it("a policyholder can only quote for themself", async () => {
    const r = await post(quotes, "/api/quotes", "u-ben", { ...motor, holder_id: "u-nadia" });
    expect(r.json.holder_id).toBe("u-ben");
  });

  it("referred quote → underwriter approves → holder passes KYC, pays and gets a policy; replay returns the same policy", async () => {
    // seeded QTE-1005 for Chloe (KYC pending) is referred
    expect((await post(accept, "/x", "u-chloe", { idempotency_key: "k-chloe-1" }, { id: "QTE-1005" })).json.error.code).toBe("invalid_transition");
    expect((await post(decision, "/x", "u-tomas", { decision: "approve", note: "ok" }, { id: "QTE-1005" })).status).toBe(403);
    const d = await post(decision, "/x", "u-ingrid", { decision: "approve", note: "Clean licence, accept at quoted rate" }, { id: "QTE-1005" });
    expect(d.json.status).toBe("quoted");
    expect((await post(accept, "/x", "u-tomas", { idempotency_key: "k-chloe-1" }, { id: "QTE-1005" })).status).toBe(403);

    const a = await post(accept, "/x", "u-chloe", { idempotency_key: "k-chloe-1" }, { id: "QTE-1005" });
    expect(a.status).toBe(201);
    expect(a.json.policy).toMatchObject({ holder_id: "u-chloe", annual_premium: "1932.96", effective_date: today() });
    expect((await q1("SELECT kyc_status FROM users WHERE id = 'u-chloe'"))!.kyc_status).toBe("verified");

    const again = await post(accept, "/x", "u-chloe", { idempotency_key: "k-chloe-1" }, { id: "QTE-1005" });
    expect(again.status).toBe(200);
    expect(again.json.policy.id).toBe(a.json.policy.id);
    expect((await post(accept, "/x", "u-chloe", { idempotency_key: "k-chloe-2" }, { id: "QTE-1005" })).json.error.code).toBe("already_accepted");
    expect((await q1("SELECT count(*)::int AS n FROM premium_payments WHERE quote_id = 'QTE-1005'"))!.n).toBe(1);
    const cov = await q1("SELECT count(*)::int AS n FROM policy_coverages WHERE policy_id = $1", [a.json.policy.id]);
    expect(cov!.n).toBe(2); // collision + theft
  });

  it("a declined card issues nothing; an expired quote cannot be accepted", async () => {
    const f = await post(accept, "/x", "u-nadia", { idempotency_key: "k-nadia-fail", simulate: "fail" }, { id: "QTE-1006" });
    expect(f.status).toBe(402);
    expect((await q1("SELECT status FROM quotes WHERE id = 'QTE-1006'"))!.status).toBe("quoted");
    const t = await post(accept, "/x", "u-nadia", { idempotency_key: "k-nadia-timeout", simulate: "timeout" }, { id: "QTE-1006" });
    expect(t.status).toBe(402);
    await q1("UPDATE quotes SET valid_until = current_date - 1 WHERE id = 'QTE-1006'");
    expect((await post(accept, "/x", "u-nadia", { idempotency_key: "k-nadia-late" }, { id: "QTE-1006" })).json.error.code).toBe("quote_expired");
  });
});

describe("rating rule four-eyes", () => {
  it("the author cannot approve their own rule; an underwriter's approval switches new quotes to it", async () => {
    expect((await post(review, "/x", "u-admin", { decision: "approve" }, { id: "rr-motor-2" })).json.error.code).toBe("four_eyes");
    // the database itself also refuses it
    await expect(q1("UPDATE rating_rules SET approved_by = proposed_by, status = 'active' WHERE id = 'rr-motor-2'")).rejects.toThrow();
    const ok = await post(review, "/x", "u-ingrid", { decision: "approve" }, { id: "rr-motor-2" });
    expect(ok.json.status).toBe("active");
    expect((await q1("SELECT status FROM rating_rules WHERE id = 'rr-motor-1'"))!.status).toBe("retired");
    const r = await post(quotes, "/api/quotes", "u-ben", motor);
    expect(r.json.rule_id).toBe("rr-motor-2");
  });

  it("proposals are validated and versioned", async () => {
    const f = (await q1("SELECT factors FROM rating_rules WHERE id = 'rr-home-1'"))!.factors;
    expect((await post(rules, "/api/rules", "u-ingrid", { product_code: "home", factors: f, note: "try it" })).status).toBe(403);
    expect((await post(rules, "/api/rules", "u-admin", { product_code: "home", factors: { ...f, base_rate: "abc" }, note: "broken" })).status).toBe(400);
    const p = await post(rules, "/api/rules", "u-admin", { product_code: "home", factors: { ...f, base_rate: "0.0026" }, note: "Rebuild cost index" });
    expect(p.json).toMatchObject({ id: "rr-home-2", version: 2, status: "draft" });
  });
});

describe("endorsements and renewals", () => {
  it("raises the sum insured mid-term with a pro-rata charge; a stale version is refused", async () => {
    const p = await q1("SELECT version, expiry_date, effective_date FROM policies WHERE id = 'POL-2026-0001'");
    const e = await post(endorse, "/x", "u-nadia", { version: p!.version, sum_insured: "30000" }, { id: "POL-2026-0001" });
    expect(e.status).toBe(200);
    expect(e.json.policy.sum_insured).toBe("30000.00");
    expect(e.json.policy.version).toBe(p!.version + 1);
    expect(Number(e.json.endorsement.premium_delta)).toBeGreaterThan(0);
    expect(Number(e.json.endorsement.premium_delta)).toBeLessThan(Number(e.json.endorsement.new_premium) - Number(e.json.endorsement.old_premium));
    const lim = await q1("SELECT limit_amount FROM policy_coverages WHERE policy_id = 'POL-2026-0001' AND coverage_code = 'collision'");
    expect(lim!.limit_amount).toBe("30000.00");

    const stale = await post(endorse, "/x", "u-nadia", { version: p!.version, sum_insured: "31000" }, { id: "POL-2026-0001" });
    expect(stale.status).toBe(409);
    expect(stale.json.error.code).toBe("stale_version");
  });

  it("cannot drop a coverage that has claims, or endorse someone else's policy", async () => {
    const v = (await q1("SELECT version FROM policies WHERE id = 'POL-2026-0001'"))!.version;
    expect((await post(endorse, "/x", "u-nadia", { version: v, addons: ["theft"] }, { id: "POL-2026-0001" })).json.error.code).toBe("coverage_in_use");
    expect((await post(endorse, "/x", "u-ben", { version: v, sum_insured: "25000" }, { id: "POL-2026-0001" })).status).toBe(403);
  });

  it("renewal opens 60 days before expiry, re-prices on the live rule and starts the day after expiry", async () => {
    expect((await post(renew, "/x", "u-nadia", {}, { id: "POL-2026-0001" })).json.error.code).toBe("renewal_not_open");
    const r = await post(renew, "/x", "u-tomas", {}, { id: "POL-2026-0002" });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ renewal_of: "POL-2026-0002", status: "quoted" });
    expect(r.json.inputs.age).toBe(35);
    expect(r.json.inputs.prior_claims).toBe(1); // CLM-2026-0001 was settled this term
    expect((await post(renew, "/x", "u-nadia", {}, { id: "POL-2026-0002" })).json.error.code).toBe("renewal_exists");

    const a = await post(accept, "/x", "u-nadia", { idempotency_key: "k-renew-1" }, { id: r.json.id });
    const old = await q1("SELECT expiry_date FROM policies WHERE id = 'POL-2026-0002'");
    expect(a.json.policy).toMatchObject({ renewed_from: "POL-2026-0002", effective_date: addDays(old!.expiry_date, 1) });
    const view = await (await policy.GET(req("GET", "/x", "u-nadia"), ctx({ id: "POL-2026-0002" }))).json();
    expect(view.renewal.status).toBe("accepted");
    expect(view.holder.national_id).toBe("NR482913");
    const staffView = await (await policy.GET(req("GET", "/x", "u-ravi"), ctx({ id: "POL-2026-0002" }))).json();
    expect(staffView.holder.national_id).toBe("••••2913");
  });
});
