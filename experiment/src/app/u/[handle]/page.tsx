import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Briefcase, CalendarDays, Plus, Star } from "lucide-react";
import { getDb, iso, num, strArray } from "@/lib/db";
import { rowToPublicUser } from "@/lib/users";
import { categoryName } from "@/lib/config";
import { fmtDate, timeAgo } from "@/lib/format";
import { Avatar, Badge, Button, Card, Empty, StatusBadge, TokenAmount } from "@/components/ui";
import type { PublicUser, TaskStatus } from "@/types";

export const dynamic = "force-dynamic";

interface WorkItem {
  id: string;
  title: string;
  category: string;
  budgetTokens: number;
  status: TaskStatus;
  completedAt: string | null;
}

interface ReviewItem {
  stars: number;
  comment: string;
  createdAt: string;
  displayName: string;
  handle: string;
}

interface ProfileData {
  profile: PublicUser;
  work: WorkItem[];
  reviews: ReviewItem[];
  skills: string[];
}

async function loadProfile(handle: string): Promise<ProfileData | null> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(
    `select u.*,
      coalesce((select avg(stars) from ratings r where r.ratee_id = u.id),0) as rating,
      (select count(*) from ratings r where r.ratee_id = u.id) as rating_count,
      (select count(*) from tasks t where t.assigned_provider_id = u.id and t.status = 'completed') as completed_jobs
     from users u where u.handle = $1`,
    [handle.toLowerCase()],
  );
  if (!rows[0]) return null;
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
  return {
    profile,
    work: work.map((w) => ({
      id: String(w.id),
      title: String(w.title),
      category: String(w.category),
      budgetTokens: num(w.budget_tokens),
      status: String(w.status) as TaskStatus,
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
  };
}

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  const { handle } = await params;
  const data = await loadProfile(handle);
  if (!data) return { title: "Profile not found" };
  return {
    title: `${data.profile.displayName} (@${data.profile.handle})`,
    description: data.profile.bio || `Provider profile for @${data.profile.handle} on TokenForge.`,
  };
}

function Stars({ value, className = "h-3.5 w-3.5" }: { value: number; className?: string }) {
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={`${className} ${i <= Math.round(value) ? "fill-gold-glow text-gold-glow" : "text-zinc-600"}`} aria-hidden />
      ))}
    </span>
  );
}

export default async function PublicProfilePage({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const data = await loadProfile(handle);
  if (!data) notFound();
  const { profile, work, reviews, skills } = data;

  return (
    <div className="space-y-8">
      <Card className="tf-rise p-6 sm:p-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
          <Avatar name={profile.displayName} hue={profile.avatarHue} size={88} />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">{profile.displayName}</h1>
            <p className="mt-0.5 text-sm font-semibold text-brand-300">@{profile.handle}</p>
            {profile.bio ? <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-400">{profile.bio}</p> : null}
            {skills.length ? (
              <div className="mt-4 flex flex-wrap gap-1.5">
                {skills.map((skill) => (
                  <Badge key={skill}>{skill}</Badge>
                ))}
              </div>
            ) : null}
            <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-zinc-400">
              <span className="inline-flex items-center gap-2">
                <Stars value={profile.rating} />
                <span className="font-bold tabular-nums text-gold-glow">{profile.rating.toFixed(1)}</span>
                <span className="text-xs text-zinc-500">({profile.ratingCount} {profile.ratingCount === 1 ? "review" : "reviews"})</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Briefcase className="h-4 w-4 text-cyan-glow" aria-hidden />
                <span className="font-semibold tabular-nums text-zinc-200">{profile.completedJobs}</span> completed {profile.completedJobs === 1 ? "job" : "jobs"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="h-4 w-4 text-zinc-500" aria-hidden />
                Member since {fmtDate(profile.createdAt)}
              </span>
            </div>
          </div>
          <div className="shrink-0">
            <Button href="/tasks/new">
              <Plus className="h-4 w-4" />
              Post work
            </Button>
          </div>
        </div>
      </Card>

      <div className="grid gap-8 lg:grid-cols-[1.5fr_1fr]">
        <section aria-labelledby="recent-work">
          <div className="mb-4 flex items-center justify-between">
            <h2 id="recent-work" className="text-lg font-bold text-white">
              Recent work
            </h2>
            <Link href="/marketplace" className="text-xs font-semibold text-brand-300 hover:underline">
              Browse the marketplace
            </Link>
          </div>
          {work.length === 0 ? (
            <Empty
              title="No public work yet"
              body="Jobs this provider is assigned to or has completed will show up here."
              action={
                <Button variant="ghost" size="sm" href="/tasks/new">
                  Post the first brief
                </Button>
              }
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {work.map((item) => (
                <Card key={item.id} hover className="flex flex-col gap-2.5 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <Link href={`/tasks/${item.id}`} className="line-clamp-2 text-sm font-semibold text-zinc-100 transition hover:text-brand-300">
                      {item.title}
                    </Link>
                    <StatusBadge status={item.status} />
                  </div>
                  <p className="text-xs text-zinc-500">{categoryName(item.category)}</p>
                  <div className="mt-auto flex items-center justify-between gap-2">
                    <TokenAmount tokens={item.budgetTokens} size="sm" showUsd={false} />
                    <span className="text-[0.65rem] text-zinc-600">
                      {item.completedAt ? `Completed ${timeAgo(item.completedAt)}` : "In flight"}
                    </span>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="reviews">
          <h2 id="reviews" className="mb-4 text-lg font-bold text-white">
            Reviews
          </h2>
          {reviews.length === 0 ? (
            <Empty title="No reviews yet" body="Requesters can leave a star rating and comment when they approve a delivery." />
          ) : (
            <div className="space-y-3">
              {reviews.map((review, index) => (
                <Card key={`${review.handle}-${review.createdAt}-${index}`} className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <Stars value={review.stars} />
                    <span className="text-[0.65rem] text-zinc-600">{timeAgo(review.createdAt)}</span>
                  </div>
                  {review.comment ? <p className="mt-2 text-sm leading-relaxed text-zinc-300">{review.comment}</p> : null}
                  <p className="mt-2.5 text-xs text-zinc-500">
                    <span className="font-semibold text-zinc-300">{review.displayName}</span>
                    {review.handle ? (
                      <Link href={`/u/${review.handle}`} className="ml-1.5 text-brand-300/80 hover:underline">
                        @{review.handle}
                      </Link>
                    ) : null}
                  </p>
                </Card>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}