import { apiRoute, ok, readJson } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { createTask, listTasks } from "@/lib/tasks";
import { taskCreateSchema, taskQuerySchema } from "@/lib/validation";

export const GET = apiRoute(async (req, ctx) => {
  const url = req.nextUrl.searchParams;
  const query = taskQuerySchema.parse(Object.fromEntries(url.entries()));
  const result = await listTasks({ ...query, viewerId: ctx.user?.id });
  return ok(result);
});

export const POST = apiRoute(
  async (req, ctx) => {
    const user = requireUser(ctx.user);
    const input = await readJson(req, taskCreateSchema);
    const task = await createTask(user, input, ctx.ip);
    return ok({ task }, 201);
  },
  { auth: true, rate: { limit: 30, windowSec: 3600 } },
);