import { authed } from "@/lib/auth";
import { route } from "@/lib/http";
import { integrity } from "@/lib/ops";

export const GET = route(async (req) => { await authed(req, "admin"); return integrity(); });
