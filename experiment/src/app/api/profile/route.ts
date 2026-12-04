import { apiRoute, ok, readJson } from "@/lib/http";
import { changePassword, requireUser } from "@/lib/auth";
import { profileSchema, passwordChangeSchema } from "@/lib/validation";
import { getDb } from "@/lib/db";
import { audit } from "@/lib/notify";
import { publicUser } from "@/lib/users";

export const PATCH = apiRoute(
  async (req, ctx) => {
    const user = requireUser(ctx.user);
    const input = await readJson(req, profileSchema);
    const db = await getDb();
    const sets: string[] = [];
    const params: unknown[] = [];
    if (input.displayName !== undefined) {
      params.push(input.displayName.trim());
      sets.push(`display_name = $${params.length}`);
    }
    if (input.bio !== undefined) {
      params.push(input.bio.trim());
      sets.push(`bio = $${params.length}`);
    }
    if (input.skills !== undefined) {
      params.push(input.skills);
      sets.push(`skills = $${params.length}`);
    }
    if (sets.length) {
      params.push(user.id);
      await db.query(`update users set ${sets.join(", ")} where id = $${params.length}`, params);
    }
    return ok({ profile: await publicUser(user.id) });
  },
  { auth: true },
);

export const POST = apiRoute(
  async (req, ctx) => {
    const user = requireUser(ctx.user);
    const input = await readJson(req, passwordChangeSchema);
    const db = await getDb();
    await changePassword(db, user.id, input.currentPassword, input.newPassword);
    await audit(db, { userId: user.id, action: "auth.password_change", entity: "user", entityId: user.id, ip: ctx.ip });
    return ok({ ok: true, message: "Password updated. Sign in again on your other devices." });
  },
  { auth: true, rate: { limit: 6, windowSec: 3600 } },
);