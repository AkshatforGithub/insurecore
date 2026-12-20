import { authed } from "@/lib/auth";
import { body, route } from "@/lib/http";
import { assessClaim } from "@/lib/claims";

export const POST = route<RouteContext<"/api/claims/[id]/assess">>(async (req, ctx) =>
  assessClaim(await authed(req, "claims_officer", "admin"), (await ctx.params).id, await body(req)));
