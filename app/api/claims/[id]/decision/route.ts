import { authed } from "@/lib/auth";
import { body, route } from "@/lib/http";
import { decideClaim } from "@/lib/claims";

export const POST = route<RouteContext<"/api/claims/[id]/decision">>(async (req, ctx) =>
  decideClaim(await authed(req, "claims_officer", "admin"), (await ctx.params).id, await body(req)));
