import { authed } from "@/lib/auth";
import { route } from "@/lib/http";
import { notificationsFor } from "@/lib/ops";

export const GET = route(async (req) => notificationsFor(await authed(req)));
