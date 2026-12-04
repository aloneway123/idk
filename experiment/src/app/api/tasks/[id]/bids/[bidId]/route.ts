import { apiRoute, ok } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { withdrawBid } from "@/lib/tasks";

export const DELETE = apiRoute(
  async (_req, ctx) => {
    const user = requireUser(ctx.user);
    await withdrawBid(user, ctx.params.id, ctx.params.bidId);
    return ok({ ok: true });
  },
  { auth: true },
);