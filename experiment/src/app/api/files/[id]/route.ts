import { apiRoute, ApiError } from "@/lib/http";
import { getDb, num } from "@/lib/db";
import { getTaskRow } from "@/lib/tasks";

export const GET = apiRoute(async (_req, ctx) => {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(`select * from files where id = $1`, [ctx.params.id]);
  if (!rows[0]) throw new ApiError(404, "File not found", "not_found");
  const row = rows[0];
  const taskId = row.task_id ? String(row.task_id) : null;
  const task = taskId ? await getTaskRow(taskId) : null;
  const viewer = ctx.user;
  const isParty =
    viewer &&
    task &&
    (viewer.id === task.requesterId || viewer.id === task.assignedProviderId || viewer.role === "admin");
  if (!isParty && viewer?.id !== String(row.owner_id)) {
    throw new ApiError(403, "This attachment is private to the task", "forbidden");
  }
  const bytes = Buffer.from(row.data as Uint8Array);
  return new Response(bytes, {
    headers: {
      "content-type": String(row.mime),
      "content-length": String(num(row.size_bytes)),
      "content-disposition": `inline; filename="${String(row.name).replace(/"/g, "")}"`,
      "cache-control": "private, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
});