import { apiRoute, ok, readJson } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { requestPayout } from "@/lib/payments";
import { payoutSchema } from "@/lib/validation";

export const POST = apiRoute(
  async (req, ctx) => {
    const user = requireUser(ctx.user);
    const input = await readJson(req, payoutSchema);
    const payout = await requestPayout(user, input);
    return ok({ payout }, 201);
  },
  { auth: true, rate: { limit: 10, windowSec: 3600 } },
);