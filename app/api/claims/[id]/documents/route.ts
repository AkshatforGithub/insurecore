import { authed } from "@/lib/auth";
import { ApiError, route } from "@/lib/http";
import { uploadDocument } from "@/lib/claims";

export const POST = route<RouteContext<"/api/claims/[id]/documents">>(async (req, ctx) => {
  const user = await authed(req, "policyholder", "claims_officer");
  const form = await req.formData().catch(() => { throw new ApiError(400, "invalid_input", "Send multipart/form-data with a file"); });
  return Response.json(await uploadDocument(user, (await ctx.params).id, form), { status: 201 });
});
