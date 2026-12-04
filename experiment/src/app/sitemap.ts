import type { MetadataRoute } from "next";
import { flags } from "@/lib/config";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = flags.appUrl;
  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${base}/`, changeFrequency: "daily", priority: 1 },
    { url: `${base}/marketplace`, changeFrequency: "hourly", priority: 0.9 },
    { url: `${base}/how-it-works`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/pricing`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/security`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/signup`, changeFrequency: "monthly", priority: 0.5 },
  ];
  try {
    const db = await getDb();
    const tasks = await db.query<{ id: string; updated_at: Date }>(
      `select id, updated_at from tasks where status in ('open','assigned','delivered','completed') order by updated_at desc limit 500`,
    );
    const profiles = await db.query<{ handle: string }>(`select handle from users order by created_at desc limit 200`);
    return [
      ...staticRoutes,
      ...tasks.map((task) => ({
        url: `${base}/tasks/${task.id}`,
        lastModified: new Date(task.updated_at),
        changeFrequency: "daily" as const,
        priority: 0.6,
      })),
      ...profiles.map((profile) => ({
        url: `${base}/u/${profile.handle}`,
        changeFrequency: "weekly" as const,
        priority: 0.4,
      })),
    ];
  } catch {
    return staticRoutes;
  }
}