import { authed } from "@/lib/auth";
import { body, params, route } from "@/lib/http";
import { listClaims, submitClaim } from "@/lib/claims";

export const GET = route(async (req) => listClaims(await authed(req), params(req)));
export const POST = route(async (req) =>
  Response.json(await submitClaim(await authed(req, "policyholder", "agent", "admin"), await body(req)), { status: 201 }));
