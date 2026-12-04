import { apiRoute, ok } from "@/lib/http";
import { walletSummary } from "@/lib/ledger";
import { unreadCount } from "@/lib/notify";

export const GET = apiRoute(async (_req, ctx) => {
  if (!ctx.user) return ok({ user: null, wallet: null, unread: 0 });
  const wallet = await walletSummary(ctx.user.id);
  const unread = await unreadCount(ctx.user.id);
  return ok({ user: ctx.user, wallet, unread });
});