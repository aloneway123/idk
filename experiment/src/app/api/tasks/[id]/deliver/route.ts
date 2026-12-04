import { apiRoute, ok, readJson } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { submitDelivery } from "@/lib/tasks";
import { deliverSchema } from "@/lib/validation";

export const POST = apiRoute(
  async (req, ctx) => {
    const user = requireUser(ctx.user);
    const input = await readJson(req, deliverSchema);
    const delivery = await submitDelivery(user, ctx.params.id, input);
    return ok({ delivery }, 201);
  },
  { auth: true, rate: { limit: 40, windowSec: 3600 } },
);