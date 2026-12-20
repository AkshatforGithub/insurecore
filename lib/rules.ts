import { z } from "zod";
import { audit, q, q1, tx } from "./db";
import { conflict, notFound } from "./http";
import type { User } from "./auth";
import { priceQuote, type RuleFactors } from "./rating";

const dec = z.string().regex(/^\d+(\.\d+)?$/, "Use a decimal string");
const factorsSchema = z.object({
  base_rate: dec, min_premium: dec, tax_rate: dec,
  age_bands: z.array(z.object({ max: z.number().int(), factor: dec, points: z.number().int() })).min(1),
  region_factors: z.record(z.string(), dec),
  region_points: z.record(z.string(), z.number().int()).default({}),
  claim_loading: dec, claim_points: z.number().int(),
  addon_loadings: z.record(z.string(), dec),
  refer_score: z.number().int().positive(),
  min_sum_insured: dec, max_sum_insured: dec, high_value_share: dec, high_value_points: z.number().int(),
});
const proposeSchema = z.object({ product_code: z.string(), factors: factorsSchema, note: z.string().trim().min(5, "Explain the change").max(300) });

export const listRules = () =>
  q(`SELECT r.*, a.name AS proposed_by_name, b.name AS approved_by_name FROM rating_rules r
     JOIN users a ON a.id = r.proposed_by LEFT JOIN users b ON b.id = r.approved_by ORDER BY r.product_code, r.version DESC`);

/** A new rule version starts as a draft; it prices nothing until a second person approves it. */
export async function proposeRule(user: User, raw: unknown) {
  const b = proposeSchema.parse(raw);
  const f = b.factors as RuleFactors;
  const addons = await q<{ code: string }>("SELECT code FROM coverages WHERE product_code = $1 AND kind = 'addon'", [b.product_code]);
  if (!addons.length) throw notFound("Product");
  const missing = addons.map((a) => a.code).filter((c) => !(c in f.addon_loadings));
  if (missing.length) throw conflict(`Missing add-on loadings: ${missing.join(", ")}`, "invalid_rule");
  // Smoke test: the rule must be able to price a mid-range quote.
  const region = Object.keys(f.region_factors)[0];
  priceQuote(f, { sum_insured: f.min_sum_insured, age: 40, region, prior_claims: 0, addons: [] });
  return tx(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`rule:${b.product_code}`]);
    const next = await q1<{ v: number }>("SELECT COALESCE(max(version), 0) + 1 AS v FROM rating_rules WHERE product_code = $1", [b.product_code], c);
    const rule = await q1(
      "INSERT INTO rating_rules (id, product_code, version, factors, note, proposed_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *",
      [`rr-${b.product_code}-${next!.v}`, b.product_code, next!.v, f, b.note, user.id], c);
    await audit(c, "rating_rule", rule!.id, "proposed", user.id, { version: next!.v, note: b.note });
    return rule;
  });
}

const reviewSchema = z.object({ decision: z.enum(["approve", "reject"]) });

/** Four-eyes: the database refuses an approval by the rule's own author. Approving retires the old version. */
export async function reviewRule(user: User, id: string, raw: unknown) {
  const { decision } = reviewSchema.parse(raw);
  return tx(async (c) => {
    const rule = await q1("SELECT * FROM rating_rules WHERE id = $1 FOR UPDATE", [id], c);
    if (!rule) throw notFound("Rule");
    if (rule.status !== "draft") throw conflict(`Rule is ${rule.status}, not draft`, "invalid_transition");
    if (rule.proposed_by === user.id) throw conflict("A rule change must be approved by someone other than its author", "four_eyes");
    if (decision === "reject") {
      await c.query("UPDATE rating_rules SET status = 'rejected', approved_by = $2 WHERE id = $1", [id, user.id]);
      await audit(c, "rating_rule", id, "rejected", user.id);
      return q1("SELECT * FROM rating_rules WHERE id = $1", [id], c);
    }
    await c.query("UPDATE rating_rules SET status = 'retired' WHERE product_code = $1 AND status = 'active'", [rule.product_code]);
    const out = await q1("UPDATE rating_rules SET status = 'active', approved_by = $2, activated_at = now() WHERE id = $1 RETURNING *", [id, user.id], c);
    await audit(c, "rating_rule", id, "activated", user.id, { version: rule.version });
    return out;
  });
}
