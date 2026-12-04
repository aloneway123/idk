import { apiRoute, ApiError, ok } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { filesForTask, getTaskRow } from "@/lib/tasks";
import { getDb } from "@/lib/db";
import { newId } from "@/lib/crypto";
import { config } from "@/lib/config";

const ALLOWED = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
  "application/pdf",
]);

export const POST = apiRoute(
  async (req, ctx) => {
    const user = requireUser(ctx.user);
    const task = await getTaskRow(ctx.params.id);
    if (!task) throw new ApiError(404, "That task no longer exists", "not_found");
    if (task.requesterId !== user.id && task.assignedProviderId !== user.id) {
      throw new ApiError(403, "Only the task parties can attach files", "forbidden");
    }
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new ApiError(400, "Attach a file field named 'file'", "bad_upload");
    if (file.size > config.maxUploadBytes) throw new ApiError(413, "Files must be 2 MB or smaller", "too_large");
    const mime = file.type || "application/octet-stream";
    if (!ALLOWED.has(mime)) throw new ApiError(415, "That file type is not allowed", "bad_type");
    const data = new Uint8Array(await file.arrayBuffer());
    const id = newId();
    const db = await getDb();
    await db.query(
      `insert into files (id, owner_id, task_id, name, mime, size_bytes, data) values ($1,$2,$3,$4,$5,$6,$7)`,
      [id, user.id, task.id, file.name.slice(0, 160), mime, data.byteLength, data],
    );
    const files = await filesForTask(task.id);
    return ok({ files }, 201);
  },
  { auth: true, rate: { limit: 30, windowSec: 3600 } },
);