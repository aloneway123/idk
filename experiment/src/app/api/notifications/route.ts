import { z } from "zod";
import { apiRoute, ok, readJson } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { listNotifications, markNotificationsRead, unreadCount } from "@/lib/notify";

const schema = z.object({ ids: z.array(z.string().uuid()).max(100).optional(), all: z.boolean().optional() });

export const GET = apiRoute(async (_req, ctx) => {
  const user = requireUser(ctx.user);
  const [notifications, unread] = await Promise.all([listNotifications(user.id), unreadCount(user.id)]);
  return ok({ notifications, unread });
}, { auth: true });

export const POST = apiRoute(
  async (req, ctx) => {
    const user = requireUser(ctx.user);
    const input = await readJson(req, schema);
    await markNotificationsRead(user.id, input.all ? undefined : input.ids);
    return ok({ ok: true, unread: await unreadCount(user.id) });
  },
  { auth: true },
);