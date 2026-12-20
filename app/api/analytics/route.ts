import { authed } from "@/lib/auth";
import { route } from "@/lib/http";
import { analytics } from "@/lib/ops";

export const GET = route(async (req) => { await authed(req, "admin", "underwriter", "claims_officer"); return analytics(); });
