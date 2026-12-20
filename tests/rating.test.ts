import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { addMonths, checkEligibility, payable, priceQuote, proRata, RatingError, termEnd, type EligibilityInput, type RuleFactors } from "@/lib/rating";

// The launch motor rule, read from the seed so the test and the data agree.
const seed = fs.readFileSync("db/seed.sql", "utf8");
const motor = JSON.parse(seed.match(/\('rr-motor-1','motor',1,'(.*?)','active'/)![1]) as RuleFactors;
const base = { sum_insured: "24000", age: 34, region: "urban", prior_claims: 0, addons: ["theft", "glass"] };

describe("priceQuote", () => {
  it("prices a standard motor quote with a line-by-line breakdown that adds up", () => {
    const r = priceQuote(motor, base);
    expect(r.net).toBe("968.76");
    expect(r.tax).toBe("77.50");
    expect(r.total).toBe("1046.26");
    const sum = r.breakdown.lines.reduce((s, l) => s + Math.round(Number(l.amount) * 100), 0);
    expect(sum).toBe(96876);
    expect(r.referralReasons).toEqual([]);
  });

  it("refers young drivers with claims history to an underwriter", () => {
    const r = priceQuote(motor, { ...base, age: 23, prior_claims: 1, sum_insured: "30000", addons: ["theft"] });
    expect(r.riskScore).toBe(60);
    expect(r.referralReasons[0]).toMatch(/Risk score 60/);
  });

  it("refers sums insured above the automatic limit", () => {
    expect(priceQuote(motor, { ...base, sum_insured: "90000" }).referralReasons.some((x) => x.includes("automatic limit"))).toBe(true);
  });

  it("applies the minimum premium floor", () => {
    const r = priceQuote(motor, { ...base, sum_insured: "3000", region: "rural", addons: [] });
    expect(r.net).toBe("350.00");
    expect(r.breakdown.lines.at(-1)!.label).toMatch(/Minimum/);
  });

  it("rounds half-up at 2 dp using Decimal, not floats", () => {
    // 0.1 + 0.2 style trap: 3333.33 × 0.030 = 99.9999 → 100.00
    const r = priceQuote({ ...motor, min_premium: "1" }, { ...base, sum_insured: "3333.33", region: "suburban", addons: [] });
    expect(r.breakdown.lines[0].amount).toBe("100.00");
  });

  it("rejects bad input", () => {
    expect(() => priceQuote(motor, { ...base, sum_insured: "100" })).toThrow(RatingError);
    expect(() => priceQuote(motor, { ...base, age: 16 })).toThrow(/Age/);
    expect(() => priceQuote(motor, { ...base, region: "moon" })).toThrow(/region/);
    expect(() => priceQuote(motor, { ...base, addons: ["jetpack"] })).toThrow(/add-on/);
  });
});

describe("dates and pro-rata", () => {
  it("builds inclusive annual terms and clamps month ends", () => {
    expect(termEnd("2026-03-01", 12)).toBe("2027-02-28");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
  });
  it("charges the premium difference for the remaining days only", () => {
    // 365-day term, change on day 1 → full difference; change on last day → 1/365.
    expect(proRata("1000", "1365", "2026-01-01", "2026-12-31", "2026-01-01")).toBe("365.00");
    expect(proRata("1000", "1365", "2026-01-01", "2026-12-31", "2026-12-31")).toBe("1.00");
    expect(proRata("1365", "1000", "2026-01-01", "2026-12-31", "2026-07-02")).toBe("-183.00");
    expect(() => proRata("1", "2", "2026-01-01", "2026-12-31", "2027-01-01")).toThrow(/inside/);
  });
});

describe("checkEligibility", () => {
  const input = (over: Partial<EligibilityInput["claim"]> = {}, more: Partial<EligibilityInput> = {}): EligibilityInput => ({
    policy: { effective_date: "2026-01-01", expiry_date: "2026-12-31", status: "active" },
    coverage: { code: "theft", waiting_days: 14 },
    excludedCauses: [{ cause: "racing", description: "Racing" }],
    claim: { loss_date: "2026-06-01", cause: "theft", amount_claimed: "5000", reported_on: "2026-06-10", ...over },
    reportWindowDays: 60,
    ...more,
  });
  const failed = (i: EligibilityInput) => checkEligibility(i).checks.filter((c) => !c.ok).map((c) => c.rule);

  it("passes a normal claim", () => expect(checkEligibility(input()).eligible).toBe(true));
  it("treats the first and last day of cover as covered", () => {
    expect(failed(input({ loss_date: "2026-12-31", reported_on: "2027-01-02" }))).toEqual([]);
    expect(failed(input({ loss_date: "2026-01-15", reported_on: "2026-01-15" }))).toEqual([]);
  });
  it("rejects losses outside the term", () => {
    expect(failed(input({ loss_date: "2025-12-31", reported_on: "2026-01-05" }))).toContain("loss_in_term");
    expect(failed(input({ loss_date: "2027-01-01", reported_on: "2027-01-02" }))).toContain("loss_in_term");
  });
  it("enforces waiting periods, exclusions, reporting window, future dates and coverage", () => {
    expect(failed(input({ loss_date: "2026-01-10", reported_on: "2026-01-11" }))).toEqual(["waiting_period"]);
    expect(failed(input({ cause: "racing" }))).toEqual(["exclusion"]);
    expect(failed(input({ reported_on: "2026-08-15" }))).toEqual(["report_window"]);
    expect(failed(input({ loss_date: "2026-06-20" }))).toEqual(["not_future"]);
    expect(failed(input({}, { coverage: null }))).toEqual(["coverage_held"]);
    expect(failed(input({ amount_claimed: "0" }))).toEqual(["amount"]);
  });
});

describe("payable", () => {
  it("caps at the remaining limit and takes off the deductible", () => {
    expect(payable("5000", "25000", "750")).toBe("4250.00");
    expect(payable("30000", "25000", "750")).toBe("24250.00");
    expect(payable("5000", "25000", "750", "22000")).toBe("2250.00");
    expect(payable("400", "2000", "500")).toBe("0.00");
    expect(payable("100", "2000", "0", "2500")).toBe("0.00");
  });
});

describe("benchmark", () => {
  it("prices 10,000 quotes quickly and deterministically", () => {
    const t = performance.now();
    let last = "";
    for (let i = 0; i < 10000; i++) last = priceQuote(motor, { ...base, sum_insured: String(5000 + (i % 70000)), prior_claims: i % 3 }).total;
    const ms = performance.now() - t;
    console.log(`priced 10000 quotes in ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(3000);
    expect(priceQuote(motor, { ...base, sum_insured: String(5000 + (9999 % 70000)), prior_claims: 9999 % 3 }).total).toBe(last);
  });
});
