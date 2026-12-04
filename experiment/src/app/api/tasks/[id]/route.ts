import { apiRoute, ApiError, ok, readJson } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { cancelTask, taskDetail, updateTask } from "@/lib/tasks";
import { taskUpdateSchema } from "@/lib/validation";
import { getDb } from "@/lib/db";

export const GET = apiRoute(async (_req, ctx) => {
  const detail = await taskDetail(ctx.params.id, ctx.user);
  if (!detail) throw new ApiError(404, "That task no longer exists", "not_found");
  const db = await getDb();
  await db.query(`update tasks set views = views + 1 where id = $1`, [ctx.params.id]);
  return ok(detail);
});

export const PATCH = apiRoute(
  async (req, ctx) => {
    const user = requireUser(ctx.user);
    const input = await readJson(req, taskUpdateSchema);
    const task = await updateTask(user, ctx.params.id, input);
    return ok({ task });
  },
  { auth: true },
);

export const DELETE = apiRoute(
  async (_req, ctx) => {
    const user = requireUser(ctx.user);
    const task = await cancelTask(user, ctx.params.id);
    return ok({ task });
  },
  { auth: true },
);