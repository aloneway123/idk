import { apiRoute, ok, readJson } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { startCheckout } from "@/lib/payments";
import { checkoutSchema } from "@/lib/validation";

export const POST = apiRoute(
  async (req, ctx) => {
    const user = requireUser(ctx.user);
    const { packId } = await readJson(req, checkoutSchema);
    const result = await startCheckout(user, packId);
    return ok(result);
  },
  { auth: true, rate: { limit: 20, windowSec: 3600 } },
);