import { z } from "zod";
import { apiRoute, ok, readJson } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { acceptBid } from "@/lib/tasks";

const schema = z.object({ bidId: z.string().uuid() });

export const POST = apiRoute(
  async (req, ctx) => {
    const user = requireUser(ctx.user);
    const { bidId } = await readJson(req, schema);
    const task = await acceptBid(user, ctx.params.id, bidId);
    return ok({ task });
  },
  { auth: true },
);