// Builds docs/InsureCore.postman_collection.json from the OpenAPI document.
import fs from "node:fs";
import { openapi } from "../lib/openapi.ts";

type Param = { name: string; in: string; required?: boolean; schema?: { example?: unknown } };
type Op = { summary: string; tags?: readonly string[]; parameters?: readonly Param[]; requestBody?: unknown };
const examples: Record<string, unknown> = {
  "POST /api/rules": { product_code: "home", note: "Rebuild cost index", factors: "<copy factors from GET /api/rules and edit>" },
  "POST /api/rules/{id}": { decision: "approve" },
  "POST /api/quotes": { product_code: "motor", holder_id: "u-ben", sum_insured: "20000", age: 40, region: "suburban", prior_claims: 0, addons: ["glass"] },
  "POST /api/quotes/preview": { product_code: "home", holder_id: "u-chloe", sum_insured: "400000", age: 30, region: "urban", prior_claims: 0, addons: [] },
  "POST /api/quotes/{id}/decision": { decision: "approve", note: "Clean record, accept at quoted rate" },
  "POST /api/quotes/{id}/accept": { simulate: "ok" },
  "POST /api/policies/{id}/endorse": { version: 1, sum_insured: "30000" },
  "POST /api/claims": { policy_id: "POL-2026-0001", coverage_code: "collision", loss_date: "{{lossDate}}", cause: "collision", description: "Reversed into a post at the supermarket.", amount_claimed: "1800" },
  "POST /api/claims/{id}/assess": { version: 1, assessed_amount: "8000", note: "Roofer quote checked" },
  "POST /api/claims/{id}/decision": { version: 2, decision: "approve", reason: "Storm damage is covered" },
  "POST /api/claims/{id}/appeal": { reason: "Repair history shows the door was fixed last year." },
  "POST /api/claims/{id}/settle": { simulate: "ok" },
};
const folders = new Map<string, unknown[]>();
for (const [path, ops] of Object.entries(openapi.paths)) {
  for (const [method, op] of Object.entries(ops as Record<string, Op>)) {
    const tag = op.tags?.[0] ?? "Other";
    const key = `${method.toUpperCase()} ${path}`;
    const params = op.parameters ?? [];
    const header = [{ key: "content-type", value: "application/json" }];
    const u = params.find((p) => p.name === "x-demo-user");
    if (u) header.push({ key: "x-demo-user", value: String(u.schema?.example ?? "u-admin") });
    if (params.some((p) => p.name === "Idempotency-Key")) header.push({ key: "Idempotency-Key", value: "{{$guid}}" });
    const idEx = params.find((p) => p.in === "path")?.schema?.example;
    const raw = path.replace("{id}", String(idEx === "uuid" ? "{{documentId}}" : idEx ?? ""));
    const multipart = key === "POST /api/claims/{id}/documents";
    folders.set(tag, [...(folders.get(tag) ?? []), {
      name: op.summary,
      request: {
        method: method.toUpperCase(), header: multipart ? header.filter((h) => h.key !== "content-type") : header,
        url: { raw: `{{baseUrl}}${raw}`, host: ["{{baseUrl}}"], path: raw.split("/").filter(Boolean) },
        ...(multipart ? { body: { mode: "formdata", formdata: [{ key: "doc_type", value: "airline_report", type: "text" }, { key: "file", type: "file", src: "" }] } } : {}),
        ...(examples[key] ? { body: { mode: "raw", raw: JSON.stringify(examples[key], null, 2) } } : {}),
      },
    }]);
  }
}
const collection = {
  info: { name: "InsureCore API", schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json", description: openapi.info.description },
  variable: [{ key: "baseUrl", value: "http://localhost:3000" }, { key: "lossDate", value: "2026-12-15" }, { key: "documentId", value: "" }],
  item: [...folders].map(([name, item]) => ({ name, item })),
};
fs.writeFileSync("docs/InsureCore.postman_collection.json", JSON.stringify(collection, null, 2) + "\n");
console.log("wrote docs/InsureCore.postman_collection.json");
