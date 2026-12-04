import { apiRoute, ok, readJson } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { bidsForTask, placeBid } from "@/lib/tasks";
import { bidSchema } from "@/lib/validation";

export const GET = apiRoute(async (_req, ctx) => {
  const bids = await bidsForTask(ctx.params.id);
  const visible = ctx.user?.role === "admin" ? bids : bids.filter((b) => b.providerId === ctx.user?.id);
  return ok({ bids: visible });
});

export const POST = apiRoute(
  async (req, ctx) => {
    const user = requireUser(ctx.user);
    const input = await readJson(req, bidSchema);
    const bid = await placeBid(user, ctx.params.id, input);
    return ok({ bid }, 201);
  },
  { auth: true, rate: { limit: 60, windowSec: 3600 } },
);