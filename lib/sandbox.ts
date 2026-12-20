/**
 * Sandbox stand-ins for the payment provider, identity check and email/SMS gateway.
 * Every call goes through withTimeout so a hung provider surfaces as a clean error.
 * `simulate` lets the demo and tests force the failure paths.
 */
export type Simulate = "ok" | "fail" | "timeout";
export class ProviderError extends Error {
  constructor(public kind: "declined" | "timeout", message: string) { super(message); }
}

const PROVIDER_TIMEOUT_MS = 1500;

export async function withTimeout<T>(p: Promise<T>, ms = PROVIDER_TIMEOUT_MS): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, rej) => { t = setTimeout(() => rej(new ProviderError("timeout", "Provider timed out")), ms); });
  try { return await Promise.race([p, timeout]); } finally { clearTimeout(t); }
}

const ref = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`;
const hang = () => new Promise<never>(() => {});

async function call<T>(simulate: Simulate | undefined, ok: () => T, declined: string, timeoutMs?: number): Promise<T> {
  return withTimeout((async () => {
    if (simulate === "timeout") return hang();
    if (simulate === "fail") throw new ProviderError("declined", declined);
    return ok();
  })(), timeoutMs);
}

/** Charge a premium. The idempotency key is what the real provider would dedupe on. */
export const charge = (amount: string, idempotencyKey: string, simulate?: Simulate) =>
  call(simulate, () => ({ providerRef: ref("sbx_ch"), amount, idempotencyKey }), "Card declined by the sandbox");

/** Pay a claim out to the policyholder. */
export const payout = (amount: string, idempotencyKey: string, simulate?: Simulate, timeoutMs?: number) =>
  call(simulate, () => ({ providerRef: ref("sbx_po"), amount, idempotencyKey }), "Payout rejected by the sandbox bank", timeoutMs);

/** Identity check mock: two letters + six digits whose digit sum is not divisible by 7 passes. */
export async function verifyIdentity(nationalId: string) {
  return withTimeout((async () => {
    const m = /^[A-Z]{2}(\d{6})$/.exec(nationalId);
    if (!m) return { result: "failed" as const, reason: "Document number has the wrong format" };
    const sum = [...m[1]].reduce((s, d) => s + Number(d), 0);
    return sum % 7 === 0
      ? { result: "failed" as const, reason: "Checksum did not match the issuing registry" }
      : { result: "verified" as const, reason: "Document number format and checksum valid" };
  })());
}
