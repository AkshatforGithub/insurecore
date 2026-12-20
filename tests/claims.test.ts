import { beforeAll, describe, expect, it } from "vitest";
import { q, q1 } from "@/lib/db";
import { addDays, today } from "@/lib/rating";
import { call, ctx, req, resetDb, upload } from "./helpers";
import * as claims from "@/app/api/claims/route";
import * as claim from "@/app/api/claims/[id]/route";
import * as docs from "@/app/api/claims/[id]/documents/route";
import * as doc from "@/app/api/documents/[id]/route";

const base = { policy_id: "POL-2026-0001", coverage_code: "collision", cause: "collision", description: "Reversed into a post at the supermarket.", amount_claimed: "1800" };
let newId = "";

beforeAll(resetDb);

describe("claim submission", () => {
  it("files an eligible claim as incomplete and routes it to the least-loaded officer", async () => {
    const r = await call(claims, "u-nadia", { ...base, loss_date: addDays(today(), -3) });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ status: "incomplete", missing_docs: ["photo", "repair_estimate"] });
    // seed: Ravi has 2 open (0007, 0008), Sofia has 1 (0009) → Sofia
    expect(r.json.assigned_officer).toBe("u-sofia");
    expect(r.json.eligibility.checks.every((c: { ok: boolean }) => c.ok)).toBe(true);
    newId = r.json.id;
  });

  it("refuses ineligible losses with the reasons", async () => {
    const pol = await q1("SELECT effective_date FROM policies WHERE id = 'POL-2026-0001'");
    const early = await call(claims, "u-nadia", { ...base, loss_date: addDays(pol!.effective_date, -1) });
    expect(early.status).toBe(422);
    expect(early.json.error.details.map((d: { rule: string }) => d.rule)).toContain("loss_in_term");
    const excluded = await call(claims, "u-nadia", { ...base, cause: "racing", loss_date: addDays(today(), -2) });
    expect(excluded.json.error.details[0].rule).toBe("exclusion");
    const future = await call(claims, "u-nadia", { ...base, loss_date: addDays(today(), 2) });
    expect(future.json.error.details.map((d: { rule: string }) => d.rule)).toContain("not_future");
    const noCover = await call(claims, "u-ben", { ...base, policy_id: "POL-2026-0003", coverage_code: "theft", cause: "theft", loss_date: addDays(today(), -2) });
    expect(noCover.json.error.details.map((d: { rule: string }) => d.rule)).toContain("coverage_held");
  });

  it("blocks duplicate claims, including two submitted at the same moment", async () => {
    const dup = await call(claims, "u-nadia", { ...base, loss_date: addDays(today(), -3) });
    expect(dup.status).toBe(409);
    expect(dup.json.error.code).toBe("duplicate_claim");
    const day = addDays(today(), -4);
    const both = await Promise.all([1, 2].map(() => call(claims, "u-nadia", { ...base, loss_date: day })));
    expect(both.map((b) => b.status).sort()).toEqual([201, 409]);
    expect((await q("SELECT id FROM claims WHERE policy_id = 'POL-2026-0001' AND loss_date = $1", [day])).length).toBe(1);
  });

  it("refuses claims on someone else's policy and bad input", async () => {
    expect((await call(claims, "u-ben", { ...base, loss_date: addDays(today(), -5) })).status).toBe(403);
    expect((await call(claims, "u-nadia", { ...base, loss_date: "yesterday" })).status).toBe(400);
    expect((await call(claims, "u-grace", { ...base, loss_date: addDays(today(), -5) })).status).toBe(403);
  });
});

describe("evidence", () => {
  it("moves to review once every required document is in", async () => {
    const a = await (await docs.POST(upload(`/x`, "u-nadia", "photo"), ctx({ id: newId }))).json();
    expect(a).toMatchObject({ claim_status: "incomplete", missing_docs: ["repair_estimate"] });
    const b = await (await docs.POST(upload(`/x`, "u-nadia", "repair_estimate", "%PDF-1.4 estimate", "application/pdf", "est.pdf"), ctx({ id: newId }))).json();
    expect(b).toMatchObject({ claim_status: "under_review", missing_docs: [] });
    expect(b.document.sha256).toHaveLength(64);
  });

  it("rejects wrong types, oversize files and strangers", async () => {
    expect((await docs.POST(upload("/x", "u-nadia", "photo", "x", "application/x-msdownload", "a.exe"), ctx({ id: newId }))).status).toBe(415);
    expect((await docs.POST(upload("/x", "u-nadia", "photo", "x".repeat(2 * 1024 * 1024 + 1)), ctx({ id: newId }))).status).toBe(413);
    expect((await docs.POST(upload("/x", "u-ben", "photo"), ctx({ id: newId }))).status).toBe(403);
    expect((await docs.POST(upload("/x", "u-ravi", "photo"), ctx({ id: newId }))).status).toBe(403); // not assigned
  });

  it("only the claimant, the assigned officer and admins can open a document; every attempt is logged", async () => {
    const d = await q1("SELECT id FROM documents WHERE claim_id = $1 AND doc_type = 'photo'", [newId]);
    const open = (u: string) => doc.GET(req("GET", "/x", u), ctx({ id: d!.id }));
    const own = await open("u-nadia");
    expect(own.status).toBe(200);
    expect(own.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await own.text()).toBe("scan");
    expect((await open("u-sofia")).status).toBe(200);
    expect((await open("u-admin")).status).toBe(200);
    for (const u of ["u-ben", "u-tomas", "u-ravi", "u-grace", "u-ingrid"]) expect((await open(u)).status).toBe(403);
    const log = await q1("SELECT count(*) FILTER (WHERE allowed)::int AS ok, count(*) FILTER (WHERE NOT allowed)::int AS denied FROM doc_access_log WHERE document_id = $1", [d!.id]);
    expect(log).toEqual({ ok: 3, denied: 5 });
    expect((await q1("SELECT count(*)::int AS n FROM audit_log WHERE entity = 'document' AND action = 'access_denied'"))!.n).toBe(5);
    expect((await doc.GET(req("GET", "/x", "u-nadia"), ctx({ id: "not-a-uuid" }))).status).toBe(404);
  });
});

describe("claim visibility", () => {
  it("scopes lists and detail by role", async () => {
    const list = async (u: string) => (await (await claims.GET(req("GET", "/api/claims", u), ctx({}))).json()) as { data: { id: string }[]; total: number };
    expect((await list("u-ben")).data.every((c) => c.id !== newId)).toBe(true);
    expect((await list("u-nadia")).data.some((c) => c.id === newId)).toBe(true);
    expect((await list("u-grace")).data.every((c) => ["approved", "settled"].includes((c as never as { status: string }).status))).toBe(true);
    const sofia = await list("u-sofia");
    expect(sofia.data.some((c) => c.id === "CLM-2026-0007")).toBe(true); // awaiting co-sign is visible to other officers
    expect((await claim.GET(req("GET", "/x", "u-ben"), ctx({ id: newId }))).status).toBe(403);
    const detail = await (await claim.GET(req("GET", "/x", "u-sofia"), ctx({ id: newId }))).json();
    expect(detail.holder.national_id).toBe("••••2913");
    expect(detail.documents).toHaveLength(2);
    expect(detail.timeline.map((t: { action: string }) => t.action)).toEqual(["submitted", "document_added", "document_added", "complete"]);
  });
});
