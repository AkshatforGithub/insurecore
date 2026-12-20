import { q } from "@/lib/db";
import { route } from "@/lib/http";

/** Public catalogue: products with their coverages, exclusions and the live rating rule's regions and add-ons. */
export const GET = route(async () =>
  q(`SELECT p.*, r.id AS rule_id, r.version AS rule_version,
       (SELECT json_object_keys_agg FROM (SELECT json_agg(k) AS json_object_keys_agg FROM jsonb_object_keys(r.factors->'region_factors') k) x) AS regions,
       (SELECT json_agg(json_build_object('code', c.code, 'name', c.name, 'kind', c.kind, 'limit', c.limit_amount, 'deductible', c.deductible,
                'waiting_days', c.waiting_days, 'required_docs', c.required_docs) ORDER BY c.kind DESC, c.code)
          FROM coverages c WHERE c.product_code = p.code) AS coverages,
       (SELECT json_agg(json_build_object('cause', e.cause, 'description', e.description)) FROM exclusions e WHERE e.product_code = p.code) AS exclusions
     FROM products p JOIN rating_rules r ON r.product_code = p.code AND r.status = 'active' ORDER BY p.code`));
