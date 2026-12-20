import { authed, STAFF } from "@/lib/auth";
import { body, route } from "@/lib/http";
import { listRules, proposeRule } from "@/lib/rules";

export const GET = route(async (req) => { await authed(req, ...STAFF); return listRules(); });
export const POST = route(async (req) => Response.json(await proposeRule(await authed(req, "admin"), await body(req)), { status: 201 }));
