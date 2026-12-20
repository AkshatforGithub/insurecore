import { authed } from "@/lib/auth";
import { body, route } from "@/lib/http";
import { endorsePolicy } from "@/lib/policies";

export const POST = route<RouteContext<"/api/policies/[id]/endorse">>(async (req, ctx) =>
  endorsePolicy(await authed(req, "policyholder", "agent", "admin"), (await ctx.params).id, await body(req)));
