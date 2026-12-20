import { z } from "zod";
import { q } from "./db";
import type { User } from "./auth";
import { money, priceQuote, type QuoteInputs, type RuleFactors } from "./rating";

/**
 * Claims analytics from the system of record. Anomaly flags are indicators for a human to look at;
 * nothing here changes a claim, a policy or a price.
 */
export async function analytics() {
  const [monthly, byStatus, processing, risk, anomalies] = await Promise.all([
    q(`SELECT to_char(date_trunc('month', c.created_at), 'YYYY-MM') AS month, p.product_code, count(*)::int AS claims
       FROM claims c JOIN policies p ON p.id = c.policy_id
       WHERE c.created_at >= date_trunc('month', now()) - interval '11 months' GROUP BY 1, 2 ORDER BY 1, 2`),
    q("SELECT status, count(*)::int AS n FROM claims GROUP BY status ORDER BY n DESC"),
    q(`SELECT p.product_code, count(*)::int AS decided,
              round(avg(extract(epoch FROM c.decided_at - c.created_at) / 86400)::numeric, 1)::text AS avg_days,
              round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM c.decided_at - c.created_at) / 86400))::numeric, 1)::text AS median_days
       FROM claims c JOIN policies p ON p.id = c.policy_id WHERE c.decided_at IS NOT NULL GROUP BY 1 ORDER BY 1`),
    q(`SELECT pr.code AS product_code, pr.name,
              (SELECT count(*)::int FROM policies p WHERE p.product_code = pr.code) AS policies,
              (SELECT count(*)::int FROM claims c JOIN policies p ON p.id = c.policy_id WHERE p.product_code = pr.code) AS claims,
              (SELECT COALESCE(sum(pp.amount), 0)::text FROM premium_payments pp JOIN policies p ON p.id = pp.policy_id WHERE p.product_code = pr.code AND pp.status = 'succeeded') AS premium,
              (SELECT COALESCE(sum(s.amount), 0)::text FROM settlements s JOIN claims c ON c.id = s.claim_id JOIN policies p ON p.id = c.policy_id WHERE p.product_code = pr.code AND s.status = 'succeeded') AS paid,
              (SELECT COALESCE(round(avg(c.payable_amount), 2), 0)::text FROM claims c JOIN policies p ON p.id = c.policy_id WHERE p.product_code = pr.code AND c.status IN ('approved','settled')) AS avg_severity
       FROM products pr ORDER BY pr.code`),
    q(`WITH flagged AS (
         SELECT c.id, c.holder_id, u.name AS holder_name, c.status, c.amount_claimed, c.loss_date, p.effective_date, pc.limit_amount,
                (c.loss_date - p.effective_date) < 30 AS early_loss,
                c.amount_claimed >= pc.limit_amount * 0.9 AS near_limit,
                (SELECT count(*) FROM claims x WHERE x.holder_id = c.holder_id AND x.created_at < c.created_at AND x.created_at >= c.created_at - interval '180 days') >= 3 AS repeat_claimant,
                (c.created_at::date - c.loss_date) > 45 AS late_report
         FROM claims c JOIN policies p ON p.id = c.policy_id JOIN users u ON u.id = c.holder_id
         JOIN policy_coverages pc ON pc.policy_id = c.policy_id AND pc.coverage_code = c.coverage_code)
       SELECT * FROM flagged WHERE early_loss OR near_limit OR repeat_claimant OR late_report ORDER BY id DESC`),
  ]);
  const riskRows = risk.map((r) => ({
    ...r,
    frequency: r.policies ? (r.claims / r.policies).toFixed(2) : "0.00",
    loss_ratio: Number(r.premium) > 0 ? (Number(r.paid) / Number(r.premium)).toFixed(2) : "0.00",
  }));
  const flags = anomalies.map((a) => ({
    id: a.id, holder_name: a.holder_name, status: a.status, amount_claimed: a.amount_claimed,
    flags: (["early_loss", "near_limit", "repeat_claimant", "late_report"] as const).filter((k) => a[k]),
  }));
  return { monthly, by_status: byStatus, processing, risk: riskRows, anomalies: flags, note: "Indicators only. No claim or underwriting decision is made from these figures." };
}

type Finding = { check: string; title: string; severity: "high" | "medium" | "low"; items: Record<string, unknown>[] };

/** Incident checks for the admin desk: each one is a query a person would run during an investigation. */
export async function integrity(): Promise<Finding[]> {
  const [dupPay, noEvidence, policies, failed, stale, denied] = await Promise.all([
    q(`SELECT c.id AS claim_id, c.status, count(s.id)::int AS settlements FROM claims c JOIN settlements s ON s.claim_id = c.id
       WHERE s.status = 'succeeded' GROUP BY c.id HAVING count(s.id) > 1 OR c.status <> 'settled'`),
    q(`SELECT c.id AS claim_id, c.status, ARRAY(SELECT unnest(cv.required_docs) EXCEPT SELECT d.doc_type FROM documents d WHERE d.claim_id = c.id) AS missing
       FROM claims c JOIN policies p ON p.id = c.policy_id JOIN coverages cv ON cv.product_code = p.product_code AND cv.code = c.coverage_code
       WHERE c.status IN ('awaiting_cosign','approved','settled')`),
    q<{ id: string; annual_premium: string; inputs: QuoteInputs; factors: RuleFactors; version: number; product_code: string }>(
      `SELECT p.id, p.annual_premium, p.inputs, r.factors, r.version, p.product_code FROM policies p JOIN rating_rules r ON r.id = p.rule_id WHERE p.status = 'active'`),
    q("SELECT s.id AS settlement_id, s.claim_id, s.amount, s.attempts, s.last_error, s.created_at FROM settlements s WHERE s.status IN ('failed','pending')"),
    q(`SELECT c.id AS claim_id, c.status, c.assigned_officer, (now()::date - COALESCE(max(a.at), c.created_at)::date) AS idle_days
       FROM claims c LEFT JOIN audit_log a ON a.entity = 'claim' AND a.entity_id = c.id
       WHERE c.status IN ('incomplete','under_review','awaiting_cosign','appealed') GROUP BY c.id
       HAVING now() - COALESCE(max(a.at), c.created_at) > interval '14 days' OR c.assigned_officer IS NULL`),
    q(`SELECT l.document_id, d.claim_id, l.user_id, u.role, l.at FROM doc_access_log l JOIN documents d ON d.id = l.document_id JOIN users u ON u.id = l.user_id
       WHERE NOT l.allowed AND l.at > now() - interval '30 days' ORDER BY l.at DESC LIMIT 50`),
  ]);
  const mismatched = policies.flatMap((p) => {
    const expected = priceQuote(p.factors, p.inputs).net;
    return expected === money(p.annual_premium) ? [] : [{ policy_id: p.id, stored: p.annual_premium, recomputed: expected, rule: `${p.product_code} v${p.version}` }];
  });
  return [
    { check: "duplicate_settlement", title: "Claims paid more than once, or paid without being settled", severity: "high", items: dupPay },
    { check: "approved_without_evidence", title: "Approved claims missing required evidence", severity: "high", items: noEvidence.filter((r) => r.missing.length) },
    { check: "premium_mismatch", title: "Stored premium differs from a recompute on its rule version", severity: "medium", items: mismatched },
    { check: "failed_settlement", title: "Payouts that failed or never finished", severity: "medium", items: failed },
    { check: "stalled_claim", title: "Open claims idle for 14+ days or without an officer", severity: "low", items: stale },
    { check: "denied_document_access", title: "Refused document access attempts (30 days)", severity: "low", items: denied },
  ];
}

const auditSchema = z.object({
  entity: z.string().optional(),
  entity_id: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export async function auditTrail(raw: Record<string, string>) {
  const f = auditSchema.parse(raw);
  const args: unknown[] = [f.entity ?? null, f.entity_id ?? null];
  const where = "WHERE ($1::text IS NULL OR a.entity = $1) AND ($2::text IS NULL OR a.entity_id = $2)";
  const [total] = await q<{ n: number }>(`SELECT count(*)::int AS n FROM audit_log a ${where}`, args);
  const data = await q(
    `SELECT a.*, u.name AS actor_name, u.role AS actor_role FROM audit_log a LEFT JOIN users u ON u.id = a.actor ${where}
     ORDER BY a.at DESC, a.id DESC LIMIT $3 OFFSET $4`, [...args, f.limit, f.offset]);
  return { data, total: total.n, limit: f.limit, offset: f.offset };
}

export const notificationsFor = (user: User) =>
  user.role === "admin"
    ? q("SELECT n.*, u.name AS user_name FROM notifications n JOIN users u ON u.id = n.user_id ORDER BY n.created_at DESC, n.id DESC LIMIT 100")
    : q("SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50", [user.id]);
