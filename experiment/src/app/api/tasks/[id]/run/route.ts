import { apiRoute, ApiError, ok, readJson } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { getTaskRow } from "@/lib/tasks";
import { runForTask } from "@/lib/ai";
import { runSchema } from "@/lib/validation";

export const POST = apiRoute(
  async (req, ctx) => {
    const user = requireUser(ctx.user);
    const task = await getTaskRow(ctx.params.id);
    if (!task) throw new ApiError(404, "That task no longer exists", "not_found");
    const input = await readJson(req, runSchema);
    const outcome = await runForTask(user, task, input);
    return ok({ run: outcome.run, chargedTokens: outcome.chargedTokens });
  },
  { auth: true, rate: { limit: 40, windowSec: 600 } },
);