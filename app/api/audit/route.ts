import { authed } from "@/lib/auth";
import { params, route } from "@/lib/http";
import { auditTrail } from "@/lib/ops";

export const GET = route(async (req) => { await authed(req, "admin"); return auditTrail(params(req)); });
