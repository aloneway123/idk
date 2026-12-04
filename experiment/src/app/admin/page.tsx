"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Ban,
  Banknote,
  CheckCircle2,
  Coins,
  Gavel,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  Split,
  Undo2,
  Users,
  X,
} from "lucide-react";
import { useSession } from "@/components/session";
import {
  Alert,
  Badge,
  Button,
  Card,
  Empty,
  Field,
  Input,
  Modal,
  Skeleton,
  Stat,
  Tabs,
  Textarea,
  TokenAmount,
} from "@/components/ui";
import { api, errorMessage } from "@/lib/client";
import { config } from "@/lib/config";
import { fmtDate, fmtTokens, fmtUsd, fmtUsdCents, timeAgo } from "@/lib/format";

interface AdminStats {
  openTasks: number;
  completedTasks: number;
  tokensEscrowed: number;
  tokensPaidOut: number;
  providers: number;
  requesters: number;
  fees: number;
}

interface Integrity {
  balanced: boolean;
  total: number;
  accounts: number;
}

interface DisputeRow {
  id: string;
  taskId: string;
  title: string;
  reason: string;
  escrowTokens: number;
  requester: string;
  provider: string | null;
  createdAt: string;
}

interface PayoutRow {
  id: string;
  displayName: string;
  handle: string;
  tokens: number;
  amountCents: number;
  method: string;
  destination: string;
  status: string;
  createdAt: string;
}

interface UserRow {
  id: string;
  email: string;
  displayName: string;
  handle: string;
  role: string;
  status: string;
  createdAt: string;
}

interface LogRow {
  id: number;
  action: string;
  entity: string;
  entityId: string;
  ip: string;
  handle: string | null;
  createdAt: string;
}

interface RunRow {
  mode: string;
  status: string;
  count: number;
  cost: number;
}

interface AdminData {
  stats: AdminStats;
  integrity: Integrity;
  disputes: DisputeRow[];
  payouts: PayoutRow[];
  users: UserRow[];
  logs: LogRow[];
  runs: RunRow[];
}

type Resolution = "resolved_provider" | "resolved_requester" | "split";
type PayoutStatus = "processing" | "paid" | "rejected";

type PendingAction =
  | { kind: "resolve"; dispute: DisputeRow; resolution: Resolution }
  | { kind: "payout"; payout: PayoutRow; payoutStatus: PayoutStatus }
  | { kind: "status"; target: UserRow; suspend: boolean }
  | { kind: "grant"; target: UserRow };

const RESOLUTION_LABEL: Record<Resolution, string> = {
  resolved_provider: "Award the provider",
  resolved_requester: "Refund the requester",
  split: "Split 50/50",
};

const RESOLUTION_DETAIL: Record<Resolution, string> = {
  resolved_provider: `The full escrow goes to the provider, minus the ${config.platformFeeBps / 100}% platform fee.`,
  resolved_requester: "The full escrow returns to the requester. No platform fee is charged.",
  split: `Half goes to each side. The ${config.platformFeeBps / 100}% platform fee applies only to the provider half.`,
};

const PAYOUT_STYLES: Record<string, string> = {
  requested: "border-gold-glow/30 bg-gold-glow/12 text-gold-glow",
  processing: "border-brand-400/35 bg-brand-500/15 text-brand-300",
  paid: "border-mint-glow/30 bg-mint-glow/12 text-mint-glow",
  rejected: "border-rose-glow/30 bg-rose-glow/12 text-rose-glow",
};

const USER_STYLES: Record<string, string> = {
  active: "border-mint-glow/30 bg-mint-glow/12 text-mint-glow",
  suspended: "border-rose-glow/30 bg-rose-glow/12 text-rose-glow",
};

function modalTitle(pending: PendingAction): string {
  if (pending.kind === "resolve") return RESOLUTION_LABEL[pending.resolution];
  if (pending.kind === "payout") return `Mark payout ${pending.payoutStatus}`;
  if (pending.kind === "status") return pending.suspend ? "Suspend account" : "Reinstate account";
  return "Grant tokens";
}

export default function AdminPage() {
  const { user, loading: sessionLoading } = useSession();
  const isAdmin = user?.role === "admin";

  const [data, setData] = useState<AdminData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("disputes");
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [note, setNote] = useState("");
  const [grantAmount, setGrantAmount] = useState("100");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await api<AdminData>("/api/admin");
      setData(result);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  const openAction = (action: PendingAction) => {
    setPending(action);
    setNote("");
    setGrantAmount("100");
    setActionError("");
  };

  const submit = async () => {
    if (!pending) return;
    setBusy(true);
    setActionError("");
    try {
      if (pending.kind === "resolve") {
        if (note.trim().length < 5) {
          setActionError("Write a resolution note of at least 5 characters. Both parties will see it.");
          return;
        }
        await api("/api/admin", {
          method: "POST",
          body: {
            action: "resolve_dispute",
            taskId: pending.dispute.taskId,
            resolution: pending.resolution,
            note: note.trim(),
          },
        });
        setNotice(`Dispute on "${pending.dispute.title}" resolved: ${RESOLUTION_LABEL[pending.resolution].toLowerCase()}.`);
      } else if (pending.kind === "payout") {
        await api("/api/admin", {
          method: "POST",
          body: {
            action: "mark_payout",
            payoutId: pending.payout.id,
            payoutStatus: pending.payoutStatus,
            note: note.trim(),
          },
        });
        setNotice(`Payout for @${pending.payout.handle} marked ${pending.payoutStatus}.`);
      } else if (pending.kind === "status") {
        await api("/api/admin", {
          method: "POST",
          body: { action: pending.suspend ? "suspend" : "reinstate", userId: pending.target.id },
        });
        setNotice(`@${pending.target.handle} ${pending.suspend ? "suspended" : "reinstated"}.`);
      } else {
        const tokens = Number(grantAmount);
        if (!Number.isInteger(tokens) || tokens < 1 || tokens > config.maxTaskTokens) {
          setActionError(`Enter a whole number of tokens between 1 and ${fmtTokens(config.maxTaskTokens)}.`);
          return;
        }
        await api("/api/admin", {
          method: "POST",
          body: { action: "grant_tokens", userId: pending.target.id, tokens, note: note.trim() },
        });
        setNotice(`Granted ${fmtTokens(tokens)} tokens to @${pending.target.handle}.`);
      }
      setPending(null);
      await load();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (sessionLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <Empty
        title="Admin access required"
        body={
          user
            ? "This console is restricted to TokenForge administrators. Your account does not have the admin role."
            : "This console is restricted to TokenForge administrators. Sign in with an admin account to manage disputes, payouts and users."
        }
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button href="/">Back home</Button>
            {!user ? (
              <Button variant="ghost" href="/login">
                Sign in
              </Button>
            ) : null}
          </div>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-white">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700">
              <ShieldCheck className="h-5 w-5 text-white" />
            </span>
            Admin console
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Disputes, payouts, accounts and the audit trail. Every action here is logged with your handle and IP.
          </p>
        </div>
        <Button variant="ghost" onClick={() => void load()} loading={loading} aria-label="Refresh admin data">
          <RefreshCw className="h-4 w-4" />
          Refresh
        </Button>
      </div>

      {notice ? (
        <div className="relative">
          <Alert kind="success">{notice}</Alert>
          <button
            onClick={() => setNotice("")}
            className="absolute right-2.5 top-2.5 rounded-lg p-0.5 text-emerald-200/70 transition hover:bg-white/10 hover:text-white"
            aria-label="Dismiss message"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {error ? (
        <Alert kind="error">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{error}</span>
            <Button variant="ghost" size="sm" onClick={() => void load()}>
              Retry
            </Button>
          </div>
        </Alert>
      ) : null}

      {data ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Open tasks" value={fmtTokens(data.stats.openTasks)} accent="brand" sub={`${fmtTokens(data.stats.providers)} providers, ${fmtTokens(data.stats.requesters)} requesters`} />
          <Stat label="Completed" value={fmtTokens(data.stats.completedTasks)} accent="cyan" sub={`${fmtTokens(data.stats.tokensPaidOut)} tkn paid to providers`} />
          <Stat label="In escrow" value={fmtTokens(data.stats.tokensEscrowed)} accent="gold" sub={fmtUsd(data.stats.tokensEscrowed)} />
          <Stat label="Fees collected" value={fmtTokens(data.stats.fees)} accent="gold" sub={fmtUsd(data.stats.fees)} />
          <Card className={`p-4 ${data.integrity.balanced ? "" : "border-rose-glow/40"}`}>
            <p className="text-[0.7rem] font-semibold uppercase tracking-wider text-zinc-500">Ledger integrity</p>
            <p className={`mt-1.5 text-2xl font-bold ${data.integrity.balanced ? "text-mint-glow" : "text-rose-glow"}`}>
              {data.integrity.balanced ? "Balanced" : "OUT OF BALANCE"}
            </p>
            <p className="mt-0.5 text-xs text-zinc-500">
              {fmtTokens(data.integrity.accounts)} accounts, net {fmtTokens(data.integrity.total)}
            </p>
          </Card>
        </div>
      ) : loading ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : null}

      {data ? (
        <>
          <Tabs
            tabs={[
              { id: "disputes", label: "Disputes", count: data.disputes.length },
              { id: "payouts", label: "Payouts", count: data.payouts.length },
              { id: "users", label: "Users", count: data.users.length },
              { id: "logs", label: "Audit log", count: data.logs.length },
              { id: "runs", label: "AI runs", count: data.runs.reduce((sum, r) => sum + r.count, 0) },
            ]}
            active={tab}
            onChange={setTab}
          />

          {tab === "disputes" ? (
            data.disputes.length === 0 ? (
              <Empty title="No open disputes" body="When a requester or provider disputes a job, it lands here with the escrow amount and both parties." />
            ) : (
              <div className="space-y-3">
                {data.disputes.map((dispute) => (
                  <Card key={dispute.id} className="p-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <Link href={`/tasks/${dispute.taskId}`} className="text-base font-semibold text-white transition hover:text-brand-300">
                          {dispute.title}
                        </Link>
                        <p className="mt-1 text-xs text-zinc-500">
                          <span className="font-semibold text-zinc-300">{dispute.requester}</span>
                          <span className="mx-1.5 text-zinc-600">vs</span>
                          <span className="font-semibold text-zinc-300">{dispute.provider ?? "Unassigned"}</span>
                          <span className="mx-1.5 text-zinc-600">·</span>
                          opened {timeAgo(dispute.createdAt)}
                        </p>
                        <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-zinc-400">{dispute.reason}</p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-2.5">
                        <TokenAmount tokens={dispute.escrowTokens} size="sm" />
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Button size="sm" onClick={() => openAction({ kind: "resolve", dispute, resolution: "resolved_provider" })} aria-label={`Resolve for provider on ${dispute.title}`}>
                            <Gavel className="h-3.5 w-3.5" />
                            Provider
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => openAction({ kind: "resolve", dispute, resolution: "resolved_requester" })} aria-label={`Resolve for requester on ${dispute.title}`}>
                            <Undo2 className="h-3.5 w-3.5" />
                            Requester
                          </Button>
                          <Button size="sm" variant="gold" onClick={() => openAction({ kind: "resolve", dispute, resolution: "split" })} aria-label={`Split dispute on ${dispute.title}`}>
                            <Split className="h-3.5 w-3.5" />
                            Split
                          </Button>
                        </div>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )
          ) : null}

          {tab === "payouts" ? (
            data.payouts.length === 0 ? (
              <Empty title="No pending payouts" body="Cash-out requests appear here while they are requested or processing. Settled payouts drop off the queue." />
            ) : (
              <Card className="overflow-x-auto p-0">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/8 text-[0.7rem] uppercase tracking-wider text-zinc-500">
                      <th className="px-4 py-3 font-semibold">Provider</th>
                      <th className="px-4 py-3 font-semibold">Tokens</th>
                      <th className="px-4 py-3 font-semibold">USD</th>
                      <th className="px-4 py-3 font-semibold">Method</th>
                      <th className="px-4 py-3 font-semibold">Destination</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold">Requested</th>
                      <th className="px-4 py-3 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/6">
                    {data.payouts.map((payout) => (
                      <tr key={payout.id} className="align-middle">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-zinc-100">{payout.displayName}</p>
                          <Link href={`/u/${payout.handle}`} className="text-xs text-zinc-500 hover:text-brand-300">
                            @{payout.handle}
                          </Link>
                        </td>
                        <td className="px-4 py-3 font-bold tabular-nums text-gold-glow">{fmtTokens(payout.tokens)}</td>
                        <td className="px-4 py-3 tabular-nums text-zinc-200">{fmtUsdCents(payout.amountCents)}</td>
                        <td className="px-4 py-3">
                          <Badge>{payout.method === "stripe_connect" ? "Stripe Connect" : "Manual"}</Badge>
                        </td>
                        <td className="max-w-[160px] truncate px-4 py-3 text-xs text-zinc-400" title={payout.destination}>
                          {payout.destination || "Not set"}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[0.7rem] font-semibold ${PAYOUT_STYLES[payout.status] ?? PAYOUT_STYLES.requested}`}>
                            {payout.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-zinc-500">{timeAgo(payout.createdAt)}</td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1.5">
                            <Button size="sm" variant="ghost" onClick={() => openAction({ kind: "payout", payout, payoutStatus: "processing" })} aria-label={`Mark payout for ${payout.handle} processing`}>
                              Processing
                            </Button>
                            <Button size="sm" onClick={() => openAction({ kind: "payout", payout, payoutStatus: "paid" })} aria-label={`Mark payout for ${payout.handle} paid`}>
                              <Banknote className="h-3.5 w-3.5" />
                              Paid
                            </Button>
                            <Button size="sm" variant="danger" onClick={() => openAction({ kind: "payout", payout, payoutStatus: "rejected" })} aria-label={`Reject payout for ${payout.handle}`}>
                              Reject
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            )
          ) : null}

          {tab === "users" ? (
            <Card className="overflow-x-auto p-0">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b border-white/8 text-[0.7rem] uppercase tracking-wider text-zinc-500">
                    <th className="px-4 py-3 font-semibold">Email</th>
                    <th className="px-4 py-3 font-semibold">Handle</th>
                    <th className="px-4 py-3 font-semibold">Role</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Joined</th>
                    <th className="px-4 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/6">
                  {data.users.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-3">
                        <p className="text-zinc-200">{row.email}</p>
                        <p className="text-xs text-zinc-500">{row.displayName}</p>
                      </td>
                      <td className="px-4 py-3">
                        <Link href={`/u/${row.handle}`} className="font-semibold text-brand-300 hover:underline">
                          @{row.handle}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        <Badge className={row.role === "admin" ? "border-brand-400/40 bg-brand-500/15 text-brand-300" : ""}>{row.role}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[0.7rem] font-semibold ${USER_STYLES[row.status] ?? USER_STYLES.active}`}>
                          {row.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-500">{fmtDate(row.createdAt)}</td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1.5">
                          <Button size="sm" variant="gold" onClick={() => openAction({ kind: "grant", target: row })} aria-label={`Grant tokens to ${row.handle}`}>
                            <Coins className="h-3.5 w-3.5" />
                            Grant
                          </Button>
                          {row.status === "suspended" ? (
                            <Button size="sm" variant="ghost" onClick={() => openAction({ kind: "status", target: row, suspend: false })} aria-label={`Reinstate ${row.handle}`}>
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Reinstate
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="danger"
                              disabled={row.id === user?.id}
                              title={row.id === user?.id ? "You cannot suspend yourself" : undefined}
                              onClick={() => openAction({ kind: "status", target: row, suspend: true })}
                              aria-label={`Suspend ${row.handle}`}
                            >
                              <Ban className="h-3.5 w-3.5" />
                              Suspend
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          ) : null}

          {tab === "logs" ? (
            data.logs.length === 0 ? (
              <Empty title="No audit entries yet" body="Sensitive actions such as logins, purchases, dispute resolutions and admin changes are recorded here." />
            ) : (
              <Card className="p-0">
                <ul className="divide-y divide-white/6">
                  {data.logs.map((log) => (
                    <li key={log.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                      <ScrollText className="h-3.5 w-3.5 shrink-0 text-zinc-600" aria-hidden />
                      <span className="font-mono text-xs font-semibold text-brand-300">{log.action}</span>
                      <span className="text-xs text-zinc-400">
                        {log.entity}
                        {log.entityId ? <span className="ml-1 font-mono text-zinc-600">{log.entityId.slice(0, 8)}</span> : null}
                      </span>
                      <span className="text-xs text-zinc-500">{log.handle ? `@${log.handle}` : "system"}</span>
                      <span className="font-mono text-[0.65rem] text-zinc-600">{log.ip || "unknown ip"}</span>
                      <span className="ml-auto text-xs text-zinc-500" title={fmtDate(log.createdAt)}>
                        {timeAgo(log.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )
          ) : null}

          {tab === "runs" ? (
            data.runs.length === 0 ? (
              <Empty title="No AI runs recorded" body="Compute runs (BYOK, platform and sandbox demo) are aggregated here by mode and outcome." />
            ) : (
              <Card className="overflow-x-auto p-0">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/8 text-[0.7rem] uppercase tracking-wider text-zinc-500">
                      <th className="px-4 py-3 font-semibold">Mode</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold">Runs</th>
                      <th className="px-4 py-3 font-semibold">Compute tokens</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/6">
                    {data.runs.map((run) => (
                      <tr key={`${run.mode}-${run.status}`}>
                        <td className="px-4 py-3">
                          <Badge className={run.mode === "platform" ? "border-cyan-glow/30 bg-cyan-glow/12 text-cyan-glow" : run.mode === "demo" ? "border-gold-glow/30 bg-gold-glow/12 text-gold-glow" : ""}>
                            <Activity className="h-3 w-3" />
                            {run.mode}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`text-xs font-semibold ${run.status === "ok" ? "text-mint-glow" : "text-rose-glow"}`}>{run.status}</span>
                        </td>
                        <td className="px-4 py-3 tabular-nums text-zinc-200">{fmtTokens(run.count)}</td>
                        <td className="px-4 py-3 tabular-nums text-gold-glow">{fmtTokens(run.cost)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-white/8 text-sm font-semibold">
                      <td className="px-4 py-3 text-zinc-300" colSpan={2}>
                        Total
                      </td>
                      <td className="px-4 py-3 tabular-nums text-zinc-100">{fmtTokens(data.runs.reduce((sum, r) => sum + r.count, 0))}</td>
                      <td className="px-4 py-3 tabular-nums text-gold-glow">{fmtTokens(data.runs.reduce((sum, r) => sum + r.cost, 0))}</td>
                    </tr>
                  </tfoot>
                </table>
              </Card>
            )
          ) : null}
        </>
      ) : loading ? (
        <div className="space-y-3">
          <Skeleton className="h-10 w-full max-w-xl" />
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      ) : null}

      <Modal open={pending !== null} onClose={() => setPending(null)} title={pending ? modalTitle(pending) : ""}>
        {pending ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
            className="space-y-4"
          >
            {pending.kind === "resolve" ? (
              <>
                <p className="text-sm leading-relaxed text-zinc-400">
                  <span className="font-semibold text-zinc-200">{pending.dispute.title}</span> holds{" "}
                  <TokenAmount tokens={pending.dispute.escrowTokens} size="sm" /> in escrow. {RESOLUTION_DETAIL[pending.resolution]}
                </p>
                <Field label="Resolution note" required hint="Shared with both parties and written to the audit log.">
                  <Textarea rows={4} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Explain what you reviewed and why this outcome is fair." required />
                </Field>
              </>
            ) : null}

            {pending.kind === "payout" ? (
              <>
                <p className="text-sm leading-relaxed text-zinc-400">
                  {pending.payout.displayName} (@{pending.payout.handle}) requested {fmtTokens(pending.payout.tokens)} tokens (
                  {fmtUsdCents(pending.payout.amountCents)}) via {pending.payout.method === "stripe_connect" ? "Stripe Connect" : "manual transfer"}.
                  {pending.payoutStatus === "rejected" ? " Rejecting returns the tokens to their wallet." : null}
                  {pending.payoutStatus === "paid" ? " Marking paid settles the clearing account." : null}
                </p>
                <Field label="Note" hint="Optional. Visible to the provider in their payout history.">
                  <Textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Transfer reference or reason." />
                </Field>
              </>
            ) : null}

            {pending.kind === "status" ? (
              <p className="text-sm leading-relaxed text-zinc-400">
                {pending.suspend
                  ? `Suspend @${pending.target.handle}? Their sessions are revoked immediately and they cannot sign in until reinstated. Escrowed jobs are not cancelled automatically.`
                  : `Reinstate @${pending.target.handle}? They will be able to sign in and transact again.`}
              </p>
            ) : null}

            {pending.kind === "grant" ? (
              <>
                <p className="text-sm leading-relaxed text-zinc-400">
                  Mint support tokens into @{pending.target.handle}&apos;s wallet. The grant is recorded as a balanced ledger transaction and audited.
                </p>
                <Field label="Tokens" required hint={`Whole number, 1 to ${fmtTokens(config.maxTaskTokens)}.`}>
                  <Input type="number" min={1} max={config.maxTaskTokens} step={1} inputMode="numeric" value={grantAmount} onChange={(event) => setGrantAmount(event.target.value)} required />
                </Field>
                <Field label="Note" hint="Optional memo for the ledger entry.">
                  <Input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Support grant reason" />
                </Field>
              </>
            ) : null}

            {actionError ? <Alert kind="error">{actionError}</Alert> : null}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setPending(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                loading={busy}
                variant={pending.kind === "status" && pending.suspend ? "danger" : pending.kind === "payout" && pending.payoutStatus === "rejected" ? "danger" : "primary"}
              >
                {pending.kind === "resolve"
                  ? "Resolve dispute"
                  : pending.kind === "payout"
                    ? `Mark ${pending.payoutStatus}`
                    : pending.kind === "status"
                      ? pending.suspend
                        ? "Suspend account"
                        : "Reinstate account"
                      : "Grant tokens"}
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>

      {data ? (
        <p className="flex items-center gap-1.5 text-xs text-zinc-600">
          <Users className="h-3.5 w-3.5" aria-hidden />
          Showing the latest {data.users.length} accounts, {data.logs.length} audit entries and up to 50 open disputes and pending payouts.
        </p>
      ) : null}
    </div>
  );
}