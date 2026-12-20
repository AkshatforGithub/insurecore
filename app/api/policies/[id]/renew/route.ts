import { authed } from "@/lib/auth";
import { route } from "@/lib/http";
import { renewPolicy } from "@/lib/policies";

export const POST = route<RouteContext<"/api/policies/[id]/renew">>(async (req, ctx) =>
  Response.json(await renewPolicy(await authed(req, "policyholder", "agent", "admin"), (await ctx.params).id), { status: 201 }));
