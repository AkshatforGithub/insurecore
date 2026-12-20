import { authed } from "@/lib/auth";
import { body, route } from "@/lib/http";
import { acceptQuote } from "@/lib/quotes";

export const POST = route<RouteContext<"/api/quotes/[id]/accept">>(async (req, ctx) => {
  const b = (await body(req)) as Record<string, unknown>;
  const key = req.headers.get("idempotency-key") ?? b.idempotency_key;
  const out = await acceptQuote(await authed(req, "policyholder"), (await ctx.params).id, { ...b, idempotency_key: key });
  return Response.json(out, { status: out.replay ? 200 : 201 });
});
