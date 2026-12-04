import { apiRoute, ApiError, ok } from "@/lib/http";
import { autoReleaseStale } from "@/lib/tasks";
import { getDb } from "@/lib/db";
import { audit } from "@/lib/notify";

export const POST = apiRoute(async (req, ctx) => {
  const secret = process.env.CRON_SECRET;
  const provided = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const isAdmin = ctx.user?.role === "admin";
  if (!isAdmin && (!secret || provided !== secret)) {
    throw new ApiError(401, "Cron secret required", "unauthenticated");
  }
  const released = await autoReleaseStale();
  const db = await getDb();
  await audit(db, { userId: ctx.user?.id ?? null, action: "cron.auto_release", meta: { released } });
  return ok({ released });
});