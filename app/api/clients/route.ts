import { authed, personView } from "@/lib/auth";
import { q } from "@/lib/db";
import { route } from "@/lib/http";

/** An agent's own clients (admins see every policyholder). Identity numbers stay masked. */
export const GET = route(async (req) => {
  const u = await authed(req, "agent", "admin");
  const rows = await q<{ id: string; name: string; email: string; phone: string | null; national_id: string | null; kyc_status: string; policies: number }>(
    `SELECT u.id, u.name, u.email, u.phone, u.national_id, u.kyc_status,
            (SELECT count(*)::int FROM policies p WHERE p.holder_id = u.id) AS policies
     FROM users u WHERE u.role = 'policyholder' AND ($1::text IS NULL OR u.agent_id = $1) ORDER BY u.name`,
    [u.role === "agent" ? u.id : null]);
  return rows.map((r) => personView(u, r));
});
