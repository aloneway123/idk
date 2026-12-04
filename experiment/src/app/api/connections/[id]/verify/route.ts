import { apiRoute, ok } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { verifyConnection } from "@/lib/ai";

export const POST = apiRoute(
  async (_req, ctx) => {
    const user = requireUser(ctx.user);
    const result = await verifyConnection(user.id, ctx.params.id);
    return ok(result);
  },
  { auth: true, rate: { limit: 20, windowSec: 600 } },
);