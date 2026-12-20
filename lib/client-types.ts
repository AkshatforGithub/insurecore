export type Coverage = { code: string; name: string; kind: "primary" | "addon"; limit: string | null; deductible: string; waiting_days?: number; required_docs?: string[] };
export type Product = { code: string; name: string; description: string; causes: string[]; regions: string[]; coverages: Coverage[]; exclusions: { cause: string; description: string }[]; rule_version: number; report_window_days: number };
export type BreakdownLine = { label: string; detail: string; amount: string };
export type Breakdown = { lines: BreakdownLine[]; net: string; tax: string; total: string };
export type Inputs = { sum_insured: string; age: number; region: string; prior_claims: number; addons: string[] };
export type Quote = {
  id: string; holder_id: string; holder_name: string; product_code: string; product_name: string; rule_version: number; inputs: Inputs; breakdown: Breakdown;
  net_premium: string; tax: string; total_premium: string; risk_score: number; referral_reasons: string[]; status: string; uw_note: string | null; renewal_of: string | null; valid_until: string; created_at: string;
};
export type Policy = {
  id: string; holder_id: string; holder_name: string; product_code: string; product_name: string; rule_version: number; inputs: Inputs; sum_insured: string; annual_premium: string;
  effective_date: string; expiry_date: string; live_status: string; days_left: number; version: number; renewed_from: string | null; coverages: Coverage[];
};
export type ClaimRow = {
  id: string; policy_id: string; coverage_code: string; loss_date: string; cause: string; amount_claimed: string; assessed_amount: string | null; payable_amount: string | null;
  status: string; assigned_officer: string | null; officer_name: string | null; first_approver: string | null; created_at: string; decided_at: string | null; holder_name: string; product_code: string;
  settlement_id: string | null; settlement_status: string | null;
};
export type Page<T> = { data: T[]; total: number; limit: number; offset: number };
