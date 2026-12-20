import { getUser, personView } from "@/lib/auth";
import { route } from "@/lib/http";

export const GET = route(async (req) => {
  const u = await getUser(req);
  return personView(u, u);
});
