import Link from "next/link";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button, Card, Empty, Skeleton } from "@/components/ui";
import { FilterBar } from "@/components/filter-bar";
import { TaskCard } from "@/components/task-card";
import { listTasks } from "@/lib/tasks";
import { taskQuerySchema } from "@/lib/validation";
import { currentUser } from "@/lib/auth";
import { config } from "@/lib/config";

export const dynamic = "force-dynamic";

export const metadata = { title: "Marketplace" };

export default async function MarketplacePage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const raw = await searchParams;
  const parsed = taskQuerySchema.safeParse(raw);
  const query = parsed.success ? parsed.data : taskQuerySchema.parse({});
  const user = await currentUser();
  const { tasks, total, pages } = await listTasks({ ...query, viewerId: user?.id });

  const pageLink = (page: number) => {
    const next = new URLSearchParams(raw);
    next.set("page", String(page));
    return `/marketplace?${next}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-300">Marketplace</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">Find work. Fund work.</h1>
          <p className="mt-2 max-w-xl text-sm text-zinc-400">
            {total} tasks matching your filters. Budgets are escrowed, so every listing you see is already funded.
          </p>
        </div>
        <div className="flex gap-2">
          {user ? (
            <Button variant="ghost" href="/dashboard?tab=requester">
              My posts
            </Button>
          ) : null}
          <Button href="/tasks/new">
            <Plus className="h-4 w-4" /> Post work
          </Button>
        </div>
      </div>

      <Suspense fallback={<Skeleton className="h-20 w-full" />}>
        <FilterBar total={total} />
      </Suspense>

      {tasks.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tasks.map((task) => (
            <TaskCard key={task.id} task={task} />
          ))}
        </div>
      ) : (
        <Empty
          title="No tasks match those filters"
          body="Try widening the budget range or clearing filters. New work is posted constantly."
          action={
            <Button href="/tasks/new" variant="ghost">
              Post the first one
            </Button>
          }
        />
      )}

      {pages > 1 ? (
        <Card className="flex items-center justify-between gap-3 p-3">
          <Button variant="ghost" size="sm" href={query.page > 1 ? pageLink(query.page - 1) : undefined} disabled={query.page <= 1}>
            <ChevronLeft className="h-4 w-4" /> Previous
          </Button>
          <span className="text-xs text-zinc-500">
            Page {query.page} of {pages} - {config.pageSize} per page
          </span>
          <Button variant="ghost" size="sm" href={query.page < pages ? pageLink(query.page + 1) : undefined} disabled={query.page >= pages}>
            Next <ChevronRight className="h-4 w-4" />
          </Button>
        </Card>
      ) : null}

      <p className="text-center text-xs text-zinc-600">
        Looking for providers instead?{" "}
        <Link href="/how-it-works" className="text-brand-300 hover:underline">
          Read how bidding and escrow work
        </Link>
      </p>
    </div>
  );
}