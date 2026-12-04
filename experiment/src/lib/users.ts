import { getDb, iso, num, strArray } from "./db";
import type { PublicUser } from "@/types";

export function placeholders(count: number, start = 1): string {
  return Array.from({ length: count }, (_, i) => `$${i + start}`).join(", ");
}

export function rowToPublicUser(row: Record<string, unknown>): PublicUser {
  return {
    id: String(row.id),
    displayName: String(row.display_name),
    handle: String(row.handle),
    bio: String(row.bio ?? ""),
    skills: strArray(row.skills),
    avatarHue: num(row.avatar_hue),
    createdAt: iso(row.created_at),
    rating: Math.round(num(row.rating) * 10) / 10,
    ratingCount: num(row.rating_count),
    completedJobs: num(row.completed_jobs),
  };
}

const PUBLIC_SELECT = `
  select u.id, u.display_name, u.handle, u.bio, u.skills, u.avatar_hue, u.created_at,
    coalesce((select avg(stars) from ratings r where r.ratee_id = u.id), 0) as rating,
    (select count(*) from ratings r where r.ratee_id = u.id) as rating_count,
    (select count(*) from tasks t where t.assigned_provider_id = u.id and t.status = 'completed') as completed_jobs
  from users u`;

export async function publicUser(id: string): Promise<PublicUser | null> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(`${PUBLIC_SELECT} where u.id = $1`, [id]);
  return rows[0] ? rowToPublicUser(rows[0]) : null;
}

export async function publicUsers(ids: string[]): Promise<Map<string, PublicUser>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const map = new Map<string, PublicUser>();
  if (!unique.length) return map;
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(
    `${PUBLIC_SELECT} where u.id in (${placeholders(unique.length)})`,
    unique,
  );
  for (const row of rows) {
    const user = rowToPublicUser(row);
    map.set(user.id, user);
  }
  return map;
}

export async function topProviders(limit = 6): Promise<PublicUser[]> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(
    `${PUBLIC_SELECT}
     where exists (select 1 from tasks t where t.assigned_provider_id = u.id and t.status = 'completed')
     order by rating desc, completed_jobs desc limit $1`,
    [limit],
  );
  return rows.map(rowToPublicUser);
}