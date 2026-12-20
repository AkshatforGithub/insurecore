import { authed } from "@/lib/auth";
import { body, route } from "@/lib/http";
import { previewQuote } from "@/lib/quotes";

export const POST = route(async (req) => { await authed(req); return previewQuote(await body(req)); });
