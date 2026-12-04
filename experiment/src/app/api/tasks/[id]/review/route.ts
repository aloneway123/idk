import { apiRoute, ok, readJson } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { approveDelivery, openDispute, requestChanges } from "@/lib/tasks";
import { reviewSchema } from "@/lib/validation";

export const POST = apiRoute(
  async (req, ctx) => {
    const user = requireUser(ctx.user);
    const input = await readJson(req, reviewSchema);
    if (input.action === "approve") {
      const task = await approveDelivery(user, ctx.params.id, { stars: input.stars, comment: input.comment, note: input.note });
      return ok({ task });
    }
    if (input.action === "request_changes") {
      const task = await requestChanges(user, ctx.params.id, input.note || "Please revise the delivery.");
      return ok({ task });
    }
    const task = await openDispute(user, ctx.params.id, input.note || "Delivery does not match the brief.");
    return ok({ task });
  },
  { auth: true, rate: { limit: 60, windowSec: 3600 } },
);