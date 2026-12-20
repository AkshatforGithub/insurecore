import { authed } from "@/lib/auth";
import { route } from "@/lib/http";
import { openDocument } from "@/lib/claims";

export const GET = route<RouteContext<"/api/documents/[id]">>(async (req, ctx) => openDocument(await authed(req), (await ctx.params).id));
