import { authed } from "@/lib/auth";
import { body, params, route } from "@/lib/http";
import { createQuote, listQuotes } from "@/lib/quotes";

export const GET = route(async (req) => listQuotes(await authed(req), params(req).status));
export const POST = route(async (req) =>
  Response.json(await createQuote(await authed(req, "policyholder", "agent", "admin"), await body(req)), { status: 201 }));
