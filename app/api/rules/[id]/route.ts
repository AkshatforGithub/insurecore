import { authed } from "@/lib/auth";
import { body, route } from "@/lib/http";
import { reviewRule } from "@/lib/rules";

export const POST = route<RouteContext<"/api/rules/[id]">>(async (req, ctx) =>
  reviewRule(await authed(req, "underwriter", "admin"), (await ctx.params).id, await body(req)));
