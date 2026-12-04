import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Bell, Coins, HandCoins, Plus, Plug, Rocket, Wallet } from "lucide-react";
import { Avatar, Button, Card, Empty, Stat, TokenAmount } from "@/components/ui";
import { TaskRow } from "@/components/task-card";
import { currentUser } from "@/lib/auth";
import { userLedger, walletSummary } from "@/lib/ledger";
import { listTasks } from "@/lib/tasks";
import { listNotifications } from "@/lib/notify";
import { listConnections } from "@/lib/ai";
import { config, usd } from "@/lib/config";
import { fmtTokens, ledgerLabel, timeAgo } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard" };

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "requester", label: "My posts" },
  { id: "provider", label: "My jobs" },
  { id: "activity", label: "Activity" },
];

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await currentUser();
  if (!user) redirect("/login?next=/dashboard");
  const params = await searchParams;
  const tab = TABS.some((item) => item.id === params.tab) ? params.tab : "overview";

  const [wallet, posts, jobs, notifications, connections, ledger] = await Promise.all([
    walletSummary(user.id),
    listTasks({ sort: "newest", page: 1, mine: "requester", viewerId: user.id }),
    listTasks({ sort: "newest", page: 1, mine: "provider", viewerId: user.id }),
    listNotifications(user.id, 8),
    listConnections(user.id),
    userLedger(user.id, 25),
  ]);

  const activePosts = posts.tasks.filter((task) => ["open", "assigned", "delivered", "revision", "disputed"].includes(task.status));
  const activeJobs = jobs.tasks.filter((task) => ["assigned", "delivered", "revision", "disputed"].includes(task.status));
  const needsReview = posts.tasks.filter((task) => task.status === "delivered");
  const needsDelivery = jobs.tasks.filter((task) => ["assigned", "revision"].includes(task.status));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-4">
          <Avatar name={user.displayName} hue={user.avatarHue} size={52} />
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-300">Dashboard</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">{user.displayName}</h1>
            <p className="text-xs text-zinc-500">@{user.handle} - member since {new Date(user.createdAt).getFullYear()}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" href="/connections">
            <Plug className="h-4 w-4" /> AI accounts ({connections.length})
          </Button>
          <Button variant="ghost" href="/wallet">
            <Wallet className="h-4 w-4" /> Wallet
          </Button>
          <Button href="/tasks/new">
            <Plus className="h-4 w-4" /> Post work
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Available tokens" value={fmtTokens(wallet.available)} sub={usd(wallet.available)} accent="gold" />
        <Stat label="Held in escrow" value={fmtTokens(wallet.held)} sub={`${activePosts.length} active posts`} accent="brand" />
        <Stat label="Lifetime earned" value={fmtTokens(wallet.lifetimeEarned)} sub={`${jobs.total} jobs taken`} accent="mint" />
        <Stat label="Lifetime spent" value={fmtTokens(wallet.lifetimeSpent)} sub={`${posts.total} tasks posted`} accent="cyan" />
      </div>

      {needsReview.length || needsDelivery.length ? (
        <Card className="border-gold-glow/25 bg-gold-glow/[0.06] p-4">
          <p className="flex items-center gap-2 text-sm font-bold text-gold-glow">
            <Bell className="h-4 w-4" /> Action needed
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {needsReview.map((task) => (
              <Link key={task.id} href={`/tasks/${task.id}`} className="rounded-lg border border-white/8 bg-ink-950/40 px-3 py-2 text-xs text-zinc-200 hover:border-gold-glow/40">
                Review delivery: <span className="font-semibold">{task.title}</span>
              </Link>
            ))}
            {needsDelivery.map((task) => (
              <Link key={task.id} href={`/tasks/${task.id}`} className="rounded-lg border border-white/8 bg-ink-950/40 px-3 py-2 text-xs text-zinc-200 hover:border-gold-glow/40">
                Deliver work: <span className="font-semibold">{task.title}</span>
              </Link>
            ))}
          </div>
        </Card>
      ) : null}

      <div className="flex flex-wrap gap-1.5 rounded-xl border border-white/8 bg-white/[0.03] p-1">
        {TABS.map((item) => (
          <Link
            key={item.id}
            href={`/dashboard?tab=${item.id}`}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              tab === item.id ? "bg-brand-500 text-white" : "text-zinc-400 hover:bg-white/6 hover:text-zinc-200"
            }`}
          >
            {item.label}
          </Link>
        ))}
      </div>

      {tab === "overview" ? (
        <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
          <div className="space-y-5">
            <Card className="p-5">
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold text-white">Active work</p>
                <Link href="/dashboard?tab=provider" className="text-xs font-semibold text-brand-300 hover:underline">
                  All jobs
                </Link>
              </div>
              <div className="mt-3 space-y-2">
                {[...activeJobs, ...activePosts].slice(0, 8).map((task) => (
                  <TaskRow key={task.id} task={task} />
                ))}
                {activeJobs.length + activePosts.length === 0 ? (
                  <Empty
                    title="Nothing in flight"
                    body="Post a brief or pick up a funded job from the marketplace."
                    action={
                      <div className="flex gap-2">
                        <Button size="sm" href="/tasks/new">Post work</Button>
                        <Button size="sm" variant="ghost" href="/marketplace">Find jobs</Button>
                      </div>
                    }
                  />
                ) : null}
              </div>
            </Card>

            <Card className="p-5">
              <p className="text-sm font-bold text-white">Recent ledger activity</p>
              <div className="mt-3 space-y-1.5">
                {ledger.slice(0, 8).map((entry) => (
                  <div key={entry.id} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-xs hover:bg-white/[0.03]">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-zinc-200">{ledgerLabel(entry.kind ?? "")}</p>
                      <p className="truncate text-zinc-600">{entry.memo || entry.account}</p>
                    </div>
                    <span className={`shrink-0 font-bold tabular-nums ${entry.amount > 0 ? "text-mint-glow" : "text-rose-glow"}`}>
                      {entry.amount > 0 ? "+" : ""}{fmtTokens(entry.amount)}
                    </span>
                  </div>
                ))}
                {ledger.length === 0 ? <p className="text-xs text-zinc-500">No token movement yet.</p> : null}
              </div>
            </Card>
          </div>

          <div className="space-y-5">
            <Card className="p-5">
              <p className="flex items-center gap-2 text-sm font-bold text-white">
                <Bell className="h-4 w-4 text-brand-300" /> Notifications
              </p>
              <div className="mt-3 space-y-2">
                {notifications.length === 0 ? (
                  <p className="text-xs text-zinc-500">You are all caught up.</p>
                ) : (
                  notifications.map((item) => (
                    <Link key={item.id} href={item.link || "/dashboard"} className={`block rounded-lg border border-white/6 px-3 py-2 hover:border-brand-400/35 ${item.readAt ? "opacity-60" : ""}`}>
                      <p className="text-xs font-semibold text-zinc-100">{item.title}</p>
                      {item.body ? <p className="mt-0.5 line-clamp-2 text-[0.7rem] text-zinc-500">{item.body}</p> : null}
                      <p className="mt-1 text-[0.65rem] text-zinc-600">{timeAgo(item.createdAt)}</p>
                    </Link>
                  ))
                )}
              </div>
            </Card>

            <Card className="p-5">
              <p className="text-sm font-bold text-white">Next steps</p>
              <div className="mt-3 space-y-2 text-xs">
                {connections.length === 0 ? (
                  <Link href="/connections" className="flex items-center gap-2 rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2.5 text-zinc-200 hover:border-brand-400/40">
                    <Plug className="h-4 w-4 text-brand-300" /> Connect an AI account to start earning
                    <ArrowRight className="ml-auto h-3.5 w-3.5" />
                  </Link>
                ) : null}
                {wallet.available < config.minTaskTokens ? (
                  <Link href="/wallet" className="flex items-center gap-2 rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2.5 text-zinc-200 hover:border-gold-glow/40">
                    <Coins className="h-4 w-4 text-gold-glow" /> Top up tokens to post work
                    <ArrowRight className="ml-auto h-3.5 w-3.5" />
                  </Link>
                ) : null}
                <Link href="/marketplace?sort=budget" className="flex items-center gap-2 rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2.5 text-zinc-200 hover:border-mint-glow/40">
                  <HandCoins className="h-4 w-4 text-mint-glow" /> Browse the highest budget jobs
                  <ArrowRight className="ml-auto h-3.5 w-3.5" />
                </Link>
                <Link href="/how-it-works" className="flex items-center gap-2 rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2.5 text-zinc-200 hover:border-cyan-glow/40">
                  <Rocket className="h-4 w-4 text-cyan-glow" /> Learn how escrow and payouts work
                  <ArrowRight className="ml-auto h-3.5 w-3.5" />
                </Link>
              </div>
            </Card>
          </div>
        </div>
      ) : null}

      {tab === "requester" ? (
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold text-white">Tasks you posted ({posts.total})</p>
            <Button size="sm" href="/tasks/new">New task</Button>
          </div>
          <div className="mt-4 space-y-2">
            {posts.tasks.length ? posts.tasks.map((task) => <TaskRow key={task.id} task={task} />) : (
              <Empty title="No posts yet" body="Describe the creative outcome you need and fund it with tokens." action={<Button size="sm" href="/tasks/new">Post work</Button>} />
            )}
          </div>
        </Card>
      ) : null}

      {tab === "provider" ? (
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold text-white">Jobs you deliver ({jobs.total})</p>
            <Button size="sm" variant="ghost" href="/marketplace">Find work</Button>
          </div>
          <div className="mt-4 space-y-2">
            {jobs.tasks.length ? jobs.tasks.map((task) => <TaskRow key={task.id} task={task} />) : (
              <Empty title="No jobs yet" body="Bid on funded work in the marketplace. Your connected AI account does the heavy lifting." action={<Button size="sm" href="/marketplace">Browse jobs</Button>} />
            )}
          </div>
        </Card>
      ) : null}

      {tab === "activity" ? (
        <Card className="p-5">
          <p className="text-sm font-bold text-white">Token ledger</p>
          <p className="mt-1 text-xs text-zinc-500">Every movement is a balanced double-entry posting.</p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-zinc-500">
                <tr className="border-b border-white/8">
                  <th className="py-2 pr-3 font-semibold">Type</th>
                  <th className="py-2 pr-3 font-semibold">Account</th>
                  <th className="py-2 pr-3 font-semibold">Memo</th>
                  <th className="py-2 pr-3 text-right font-semibold">Amount</th>
                  <th className="py-2 text-right font-semibold">When</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((entry) => (
                  <tr key={entry.id} className="border-b border-white/4">
                    <td className="py-2 pr-3 font-semibold text-zinc-200">{ledgerLabel(entry.kind ?? "")}</td>
                    <td className="py-2 pr-3 font-mono text-[0.7rem] text-zinc-500">{entry.account.startsWith("wallet:") ? "wallet" : "escrow"}</td>
                    <td className="max-w-64 truncate py-2 pr-3 text-zinc-400">{entry.memo}</td>
                    <td className={`py-2 pr-3 text-right font-bold tabular-nums ${entry.amount > 0 ? "text-mint-glow" : "text-rose-glow"}`}>
                      {entry.amount > 0 ? "+" : ""}{fmtTokens(entry.amount)}
                    </td>
                    <td className="py-2 text-right text-zinc-600">{timeAgo(entry.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {ledger.length === 0 ? <p className="py-6 text-center text-xs text-zinc-500">No activity yet.</p> : null}
          </div>
          <div className="mt-4 flex items-center justify-between rounded-xl border border-white/8 bg-white/[0.02] px-4 py-3">
            <span className="text-xs text-zinc-400">Available balance</span>
            <TokenAmount tokens={wallet.available} />
          </div>
        </Card>
      ) : null}
    </div>
  );
}