import { authed } from "@/lib/auth";
import { body, route } from "@/lib/http";
import { appealClaim } from "@/lib/claims";

export const POST = route<RouteContext<"/api/claims/[id]/appeal">>(async (req, ctx) =>
  appealClaim(await authed(req, "policyholder"), (await ctx.params).id, await body(req)));
