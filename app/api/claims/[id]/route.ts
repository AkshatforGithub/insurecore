import { authed } from "@/lib/auth";
import { route } from "@/lib/http";
import { getClaim } from "@/lib/claims";

export const GET = route<RouteContext<"/api/claims/[id]">>(async (req, ctx) => getClaim(await authed(req), (await ctx.params).id));
