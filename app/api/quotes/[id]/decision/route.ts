import { authed } from "@/lib/auth";
import { body, route } from "@/lib/http";
import { decideQuote } from "@/lib/quotes";

export const POST = route<RouteContext<"/api/quotes/[id]/decision">>(async (req, ctx) =>
  decideQuote(await authed(req, "underwriter"), (await ctx.params).id, await body(req)));
