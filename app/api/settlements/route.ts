import { authed } from "@/lib/auth";
import { route } from "@/lib/http";
import { listSettlements } from "@/lib/settlement";

export const GET = route(async (req) => { await authed(req, "finance", "admin"); return listSettlements(); });
