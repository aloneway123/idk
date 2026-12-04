import { apiRoute, ok, readJson } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { addMessage, messagesForTask } from "@/lib/tasks";
import { messageSchema } from "@/lib/validation";

export const GET = apiRoute(async (_req, ctx) => {
  const messages = await messagesForTask(ctx.params.id);
  return ok({ messages });
});

export const POST = apiRoute(
  async (req, ctx) => {
    const user = requireUser(ctx.user);
    const input = await readJson(req, messageSchema);
    const message = await addMessage(user, ctx.params.id, input.body);
    return ok({ message }, 201);
  },
  { auth: true, rate: { limit: 120, windowSec: 600 } },
);