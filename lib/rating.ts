import Decimal from "decimal.js";

/**
 * Premium, eligibility and payout rules. Pure functions, no database.
 * Money is Decimal throughout; each line of a breakdown is rounded half-up to 2 dp
 * and the total is the sum of the rounded lines, so what the customer sees adds up.
 */
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export type Money = string; // "1234.50"
const D = (v: Decimal.Value) => new Decimal(v);
export const money = (v: Decimal.Value): Money => D(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);

export type RuleFactors = {
  base_rate: string; // fraction of the sum insured
  min_premium: string;
  tax_rate: string;
  age_bands: { max: number; factor: string; points: number }[];
  region_factors: Record<string, string>;
  claim_loading: string; // +x per prior claim
  claim_points: number;
  addon_loadings: Record<string, string>; // fraction of the adjusted base premium
  refer_score: number;
  min_sum_insured: string;
  max_sum_insured: string;
  high_value_share: string; // sum insured above this share of the max adds risk points
  high_value_points: number;
  region_points: Record<string, number>;
};

export type QuoteInputs = { sum_insured: string; age: number; region: string; prior_claims: number; addons: string[] };

export type Breakdown = {
  lines: { label: string; detail: string; amount: Money }[];
  net: Money;
  tax: Money;
  total: Money;
};

export type Priced = {
  breakdown: Breakdown;
  net: Money;
  tax: Money;
  total: Money;
  riskScore: number;
  referralReasons: string[];
};

export class RatingError extends Error {}

export function priceQuote(f: RuleFactors, inp: QuoteInputs): Priced {
  const si = D(inp.sum_insured);
  if (!si.isFinite() || si.lte(0)) throw new RatingError("Sum insured must be a positive amount");
  if (si.lt(f.min_sum_insured)) throw new RatingError(`Sum insured must be at least ${money(f.min_sum_insured)}`);
  if (!Number.isInteger(inp.age) || inp.age < 18 || inp.age > 100) throw new RatingError("Age must be between 18 and 100");
  if (!Number.isInteger(inp.prior_claims) || inp.prior_claims < 0) throw new RatingError("Prior claims must be zero or more");
  const regionFactor = f.region_factors[inp.region];
  if (!regionFactor) throw new RatingError(`Unknown region: ${inp.region}`);
  for (const a of inp.addons) if (!(a in f.addon_loadings)) throw new RatingError(`Unknown add-on: ${a}`);
  const band = f.age_bands.find((b) => inp.age <= b.max);
  if (!band) throw new RatingError("No age band for that age");

  const base = si.mul(f.base_rate);
  const claimsFactor = D(1).plus(D(f.claim_loading).mul(inp.prior_claims));
  const adjusted = base.mul(band.factor).mul(regionFactor).mul(claimsFactor);

  const lines: Breakdown["lines"] = [
    { label: "Base premium", detail: `${money(si)} × ${f.base_rate}`, amount: money(base) },
    { label: "Age factor", detail: `age ${inp.age} × ${band.factor}`, amount: money(base.mul(band.factor).minus(base)) },
    { label: "Region factor", detail: `${inp.region} × ${regionFactor}`, amount: money(base.mul(band.factor).mul(regionFactor).minus(base.mul(band.factor))) },
    { label: "Claims history", detail: `${inp.prior_claims} prior × ${claimsFactor.toFixed(2)}`, amount: money(adjusted.minus(base.mul(band.factor).mul(regionFactor))) },
  ];
  let net = D(0);
  for (const l of lines) net = net.plus(l.amount);
  for (const a of [...inp.addons].sort()) {
    const amt = money(adjusted.mul(f.addon_loadings[a]));
    lines.push({ label: `Add-on: ${a.replace(/_/g, " ")}`, detail: `${f.addon_loadings[a]} of adjusted`, amount: amt });
    net = net.plus(amt);
  }
  if (net.lt(f.min_premium)) {
    lines.push({ label: "Minimum premium top-up", detail: `floor ${money(f.min_premium)}`, amount: money(D(f.min_premium).minus(net)) });
    net = D(f.min_premium);
  }
  const tax = money(net.mul(f.tax_rate));
  const total = money(net.plus(tax));

  let riskScore = band.points + inp.prior_claims * f.claim_points + (f.region_points[inp.region] ?? 0);
  const reasons: string[] = [];
  if (si.gt(D(f.max_sum_insured).mul(f.high_value_share))) riskScore += f.high_value_points;
  if (si.gt(f.max_sum_insured)) reasons.push(`Sum insured above the ${money(f.max_sum_insured)} automatic limit`);
  if (riskScore >= f.refer_score) reasons.push(`Risk score ${riskScore} at or above ${f.refer_score}`);

  return { breakdown: { lines, net: money(net), tax, total }, net: money(net), tax, total, riskScore, referralReasons: reasons };
}

// ---- dates (YYYY-MM-DD strings, UTC) ----
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const daysBetween = (a: string, b: string) => Math.round((ms(b) - ms(a)) / 86400000);
export const addDays = (d: string, n: number) => new Date(ms(d) + n * 86400000).toISOString().slice(0, 10);
export function addMonths(d: string, n: number) {
  const x = new Date(ms(d));
  const day = x.getUTCDate();
  x.setUTCDate(1);
  x.setUTCMonth(x.getUTCMonth() + n);
  const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
  x.setUTCDate(Math.min(day, last));
  return x.toISOString().slice(0, 10);
}
export const today = () => new Date().toISOString().slice(0, 10);
/** A term starting on `effective` ends the day before the same date `months` later (inclusive term). */
export const termEnd = (effective: string, months: number) => addDays(addMonths(effective, months), -1);

/** Premium difference for a mid-term change, charged for the remaining days (both ends inclusive). */
export function proRata(oldPremium: Decimal.Value, newPremium: Decimal.Value, effective: string, expiry: string, changeDate: string): Money {
  if (changeDate < effective || changeDate > expiry) throw new RatingError("Change date must fall inside the policy term");
  const term = daysBetween(effective, expiry) + 1;
  const remaining = daysBetween(changeDate, expiry) + 1;
  return money(D(newPremium).minus(oldPremium).mul(remaining).div(term));
}

export type EligibilityInput = {
  policy: { effective_date: string; expiry_date: string; status: string };
  coverage: { code: string; waiting_days: number } | null;
  excludedCauses: { cause: string; description: string }[];
  claim: { loss_date: string; cause: string; amount_claimed: string; reported_on: string };
  reportWindowDays: number;
};
export type Check = { rule: string; ok: boolean; detail: string };

/** Every documented rule is evaluated so the result explains itself, pass or fail. */
export function checkEligibility(i: EligibilityInput): { eligible: boolean; checks: Check[] } {
  const { policy, coverage, claim } = i;
  const checks: Check[] = [];
  const amount = D(claim.amount_claimed || "0");
  checks.push({ rule: "amount", ok: amount.isFinite() && amount.gt(0), detail: "Claimed amount must be above zero" });
  checks.push({ rule: "policy_status", ok: policy.status === "active", detail: `Policy is ${policy.status}` });
  checks.push({
    rule: "loss_in_term",
    ok: claim.loss_date >= policy.effective_date && claim.loss_date <= policy.expiry_date,
    detail: `Loss on ${claim.loss_date}; cover runs ${policy.effective_date} to ${policy.expiry_date} inclusive`,
  });
  checks.push({ rule: "not_future", ok: claim.loss_date <= claim.reported_on, detail: "Loss date cannot be in the future" });
  const lag = daysBetween(claim.loss_date, claim.reported_on);
  checks.push({ rule: "report_window", ok: lag <= i.reportWindowDays, detail: `Reported ${lag} day(s) after the loss; window is ${i.reportWindowDays}` });
  checks.push({ rule: "coverage_held", ok: !!coverage, detail: coverage ? `Coverage ${coverage.code} is on the policy` : "That coverage is not on this policy" });
  if (coverage) {
    const sinceStart = daysBetween(policy.effective_date, claim.loss_date);
    checks.push({
      rule: "waiting_period",
      ok: sinceStart >= coverage.waiting_days,
      detail: coverage.waiting_days ? `${coverage.waiting_days}-day waiting period; loss on day ${sinceStart}` : "No waiting period",
    });
  }
  const ex = i.excludedCauses.find((e) => e.cause === claim.cause);
  checks.push({ rule: "exclusion", ok: !ex, detail: ex ? `Excluded cause: ${ex.description}` : `Cause "${claim.cause}" is not excluded` });
  return { eligible: checks.every((c) => c.ok), checks };
}

/** What can be paid: the assessed loss capped at the limit left on the coverage, less the deductible, never negative. */
export function payable(assessed: Decimal.Value, limit: Decimal.Value, deductible: Decimal.Value, alreadyPaid: Decimal.Value = 0): Money {
  const room = Decimal.max(0, D(limit).minus(alreadyPaid));
  return money(Decimal.max(0, Decimal.min(assessed, room).minus(deductible)));
}
