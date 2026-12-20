import { q1 } from "./db";
import { ApiError, forbidden } from "./http";
import type { Role } from "./types";

export type User = { id: string; name: string; email: string; phone: string | null; role: Role; national_id: string | null; kyc_status: string; agent_id: string | null };

/** Demo identity: the user id travels in the x-demo-user header. */
export async function getUser(req: Request): Promise<User> {
  const id = req.headers.get("x-demo-user");
  if (!id) throw new ApiError(401, "unauthenticated", "Sign in with a demo account");
  const u = await q1<User>("SELECT id, name, email, phone, role, national_id, kyc_status, agent_id FROM users WHERE id = $1", [id]);
  if (!u) throw new ApiError(401, "unauthenticated", "Unknown user");
  return u;
}

export async function authed(req: Request, ...roles: Role[]) {
  const u = await getUser(req);
  if (roles.length && !roles.includes(u.role)) throw forbidden(`This action needs one of: ${roles.join(", ")}`);
  return u;
}

export const STAFF: Role[] = ["agent", "underwriter", "claims_officer", "finance", "admin"];

// ---- sensitive fields ----
export const maskId = (v: string | null) => (v ? `••••${v.slice(-4)}` : null);
export const maskEmail = (e: string) => e.replace(/^(.).*?(@.*)$/, "$1***$2");
export const maskPhone = (p: string | null) => (p ? `${p.slice(0, 3)}•••${p.slice(-2)}` : null);

/** National id and contact details are shown in full only to the person themself and to admins. */
export function personView(viewer: User, p: { id: string; national_id?: string | null; email?: string; phone?: string | null }) {
  const full = viewer.role === "admin" || viewer.id === p.id;
  return {
    ...p,
    national_id: full ? p.national_id ?? null : maskId(p.national_id ?? null),
    email: p.email === undefined ? undefined : full || viewer.role === "agent" ? p.email : maskEmail(p.email),
    phone: p.phone === undefined ? undefined : full || viewer.role === "agent" ? p.phone : maskPhone(p.phone),
  };
}
