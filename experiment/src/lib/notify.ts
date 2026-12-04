import { getDb, iso, json, type Queryable } from "./db";
import { newId } from "./crypto";
import type { Notification } from "@/types";

export async function notify(
  q: Queryable,
  userId: string,
  kind: string,
  title: string,
  body = "",
  link = "",
): Promise<void> {
  await q.query(
    `insert into notifications (id, user_id, kind, title, body, link) values ($1,$2,$3,$4,$5,$6)`,
    [newId(), userId, kind, title.slice(0, 160), body.slice(0, 500), link.slice(0, 200)],
  );
}

export async function audit(
  q: Queryable,
  entry: {
    userId?: string | null;
    action: string;
    entity?: string;
    entityId?: string;
    ip?: string;
    meta?: Record<string, unknown>;
  },
): Promise<void> {
  await q.query(
    `insert into audit_log (user_id, action, entity, entity_id, ip, meta) values ($1,$2,$3,$4,$5,$6)`,
    [
      entry.userId ?? null,
      entry.action,
      entry.entity ?? "",
      entry.entityId ?? "",
      entry.ip ?? "",
      JSON.stringify(entry.meta ?? {}),
    ],
  );
}

export async function listNotifications(userId: string, limit = 30): Promise<Notification[]> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(
    `select * from notifications where user_id = $1 order by created_at desc limit $2`,
    [userId, limit],
  );
  return rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    kind: String(r.kind),
    title: String(r.title),
    body: String(r.body ?? ""),
    link: String(r.link ?? ""),
    readAt: r.read_at ? iso(r.read_at) : null,
    createdAt: iso(r.created_at),
  }));
}

export async function unreadCount(userId: string): Promise<number> {
  const db = await getDb();
  const rows = await db.query<{ count: unknown }>(
    `select count(*) as count from notifications where user_id = $1 and read_at is null`,
    [userId],
  );
  return Number(rows[0]?.count ?? 0);
}

export async function markNotificationsRead(userId: string, ids?: string[]): Promise<void> {
  const db = await getDb();
  if (ids?.length) {
    await db.query(
      `update notifications set read_at = now() where user_id = $1 and id = any($2::uuid[])`,
      [userId, ids],
    );
  } else {
    await db.query(`update notifications set read_at = now() where user_id = $1 and read_at is null`, [userId]);
  }
}

export function metaOf(row: Record<string, unknown>): Record<string, unknown> {
  return json<Record<string, unknown>>(row.meta, {});
}