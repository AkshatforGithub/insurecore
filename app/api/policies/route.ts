import { authed } from "@/lib/auth";
import { route } from "@/lib/http";
import { listPolicies } from "@/lib/policies";

export const GET = route(async (req) => listPolicies(await authed(req)));
