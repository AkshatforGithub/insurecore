import { authed } from "@/lib/auth";
import { body, route } from "@/lib/http";
import { settleClaim } from "@/lib/settlement";

export const POST = route<RouteContext<"/api/claims/[id]/settle">>(async (req, ctx) => {
  const b = (await body(req)) as Record<string, unknown>;
  const key = req.headers.get("idempotency-key") ?? b.idempotency_key;
  const out = await settleClaim(await authed(req, "finance"), (await ctx.params).id, { ...b, idempotency_key: key });
  return Response.json(out, { status: out.replay ? 200 : 201 });
});
