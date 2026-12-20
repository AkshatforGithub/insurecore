import { authed } from "@/lib/auth";
import { route } from "@/lib/http";
import { getPolicy } from "@/lib/policies";

export const GET = route<RouteContext<"/api/policies/[id]">>(async (req, ctx) => getPolicy(await authed(req), (await ctx.params).id));
