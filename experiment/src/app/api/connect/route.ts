import { apiRoute, ok } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { startConnectOnboarding } from "@/lib/payments";

export const POST = apiRoute(
  async (_req, ctx) => {
    const user = requireUser(ctx.user);
    const result = await startConnectOnboarding(user);
    return ok(result);
  },
  { auth: true, rate: { limit: 10, windowSec: 3600 } },
);