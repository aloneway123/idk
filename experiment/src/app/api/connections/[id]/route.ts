import { apiRoute, ok } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { removeConnection } from "@/lib/ai";
import { getDb } from "@/lib/db";
import { audit } from "@/lib/notify";

export const DELETE = apiRoute(
  async (_req, ctx) => {
    const user = requireUser(ctx.user);
    await removeConnection(user.id, ctx.params.id);
    const db = await getDb();
    await audit(db, { userId: user.id, action: "connection.delete", entity: "ai_connection", entityId: ctx.params.id, ip: ctx.ip });
    return ok({ ok: true });
  },
  { auth: true },
);