import { apiRoute, ApiError, ok } from "@/lib/http";
import { getDb, iso, num, strArray } from "@/lib/db";
import { rowToPublicUser } from "@/lib/users";

export const GET = apiRoute(async (_req, ctx) => {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(
    `select u.*,
      coalesce((select avg(stars) from ratings r where r.ratee_id = u.id),0) as rating,
      (select count(*) from ratings r where r.ratee_id = u.id) as rating_count,
      (select count(*) from tasks t where t.assigned_provider_id = u.id and t.status = 'completed') as completed_jobs
     from users u where u.handle = $1`,
    [ctx.params.handle.toLowerCase()],
  );
  if (!rows[0]) throw new ApiError(404, "No such profile", "not_found");
  const profile = rowToPublicUser(rows[0]);
  const work = await db.query<Record<string, unknown>>(
    `select id, title, category, budget_tokens, status, completed_at from tasks
     where assigned_provider_id = $1 and status in ('completed','delivered','assigned','revision')
     order by completed_at desc nulls last limit 12`,
    [profile.id],
  );
  const reviews = await db.query<Record<string, unknown>>(
    `select r.stars, r.comment, r.created_at, u.display_name, u.handle
     from ratings r join users u on u.id = r.rater_id where r.ratee_id = $1 order by r.created_at desc limit 10`,
    [profile.id],
  );
  return ok({
    profile,
    work: work.map((w) => ({
      id: String(w.id),
      title: String(w.title),
      category: String(w.category),
      budgetTokens: num(w.budget_tokens),
      status: String(w.status),
      completedAt: w.completed_at ? iso(w.completed_at) : null,
    })),
    reviews: reviews.map((r) => ({
      stars: num(r.stars),
      comment: String(r.comment ?? ""),
      createdAt: iso(r.created_at),
      displayName: String(r.display_name),
      handle: String(r.handle),
    })),
    skills: strArray(rows[0].skills),
  });
});