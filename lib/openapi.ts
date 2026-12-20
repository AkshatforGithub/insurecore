/** OpenAPI 3.1 description of the InsureCore API. Served at /api/openapi. */
const err = { $ref: "#/components/responses/Error" };
const user = (example: string) => ({ name: "x-demo-user", in: "header", required: true, schema: { type: "string", example }, description: "Demo user id: u-nadia, u-ben, u-chloe (policyholders), u-tomas (agent), u-ingrid (underwriter), u-ravi, u-sofia (claims officers), u-grace (finance), u-admin" });
const idem = { name: "Idempotency-Key", in: "header", required: false, schema: { type: "string", minLength: 8 }, description: "Same key replays the stored result instead of acting twice. May also be sent as `idempotency_key` in the body." };
const id = (what: string, example: string) => ({ name: "id", in: "path", required: true, schema: { type: "string", example }, description: `${what} id` });
const q = (name: string, schema: object, description?: string) => ({ name, in: "query", required: false, schema, ...(description ? { description } : {}) });
const ok = (description: string, schema: object = { type: "object" }) => ({ description, content: { "application/json": { schema } } });
const body = (schema: object) => ({ required: true, content: { "application/json": { schema } } });
const ref = (n: string) => ({ $ref: `#/components/schemas/${n}` });
const money = { type: "string", pattern: "^\\d+(\\.\\d{1,2})?$", example: "1250.00", description: "Decimal string, 2 dp" };
const date = { type: "string", format: "date", example: "2026-12-01" };
const versioned = { version: { type: "integer", description: "Record version you loaded; a stale value returns 409 stale_version" } };
const simulate = { type: "string", enum: ["ok", "fail", "timeout"], description: "Sandbox outcome" };
const list = (item: string) => ({ type: "object", properties: { data: { type: "array", items: ref(item) }, total: { type: "integer" }, limit: { type: "integer" }, offset: { type: "integer" } } });

export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "InsureCore API",
    version: "1.0.0",
    description:
      "Quotes, policies, endorsements, renewals, claims, evidence, assessment, appeals and settlement. Money is a decimal string with 2 dp. " +
      "Errors share one shape: `{ error: { code, message, details? }, requestId }`. Every response carries `x-request-id`. " +
      "Identity is the `x-demo-user` header (demo accounts).",
  },
  servers: [{ url: "/" }],
  tags: [{ name: "Catalogue" }, { name: "Rating rules" }, { name: "Quotes" }, { name: "Policies" }, { name: "Claims" }, { name: "Evidence" }, { name: "Settlement" }, { name: "Operations" }],
  paths: {
    "/api/health": { get: { tags: ["Operations"], summary: "Health and database check", responses: { 200: ok("Healthy"), 503: ok("Database unreachable") } } },
    "/api/me": { get: { tags: ["Operations"], summary: "Current demo user (sensitive fields masked by role)", parameters: [user("u-nadia")], responses: { 200: ok("User"), 401: err } } },
    "/api/products": { get: { tags: ["Catalogue"], summary: "Products with coverages, exclusions and the live rule's regions", responses: { 200: ok("Products", { type: "array", items: ref("Product") }) } } },
    "/api/clients": { get: { tags: ["Catalogue"], summary: "An agent's clients (admins: all policyholders); ID numbers masked", parameters: [user("u-tomas")], responses: { 200: ok("Clients"), 403: err } } },
    "/api/rules": {
      get: { tags: ["Rating rules"], summary: "All rating rule versions", parameters: [user("u-ingrid")], responses: { 200: ok("Rules", { type: "array", items: ref("Rule") }) } },
      post: {
        tags: ["Rating rules"], summary: "Propose a new rule version (admin); starts as draft", parameters: [user("u-admin")],
        requestBody: body({ type: "object", required: ["product_code", "factors", "note"], properties: { product_code: { type: "string" }, factors: ref("RuleFactors"), note: { type: "string", minLength: 5 } } }),
        responses: { 201: ok("Draft rule", ref("Rule")), 400: err, 403: err, 409: err },
      },
    },
    "/api/rules/{id}": {
      post: {
        tags: ["Rating rules"], summary: "Approve or reject a draft (four-eyes: not its author)", parameters: [user("u-ingrid"), id("Rule", "rr-motor-2")],
        requestBody: body({ type: "object", required: ["decision"], properties: { decision: { type: "string", enum: ["approve", "reject"] } } }),
        responses: { 200: ok("Rule; approving activates it and retires the previous version", ref("Rule")), 409: ok("four_eyes or invalid_transition") },
      },
    },
    "/api/quotes": {
      get: { tags: ["Quotes"], summary: "Quotes visible to the caller", parameters: [user("u-tomas"), q("status", { type: "string" })], responses: { 200: ok("Quotes", { type: "array", items: ref("Quote") }) } },
      post: {
        tags: ["Quotes"], summary: "Create a quote (policyholder for self, agent for a client)",
        description: "Priced by the active rule for the product. Risk score at or above the rule's refer_score, or a sum insured above its limit, makes the quote `referred`.",
        parameters: [user("u-tomas")], requestBody: body(ref("QuoteInput")), responses: { 201: ok("Quote", ref("Quote")), 400: err, 403: err },
      },
    },
    "/api/quotes/preview": { post: { tags: ["Quotes"], summary: "Price without saving", parameters: [user("u-tomas")], requestBody: body(ref("QuoteInput")), responses: { 200: ok("Pricing with breakdown"), 400: err } } },
    "/api/quotes/{id}/decision": {
      post: {
        tags: ["Quotes"], summary: "Underwriter approves or declines a referred quote", parameters: [user("u-ingrid"), id("Quote", "QTE-1005")],
        requestBody: body({ type: "object", required: ["decision", "note"], properties: { decision: { type: "string", enum: ["approve", "decline"] }, note: { type: "string" } } }),
        responses: { 200: ok("Quote", ref("Quote")), 403: err, 409: err },
      },
    },
    "/api/quotes/{id}/accept": {
      post: {
        tags: ["Quotes"], summary: "Accept, pass identity check, pay the premium and issue the policy",
        description: "One transaction: charge (sandbox) + policy + coverages + payment. A declined or timed-out charge issues nothing (402). Replaying the same Idempotency-Key returns the same policy (200).",
        parameters: [user("u-nadia"), id("Quote", "QTE-1006"), idem],
        requestBody: body({ type: "object", properties: { start_date: date, simulate } }),
        responses: { 201: ok("Issued", { type: "object", properties: { policy: ref("Policy"), replay: { type: "boolean" } } }), 200: ok("Replay"), 402: err, 409: ok("already_accepted, quote_expired, rule_retired"), 422: ok("kyc_failed") },
      },
    },
    "/api/policies": { get: { tags: ["Policies"], summary: "Policies visible to the caller", parameters: [user("u-nadia")], responses: { 200: ok("Policies", { type: "array", items: ref("Policy") }) } } },
    "/api/policies/{id}": { get: { tags: ["Policies"], summary: "Policy file with endorsements, claims and renewal", parameters: [user("u-nadia"), id("Policy", "POL-2026-0001")], responses: { 200: ok("Policy"), 403: err, 404: err } } },
    "/api/policies/{id}/endorse": {
      post: {
        tags: ["Policies"], summary: "Mid-term change with a pro-rata premium adjustment", parameters: [user("u-nadia"), id("Policy", "POL-2026-0001")],
        requestBody: body({ type: "object", required: ["version"], properties: { ...versioned, sum_insured: money, addons: { type: "array", items: { type: "string" } }, effective_date: date } }),
        responses: { 200: ok("Updated policy and endorsement"), 409: ok("stale_version, needs_underwriting, coverage_in_use, policy_not_active") },
      },
    },
    "/api/policies/{id}/renew": {
      post: { tags: ["Policies"], summary: "Renewal offer on the current rule (opens 60 days before expiry)", parameters: [user("u-nadia"), id("Policy", "POL-2026-0002")], responses: { 201: ok("Renewal quote", ref("Quote")), 409: ok("renewal_not_open, renewal_exists") } },
    },
    "/api/claims": {
      get: { tags: ["Claims"], summary: "Claims visible to the caller (paginated)", parameters: [user("u-ravi"), q("status", { type: "string" }), q("limit", { type: "integer", maximum: 100 }), q("offset", { type: "integer" })], responses: { 200: ok("Page", list("ClaimSummary")) } },
      post: {
        tags: ["Claims"], summary: "File a claim",
        description: "Eligibility is checked first (policy status, loss inside the term inclusive, not in the future, reporting window, coverage held, waiting period, exclusions). Ineligible claims get 422 with the failed checks. One live claim per policy, coverage and loss date (409 duplicate_claim). New claims start `incomplete` and are assigned to the least-loaded officer.",
        parameters: [user("u-nadia")],
        requestBody: body({ type: "object", required: ["policy_id", "coverage_code", "loss_date", "cause", "description", "amount_claimed"], properties: { policy_id: { type: "string" }, coverage_code: { type: "string" }, loss_date: date, cause: { type: "string" }, description: { type: "string", minLength: 10 }, amount_claimed: money } }),
        responses: { 201: ok("Claim with missing_docs"), 409: err, 422: ok("not_eligible with failed checks in details") },
      },
    },
    "/api/claims/{id}": { get: { tags: ["Claims"], summary: "Claim file: record, checks, evidence list, settlement, history", parameters: [user("u-ravi"), id("Claim", "CLM-2026-0008")], responses: { 200: ok("Claim"), 403: err } } },
    "/api/claims/{id}/documents": {
      post: {
        tags: ["Evidence"], summary: "Upload evidence (claimant or assigned officer)", parameters: [user("u-ben"), id("Claim", "CLM-2026-0009")],
        requestBody: { required: true, content: { "multipart/form-data": { schema: { type: "object", required: ["file", "doc_type"], properties: { file: { type: "string", format: "binary" }, doc_type: { type: "string", example: "airline_report" } } } } } },
        responses: { 201: ok("Document metadata, claim status and what is still missing"), 403: err, 409: err, 413: err, 415: err },
      },
    },
    "/api/documents/{id}": {
      get: {
        tags: ["Evidence"], summary: "Download a document (claimant, assigned officer, admin; every attempt logged)", parameters: [user("u-nadia"), { ...id("Document", "uuid"), schema: { type: "string", format: "uuid" } }],
        responses: { 200: { description: "File bytes", content: { "application/octet-stream": {} } }, 403: err, 404: err },
      },
    },
    "/api/claims/{id}/assess": {
      post: {
        tags: ["Claims"], summary: "Record the assessed loss; payable = min(assessed, limit left) − excess", parameters: [user("u-ravi"), id("Claim", "CLM-2026-0008")],
        requestBody: body({ type: "object", required: ["version", "assessed_amount", "note"], properties: { ...versioned, assessed_amount: money, note: { type: "string" } } }),
        responses: { 200: ok("Claim"), 403: err, 409: err },
      },
    },
    "/api/claims/{id}/decision": {
      post: {
        tags: ["Claims"], summary: "Approve or reject",
        description: "Row lock + version check: concurrent approvals give one 200 and one 409. Payable over 10,000 needs a second officer (`awaiting_cosign`).",
        parameters: [user("u-ravi"), id("Claim", "CLM-2026-0008")],
        requestBody: body({ type: "object", required: ["version", "decision", "reason"], properties: { ...versioned, decision: { type: "string", enum: ["approve", "reject"] }, reason: { type: "string" } } }),
        responses: { 200: ok("Claim"), 403: err, 409: ok("stale_version, already_approved, cosign_required, assessment_required, evidence_missing") },
      },
    },
    "/api/claims/{id}/appeal": {
      post: { tags: ["Claims"], summary: "Appeal a rejection (once, within 30 days; goes to a different officer)", parameters: [user("u-ben"), id("Claim", "CLM-2026-0005")], requestBody: body({ type: "object", required: ["reason"], properties: { reason: { type: "string", minLength: 10 } } }), responses: { 200: ok("Claim"), 409: ok("appeal_used, appeal_window_closed") } },
    },
    "/api/claims/{id}/settle": {
      post: {
        tags: ["Settlement"], summary: "Pay an approved claim exactly once",
        description: "UNIQUE(claim_id) and a locked claim row stop a second payout. Same key replays (200); another key on a settled claim is 409 already_settled. A failed or timed-out payout is stored as failed (502) and retried on the same row with the same provider key.",
        parameters: [user("u-grace"), id("Claim", "CLM-2026-0006"), idem], requestBody: body({ type: "object", properties: { simulate } }),
        responses: { 201: ok("Paid", { type: "object", properties: { settlement: ref("Settlement"), replay: { type: "boolean" } } }), 200: ok("Replay"), 409: err, 502: ok("payout_failed or payout_timeout") },
      },
    },
    "/api/settlements": { get: { tags: ["Settlement"], summary: "Payment history", parameters: [user("u-grace")], responses: { 200: ok("Settlements", { type: "array", items: ref("Settlement") }) } } },
    "/api/analytics": { get: { tags: ["Operations"], summary: "Claim volumes, processing time, risk and anomaly indicators (no automatic decisions)", parameters: [user("u-admin")], responses: { 200: ok("Analytics") } } },
    "/api/integrity": { get: { tags: ["Operations"], summary: "Incident checks: duplicate payouts, missing evidence, premium mismatch, failed payouts, stalled claims, denied access", parameters: [user("u-admin")], responses: { 200: ok("Findings") } } },
    "/api/audit": { get: { tags: ["Operations"], summary: "Append-only audit trail (paginated)", parameters: [user("u-admin"), q("entity", { type: "string" }), q("entity_id", { type: "string" }), q("limit", { type: "integer", maximum: 200 }), q("offset", { type: "integer" })], responses: { 200: ok("Page") } } },
    "/api/notifications": { get: { tags: ["Operations"], summary: "Email/SMS sandbox outbox (own messages; admin sees all)", parameters: [user("u-ben")], responses: { 200: ok("Messages") } } },
    "/api/openapi": { get: { tags: ["Operations"], summary: "This document", responses: { 200: ok("OpenAPI 3.1") } } },
  },
  components: {
    responses: {
      Error: ok("Error", { type: "object", properties: { error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" }, details: {} } }, requestId: { type: "string" } } }),
    },
    schemas: {
      QuoteInput: {
        type: "object", required: ["product_code", "sum_insured", "age", "region", "prior_claims"],
        properties: { product_code: { type: "string", enum: ["motor", "home", "travel"] }, holder_id: { type: "string", description: "Required for agents" }, sum_insured: money, age: { type: "integer", minimum: 18, maximum: 100 }, region: { type: "string" }, prior_claims: { type: "integer", minimum: 0 }, addons: { type: "array", items: { type: "string" } } },
      },
      Quote: {
        type: "object",
        properties: { id: { type: "string" }, holder_id: { type: "string" }, product_code: { type: "string" }, rule_id: { type: "string" }, inputs: ref("QuoteInput"), breakdown: { type: "object" }, net_premium: money, tax: money, total_premium: money, risk_score: { type: "integer" }, referral_reasons: { type: "array", items: { type: "string" } }, status: { type: "string", enum: ["quoted", "referred", "declined", "accepted", "expired"] }, renewal_of: { type: ["string", "null"] }, valid_until: date },
      },
      Policy: {
        type: "object",
        properties: { id: { type: "string" }, holder_id: { type: "string" }, product_code: { type: "string" }, rule_id: { type: "string" }, sum_insured: money, annual_premium: money, effective_date: date, expiry_date: date, status: { type: "string" }, version: { type: "integer" }, renewed_from: { type: ["string", "null"] } },
      },
      ClaimSummary: {
        type: "object",
        properties: { id: { type: "string" }, policy_id: { type: "string" }, coverage_code: { type: "string" }, loss_date: date, amount_claimed: money, payable_amount: money, status: { type: "string", enum: ["incomplete", "under_review", "awaiting_cosign", "approved", "rejected", "appealed", "settled", "withdrawn"] }, assigned_officer: { type: ["string", "null"] } },
      },
      Settlement: { type: "object", properties: { id: { type: "string" }, claim_id: { type: "string" }, idempotency_key: { type: "string" }, amount: money, status: { type: "string", enum: ["pending", "succeeded", "failed"] }, attempts: { type: "integer" }, provider_ref: { type: ["string", "null"] }, last_error: { type: ["string", "null"] } } },
      Product: { type: "object", properties: { code: { type: "string" }, name: { type: "string" }, causes: { type: "array", items: { type: "string" } }, coverages: { type: "array", items: { type: "object" } }, exclusions: { type: "array", items: { type: "object" } } } },
      Rule: { type: "object", properties: { id: { type: "string" }, product_code: { type: "string" }, version: { type: "integer" }, status: { type: "string", enum: ["draft", "active", "retired", "rejected"] }, factors: ref("RuleFactors"), proposed_by: { type: "string" }, approved_by: { type: ["string", "null"] } } },
      RuleFactors: {
        type: "object",
        properties: {
          base_rate: { type: "string" }, min_premium: { type: "string" }, tax_rate: { type: "string" }, age_bands: { type: "array", items: { type: "object" } }, region_factors: { type: "object" }, region_points: { type: "object" },
          claim_loading: { type: "string" }, claim_points: { type: "integer" }, addon_loadings: { type: "object" }, refer_score: { type: "integer" }, min_sum_insured: { type: "string" }, max_sum_insured: { type: "string" }, high_value_share: { type: "string" }, high_value_points: { type: "integer" },
        },
      },
    },
  },
} as const;
