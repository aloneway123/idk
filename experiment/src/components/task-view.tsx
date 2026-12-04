"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Cpu,
  Eye,
  FileText,
  Gavel,
  HandCoins,
  Link2,
  MessageSquare,
  Paperclip,
  Pencil,
  Play,
  RefreshCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  XCircle,
} from "lucide-react";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  CopyButton,
  Empty,
  Field,
  Input,
  Modal,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
  TokenAmount,
} from "./ui";
import { Markdown } from "./markdown";
import { useSession } from "./session";
import { api, errorMessage, fieldErrors } from "@/lib/client";
import { MODELS, categoryName, config, providerName, usd } from "@/lib/config";
import { fmtDate, fmtTokens, timeAgo, timeUntil } from "@/lib/format";
import type { TaskDetail } from "@/lib/tasks";
import type { AiConnection, Bid, Delivery } from "@/types";

type Action = (key: string, fn: () => Promise<unknown>) => Promise<void>;

export function TaskView({ detail, viewerId }: { detail: TaskDetail; viewerId: string | null }) {
  const router = useRouter();
  const { user, wallet, refresh } = useSession();
  const { task, bids, deliveries, messages, files, events, runs, dispute, viewerRole } = detail;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState("brief");
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [approveOpen, setApproveOpen] = useState(false);
  const [draft, setDraft] = useState("");

  const act: Action = async (key, fn) => {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      await fn();
      await refresh();
      router.refresh();
      return;
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const isRequester = viewerRole === "requester";
  const isProvider = viewerRole === "provider";
  const isAdmin = viewerRole === "admin";
  const isParty = isRequester || isProvider || isAdmin;
  const myBid = bids.find((bid) => bid.providerId === viewerId);
  const latestDelivery = deliveries[0] ?? null;
  const canBid = Boolean(user) && !isParty && task.status === "open";
  const canDeliver = isProvider && ["assigned", "revision"].includes(task.status);
  const canReview = isRequester && task.status === "delivered";
  const canRun = isParty && ["assigned", "revision", "delivered"].includes(task.status);
  const canDispute = (isRequester || isProvider) && ["assigned", "delivered", "revision"].includes(task.status);

  const tabs = [
    { id: "brief", label: "Brief" },
    { id: "deliveries", label: "Deliveries", count: deliveries.length },
    { id: "discussion", label: "Discussion", count: messages.length },
    { id: "timeline", label: "Timeline", count: events.length },
  ];

  return (
    <div className="space-y-6">
      <Link href="/marketplace" className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 transition hover:text-brand-300">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to marketplace
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="border-brand-400/25 bg-brand-500/10 text-brand-300">{categoryName(task.category)}</Badge>
            <StatusBadge status={task.status} />
            <Badge>{task.computeMode === "platform" ? "Platform compute" : "Provider AI key"}</Badge>
            {task.modelPref ? <Badge>{task.modelPref}</Badge> : null}
          </div>
          <h1 className="mt-3 text-2xl font-bold leading-tight tracking-tight text-white sm:text-3xl">{task.title}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-500">
            <span className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" /> posted {timeAgo(task.createdAt)}
            </span>
            <span className="flex items-center gap-1.5">
              <Eye className="h-3.5 w-3.5" /> {task.views} views
            </span>
            <span className="flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5" /> {task.bidCount} bids
            </span>
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5" /> {timeUntil(task.deadlineAt)}
            </span>
            <span>{task.revisionCount} of {task.maxRevisions} revisions used</span>
          </div>
        </div>
        <Card className="min-w-56 p-4">
          <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-zinc-500">
            {task.status === "open" ? "Budget in escrow" : task.escrowTokens > 0 ? "Locked in escrow" : "Job value"}
          </p>
          <TokenAmount tokens={task.escrowTokens || task.budgetTokens} size="lg" />
          <p className="mt-1 text-xs text-zinc-500">
            {task.status === "completed" ? "Paid out to the provider" : `Released minus ${config.platformFeeBps / 100}% fee on approval`}
          </p>
        </Card>
      </div>

      {error ? <Alert>{error}</Alert> : null}
      {notice ? <Alert kind="success">{notice}</Alert> : null}
      {dispute ? (
        <Alert kind={dispute.status === "open" ? "error" : "info"}>
          <strong>Dispute {dispute.status === "open" ? "open" : "resolved"}:</strong> {dispute.reason}
          {dispute.resolutionNote ? ` Resolution: ${dispute.resolutionNote}` : ""}
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1.65fr_1fr]">
        <div className="space-y-5">
          <Tabs tabs={tabs} active={tab} onChange={setTab} />

          {tab === "brief" ? (
            <div className="space-y-5">
              <Card className="p-6">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-400">Brief</h2>
                  {isRequester && task.status === "open" ? (
                    <Button size="sm" variant="ghost" onClick={() => setEditOpen(true)}>
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </Button>
                  ) : null}
                </div>
                <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-zinc-300">{task.brief}</p>
                {task.deliverables ? (
                  <>
                    <div className="tf-divider my-5" />
                    <h3 className="text-sm font-bold uppercase tracking-wider text-zinc-400">Deliverables</h3>
                    <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-zinc-300">{task.deliverables}</p>
                  </>
                ) : null}
                {task.tags.length ? (
                  <div className="mt-5 flex flex-wrap gap-1.5">
                    {task.tags.map((tag) => (
                      <span key={tag} className="rounded-md bg-white/5 px-2 py-0.5 text-[0.7rem] text-zinc-400">#{tag}</span>
                    ))}
                  </div>
                ) : null}
              </Card>

              {task.referenceUrls.length ? (
                <Card className="p-6">
                  <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-zinc-400">
                    <Link2 className="h-4 w-4" /> References
                  </h2>
                  <ul className="mt-3 space-y-2">
                    {task.referenceUrls.map((url) => (
                      <li key={url}>
                        <a href={url} target="_blank" rel="noreferrer noopener" className="break-all text-sm text-brand-300 hover:underline">
                          {url}
                        </a>
                      </li>
                    ))}
                  </ul>
                </Card>
              ) : null}

              <Attachments files={files} taskId={task.id} canUpload={isRequester || isProvider} act={act} busy={busy} />
            </div>
          ) : null}

          {tab === "deliveries" ? (
            <div className="space-y-4">
              {!isParty ? (
                <Empty title="Deliveries are private" body="Only the requester, the assigned provider and support can read submitted work." />
              ) : deliveries.length === 0 ? (
                <Empty title="No delivery yet" body={canDeliver ? "Use the delivery panel to submit your work." : "The provider has not submitted work yet."} />
              ) : (
                deliveries.map((delivery) => <DeliveryCard key={delivery.id} delivery={delivery} />)
              )}
            </div>
          ) : null}

          {tab === "discussion" ? (
            <Discussion messages={messages} taskId={task.id} canPost={Boolean(user) && (isParty || Boolean(myBid))} act={act} busy={busy} />
          ) : null}

          {tab === "timeline" ? <Timeline events={events} /> : null}
        </div>

        <div className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          <Card className="p-5">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-zinc-400">Requester</p>
            <Link href={`/u/${task.requester.handle}`} className="mt-3 flex items-center gap-3">
              <Avatar name={task.requester.displayName} hue={task.requester.avatarHue} size={40} />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-white">{task.requester.displayName}</p>
                <p className="truncate text-xs text-zinc-500">@{task.requester.handle}</p>
              </div>
            </Link>
            {task.provider ? (
              <>
                <div className="tf-divider my-4" />
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-zinc-400">Provider</p>
                <Link href={`/u/${task.provider.handle}`} className="mt-3 flex items-center gap-3">
                  <Avatar name={task.provider.displayName} hue={task.provider.avatarHue} size={40} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-white">{task.provider.displayName}</p>
                    <p className="truncate text-xs text-zinc-500">
                      {task.provider.rating ? `${task.provider.rating} stars` : "New provider"} - {task.provider.completedJobs} jobs
                    </p>
                  </div>
                </Link>
              </>
            ) : null}
          </Card>

          {!user ? (
            <Card className="p-5">
              <p className="text-sm font-bold text-white">Want this job?</p>
              <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                Sign in to bid with your own AI account. Escrow is already funded, so payment is guaranteed on approval.
              </p>
              <Button className="mt-4 w-full" href={`/login?next=/tasks/${task.id}`}>
                Sign in to bid
              </Button>
            </Card>
          ) : null}

          {canBid ? <BidPanel task={task} myBid={myBid} act={act} busy={busy} /> : null}

          {isRequester && task.status === "open" ? (
            <BidList bids={bids} taskId={task.id} act={act} busy={busy} />
          ) : null}

          {isRequester && bids.length > 0 && task.status !== "open" ? (
            <Card className="p-5">
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-zinc-400">Bids received</p>
              <div className="mt-3 space-y-2">
                {bids.map((bid) => (
                  <div key={bid.id} className="flex items-center justify-between gap-2 rounded-lg border border-white/6 bg-white/[0.02] px-3 py-2">
                    <span className="truncate text-xs text-zinc-300">{bid.provider?.displayName ?? "Provider"}</span>
                    <span className="text-xs font-bold text-gold-glow tabular-nums">{fmtTokens(bid.amountTokens)}</span>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          {canRun ? (
            <RunConsole
              taskId={task.id}
              defaultModel={task.modelPref || MODELS[0].id}
              computeMode={task.computeMode}
              onDraft={(text) => {
                setDraft(text);
                setNotice("Output copied into the delivery composer below.");
              }}
              act={act}
              busy={busy}
              runs={runs}
            />
          ) : null}

          {canDeliver ? <DeliveryComposer taskId={task.id} draft={draft} act={act} busy={busy} version={deliveries.length + 1} /> : null}

          {canReview ? (
            <Card className="space-y-3 p-5">
              <p className="text-sm font-bold text-white">Review delivery v{latestDelivery?.version ?? 1}</p>
              <p className="text-xs leading-relaxed text-zinc-400">
                Approving releases {fmtTokens(task.escrowTokens - Math.floor((task.escrowTokens * config.platformFeeBps) / 10000))} tokens to the provider.
              </p>
              <Button className="w-full" loading={busy === "approve"} onClick={() => setApproveOpen(true)}>
                <CheckCircle2 className="h-4 w-4" /> Approve and release
              </Button>
              <Button
                variant="ghost"
                className="w-full"
                disabled={task.revisionCount >= task.maxRevisions}
                loading={busy === "revision"}
                onClick={() =>
                  act("revision", async () => {
                    const note = window.prompt("What should change?");
                    if (!note) return;
                    await api(`/api/tasks/${task.id}/review`, { method: "POST", body: { action: "request_changes", note } });
                    setNotice("Revision requested.");
                  })
                }
              >
                <RefreshCcw className="h-4 w-4" /> Request changes ({task.maxRevisions - task.revisionCount} left)
              </Button>
            </Card>
          ) : null}

          {isProvider && task.status === "delivered" ? (
            <Alert kind="info">Delivery submitted. The requester has {config.autoReleaseDays} days to review before escrow auto-releases.</Alert>
          ) : null}

          {canDispute ? (
            <Button variant="danger" className="w-full" onClick={() => setDisputeOpen(true)}>
              <Gavel className="h-4 w-4" /> Open a dispute
            </Button>
          ) : null}

          {isAdmin && task.status === "disputed" ? <AdminResolve taskId={task.id} act={act} busy={busy} /> : null}

          {isRequester && task.status === "open" ? (
            <Button
              variant="ghost"
              className="w-full"
              loading={busy === "cancel"}
              onClick={() =>
                act("cancel", async () => {
                  if (!window.confirm("Cancel this task and return all escrowed tokens?")) return;
                  await api(`/api/tasks/${task.id}`, { method: "DELETE" });
                  setNotice("Task cancelled, escrow returned.");
                })
              }
            >
              <XCircle className="h-4 w-4" /> Cancel and refund
            </Button>
          ) : null}

          <Card className="p-5">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-zinc-400">Escrow protection</p>
            <ul className="mt-3 space-y-2 text-xs leading-relaxed text-zinc-400">
              <li>Tokens are locked before any work starts.</li>
              <li>Unused budget returns automatically when a lower bid is accepted.</li>
              <li>Auto-release after {config.autoReleaseDays} days without a review.</li>
              <li>Disputes freeze the payout until support resolves them.</li>
            </ul>
          </Card>
        </div>
      </div>

      <DisputeModal open={disputeOpen} onClose={() => setDisputeOpen(false)} taskId={task.id} act={act} busy={busy} />
      <ApproveModal open={approveOpen} onClose={() => setApproveOpen(false)} taskId={task.id} escrow={task.escrowTokens} act={act} busy={busy} />
      <EditModal open={editOpen} onClose={() => setEditOpen(false)} detail={detail} act={act} busy={busy} />
    </div>
  );
}

function BidPanel({ task, myBid, act, busy }: { task: TaskDetail["task"]; myBid?: Bid; act: Action; busy: string | null }) {
  const [amount, setAmount] = useState(myBid?.amountTokens ?? Math.max(config.minBidTokens, Math.round(task.budgetTokens * 0.8)));
  const [pitch, setPitch] = useState(myBid?.pitch ?? "");
  const [eta, setEta] = useState(myBid?.etaHours ?? 24);
  const [fields, setFields] = useState<Record<string, string>>({});

  return (
    <Card className="p-5">
      <p className="flex items-center gap-2 text-sm font-bold text-white">
        <HandCoins className="h-4 w-4 text-gold-glow" /> {myBid ? "Update your bid" : "Bid on this job"}
      </p>
      <p className="mt-1.5 text-xs text-zinc-500">Budget ceiling {fmtTokens(task.budgetTokens)} tokens ({usd(task.budgetTokens)}).</p>
      <form
        className="mt-4 space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          setFields({});
          void act("bid", async () => {
            try {
              await api(`/api/tasks/${task.id}/bids`, { method: "POST", body: { amountTokens: Number(amount), pitch, etaHours: Number(eta) } });
            } catch (err) {
              setFields(fieldErrors(err));
              throw err;
            }
          });
        }}
      >
        <Field label="Your price (tokens)" error={fields.amountTokens} required>
          <Input type="number" min={config.minBidTokens} max={task.budgetTokens} value={amount} onChange={(e) => setAmount(Number(e.target.value))} required />
        </Field>
        <Field label="Turnaround (hours)" error={fields.etaHours}>
          <Select value={eta} onChange={(e) => setEta(Number(e.target.value))}>
            {[6, 12, 24, 48, 72, 168].map((hours) => (
              <option key={hours} value={hours}>{hours}h</option>
            ))}
          </Select>
        </Field>
        <Field label="Approach" error={fields.pitch} hint="Which model you will use, how you will hit the brief, what you will hand over." required>
          <Textarea rows={5} value={pitch} onChange={(e) => setPitch(e.target.value)} placeholder="I will run Claude Opus for the shot logic, then refine prompts in Runway..." required />
        </Field>
        <Button type="submit" className="w-full" loading={busy === "bid"}>
          <Send className="h-4 w-4" /> {myBid ? "Update bid" : "Submit bid"}
        </Button>
      </form>
      {myBid ? (
        <Button
          variant="ghost"
          className="mt-2 w-full"
          loading={busy === "withdraw"}
          onClick={() => void act("withdraw", () => api(`/api/tasks/${task.id}/bids/${myBid.id}`, { method: "DELETE" }))}
        >
          <Trash2 className="h-4 w-4" /> Withdraw bid
        </Button>
      ) : null}
    </Card>
  );
}

function BidList({ bids, taskId, act, busy }: { bids: Bid[]; taskId: string; act: Action; busy: string | null }) {
  const pending = bids.filter((bid) => bid.status === "pending");
  return (
    <Card className="p-5">
      <p className="text-sm font-bold text-white">Bids ({pending.length})</p>
      {pending.length === 0 ? (
        <p className="mt-3 text-xs text-zinc-500">No bids yet. Providers see funded tasks first, so keep the brief sharp.</p>
      ) : (
        <div className="mt-4 space-y-3">
          {pending.map((bid) => (
            <div key={bid.id} className="rounded-xl border border-white/8 bg-white/[0.02] p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Avatar name={bid.provider?.displayName ?? "?"} hue={bid.provider?.avatarHue ?? 200} size={26} />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-zinc-100">{bid.provider?.displayName ?? "Provider"}</p>
                    <p className="text-[0.65rem] text-zinc-500">
                      {bid.provider?.rating ? `${bid.provider.rating} stars` : "New"} - {bid.etaHours}h - {timeAgo(bid.createdAt)}
                    </p>
                  </div>
                </div>
                <TokenAmount tokens={bid.amountTokens} size="sm" showUsd={false} />
              </div>
              <p className="mt-2 line-clamp-4 text-xs leading-relaxed text-zinc-400">{bid.pitch}</p>
              <Button
                size="sm"
                className="mt-3 w-full"
                loading={busy === `accept-${bid.id}`}
                onClick={() => void act(`accept-${bid.id}`, () => api(`/api/tasks/${taskId}/accept`, { method: "POST", body: { bidId: bid.id } }))}
              >
                Accept for {fmtTokens(bid.amountTokens)} tokens
              </Button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function DeliveryCard({ delivery }: { delivery: Delivery }) {
  const [open, setOpen] = useState(delivery.version === 1);
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-white">Delivery v{delivery.version}</p>
          <p className="mt-0.5 text-xs text-zinc-500">{timeAgo(delivery.createdAt)} - {fmtDate(delivery.createdAt)}</p>
        </div>
        <div className="flex items-center gap-2">
          <CopyButton text={delivery.content} label="Copy work" />
          <Button size="sm" variant="ghost" onClick={() => setOpen(!open)}>
            {open ? "Collapse" : "Expand"}
          </Button>
        </div>
      </div>
      <p className="mt-3 text-sm text-zinc-300">{delivery.summary}</p>
      {open ? (
        <div className="mt-4 rounded-xl border border-white/6 bg-ink-950/60 p-4">
          <Markdown text={delivery.content} />
        </div>
      ) : null}
      {delivery.artifactUrls.length ? (
        <ul className="mt-3 space-y-1">
          {delivery.artifactUrls.map((url) => (
            <li key={url}>
              <a href={url} target="_blank" rel="noreferrer noopener" className="break-all text-xs text-brand-300 hover:underline">
                {url}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

function DeliveryComposer({ taskId, draft, act, busy, version }: { taskId: string; draft: string; act: Action; busy: string | null; version: number }) {
  const [summary, setSummary] = useState("");
  const [content, setContent] = useState("");
  const [artifact, setArtifact] = useState("");
  const [artifacts, setArtifacts] = useState<string[]>([]);
  const [fields, setFields] = useState<Record<string, string>>({});

  useEffect(() => {
    if (draft) setContent(draft);
  }, [draft]);

  return (
    <Card className="p-5">
      <p className="flex items-center gap-2 text-sm font-bold text-white">
        <FileText className="h-4 w-4 text-brand-300" /> Submit delivery v{version}
      </p>
      <form
        className="mt-4 space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          setFields({});
          void act("deliver", async () => {
            try {
              await api(`/api/tasks/${taskId}/deliver`, { method: "POST", body: { summary, content, artifactUrls: artifacts } });
              setSummary("");
              setContent("");
              setArtifacts([]);
            } catch (err) {
              setFields(fieldErrors(err));
              throw err;
            }
          });
        }}
      >
        <Field label="Summary" error={fields.summary} required>
          <Input value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Three shot prompts, negatives and an edit order" required />
        </Field>
        <Field label="Deliverable" error={fields.content} hint="Markdown supported. Paste the full work, not a description of it." required>
          <Textarea rows={12} value={content} onChange={(e) => setContent(e.target.value)} className="font-mono text-xs" required />
        </Field>
        <div>
          <span className="tf-label">Artifact links</span>
          <div className="flex gap-2">
            <Input value={artifact} onChange={(e) => setArtifact(e.target.value)} placeholder="https://drive.google.com/..." />
            <Button type="button" variant="ghost" onClick={() => { if (artifact.trim()) { setArtifacts([...artifacts, artifact.trim()]); setArtifact(""); } }}>
              Add
            </Button>
          </div>
          {artifacts.length ? (
            <ul className="mt-2 space-y-1">
              {artifacts.map((url, index) => (
                <li key={`${url}-${index}`} className="flex items-center gap-2 text-xs text-zinc-400">
                  <span className="min-w-0 flex-1 truncate">{url}</span>
                  <button type="button" onClick={() => setArtifacts(artifacts.filter((_, i) => i !== index))} aria-label="Remove link">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <Button type="submit" className="w-full" loading={busy === "deliver"}>
          <Upload className="h-4 w-4" /> Submit for review
        </Button>
      </form>
    </Card>
  );
}

function RunConsole({
  taskId,
  defaultModel,
  computeMode,
  onDraft,
  act,
  busy,
  runs,
}: {
  taskId: string;
  defaultModel: string;
  computeMode: "byok" | "platform";
  onDraft: (text: string) => void;
  act: Action;
  busy: string | null;
  runs: TaskDetail["runs"];
}) {
  const [connections, setConnections] = useState<AiConnection[]>([]);
  const [connectionId, setConnectionId] = useState("");
  const [model, setModel] = useState(defaultModel);
  const [instruction, setInstruction] = useState("Produce the full deliverable described in the brief.");
  const [maxOutput, setMaxOutput] = useState(1500);
  const [output, setOutput] = useState(runs[0]?.output ?? "");
  const [usage, setUsage] = useState<{ prompt: number; completion: number; cost: number; mode: string } | null>(
    runs[0] ? { prompt: runs[0].promptTokens, completion: runs[0].completionTokens, cost: runs[0].costTokens, mode: runs[0].mode } : null,
  );

  useEffect(() => {
    let alive = true;
    api<{ connections: AiConnection[] }>("/api/connections")
      .then((data) => {
        if (!alive) return;
        setConnections(data.connections.filter((connection) => connection.status !== "revoked"));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const selected = connections.find((connection) => connection.id === connectionId);
  const modelOptions = useMemo(() => {
    if (selected) {
      const own = selected.models.length ? selected.models : MODELS.filter((m) => m.provider === selected.provider).map((m) => m.id);
      return own;
    }
    return MODELS.map((m) => m.id);
  }, [selected]);

  return (
    <Card className="p-5">
      <p className="flex items-center gap-2 text-sm font-bold text-white">
        <Cpu className="h-4 w-4 text-cyan-glow" /> AI workbench
      </p>
      <p className="mt-1.5 text-xs leading-relaxed text-zinc-500">
        {computeMode === "platform"
          ? "Platform compute meters model cost against escrow."
          : "Run on your own connected account. Your key is used server side and never exposed."}
      </p>
      <div className="mt-4 space-y-3">
        <Field label="AI account">
          <Select value={connectionId} onChange={(e) => setConnectionId(e.target.value)}>
            <option value="">{computeMode === "platform" ? "Platform compute" : "Sandbox draft (no key)"}</option>
            {connections.map((connection) => (
              <option key={connection.id} value={connection.id}>
                {connection.label} - {providerName(connection.provider)} (...{connection.keyLast4})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Model">
          <Select value={model} onChange={(e) => setModel(e.target.value)}>
            {modelOptions.map((id) => (
              <option key={id} value={id}>{id}</option>
            ))}
          </Select>
        </Field>
        <Field label="Instruction">
          <Textarea rows={3} value={instruction} onChange={(e) => setInstruction(e.target.value)} />
        </Field>
        <Field label="Max output tokens">
          <Input type="number" min={64} max={8000} value={maxOutput} onChange={(e) => setMaxOutput(Number(e.target.value))} />
        </Field>
        <Button
          className="w-full"
          loading={busy === "run"}
          onClick={() =>
            void act("run", async () => {
              const data = await api<{ run: { output: string; promptTokens: number; completionTokens: number; costTokens: number; mode: string } }>(
                `/api/tasks/${taskId}/run`,
                { method: "POST", body: { model, connectionId: connectionId || undefined, instruction, maxOutputTokens: Number(maxOutput) } },
              );
              setOutput(data.run.output);
              setUsage({ prompt: data.run.promptTokens, completion: data.run.completionTokens, cost: data.run.costTokens, mode: data.run.mode });
            })
          }
        >
          <Play className="h-4 w-4" /> Run compute
        </Button>
        {connections.length === 0 ? (
          <p className="text-xs text-zinc-500">
            No AI accounts connected.{" "}
            <Link href="/connections" className="text-brand-300 hover:underline">
              Connect one
            </Link>{" "}
            to generate live output.
          </p>
        ) : null}
      </div>

      {output ? (
        <div className="mt-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">Output</p>
            <div className="flex gap-2">
              <CopyButton text={output} />
              <Button size="sm" variant="ghost" onClick={() => onDraft(output)}>
                Use as delivery
              </Button>
            </div>
          </div>
          {usage ? (
            <p className="mt-1.5 text-[0.7rem] text-zinc-500">
              {usage.mode} - {usage.prompt} in / {usage.completion} out model tokens
              {usage.cost ? ` - ${usage.cost} tokens charged to escrow` : ""}
            </p>
          ) : null}
          <div className="mt-2 max-h-80 overflow-y-auto rounded-xl border border-white/6 bg-ink-950/60 p-3">
            <Markdown text={output} />
          </div>
        </div>
      ) : null}
    </Card>
  );
}

function Discussion({ messages, taskId, canPost, act, busy }: { messages: TaskDetail["messages"]; taskId: string; canPost: boolean; act: Action; busy: string | null }) {
  const [body, setBody] = useState("");
  return (
    <Card className="p-5">
      <p className="flex items-center gap-2 text-sm font-bold text-white">
        <MessageSquare className="h-4 w-4 text-brand-300" /> Discussion
      </p>
      <div className="mt-4 space-y-3">
        {messages.length === 0 ? (
          <p className="text-xs text-zinc-500">No messages yet. Clarify the brief before work starts.</p>
        ) : (
          messages.map((message) => (
            <div key={message.id} className="flex gap-3">
              <Avatar name={message.sender?.displayName ?? "?"} hue={message.sender?.avatarHue ?? 210} size={28} />
              <div className="min-w-0 flex-1 rounded-xl border border-white/6 bg-white/[0.02] px-3 py-2">
                <p className="text-xs font-bold text-zinc-200">
                  {message.sender?.displayName ?? "Member"} <span className="ml-1 font-normal text-zinc-600">{timeAgo(message.createdAt)}</span>
                </p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-300">{message.body}</p>
              </div>
            </div>
          ))
        )}
      </div>
      {canPost ? (
        <form
          className="mt-4 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!body.trim()) return;
            void act("message", async () => {
              await api(`/api/tasks/${taskId}/messages`, { method: "POST", body: { body } });
              setBody("");
            });
          }}
        >
          <Input value={body} onChange={(e) => setBody(e.target.value)} placeholder="Ask a question or share an update" />
          <Button type="submit" loading={busy === "message"}>
            <Send className="h-4 w-4" />
          </Button>
        </form>
      ) : (
        <p className="mt-4 text-xs text-zinc-500">Place a bid or sign in as a party to join the conversation.</p>
      )}
    </Card>
  );
}

function Timeline({ events }: { events: TaskDetail["events"] }) {
  return (
    <Card className="p-5">
      <p className="text-sm font-bold text-white">Audit trail</p>
      <ol className="mt-4 space-y-3">
        {events.map((event) => (
          <li key={event.id} className="flex gap-3">
            <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-400" />
            <div className="min-w-0">
              <p className="text-xs font-bold capitalize text-zinc-200">{event.kind.replace(/_/g, " ")}</p>
              {event.note ? <p className="mt-0.5 text-xs text-zinc-400">{event.note}</p> : null}
              <p className="mt-0.5 text-[0.65rem] text-zinc-600">{timeAgo(event.createdAt)}</p>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function Attachments({ files, taskId, canUpload, act, busy }: { files: TaskDetail["files"]; taskId: string; canUpload: boolean; act: Action; busy: string | null }) {
  const [uploading, setUploading] = useState(false);
  return (
    <Card className="p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-zinc-400">
          <Paperclip className="h-4 w-4" /> Attachments
        </h2>
        {canUpload ? (
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:bg-white/10">
            {uploading || busy === "upload" ? <RefreshCcw className="h-3.5 w-3.5 tf-spin" /> : <Upload className="h-3.5 w-3.5" />}
            Upload
            <input
              type="file"
              className="hidden"
              accept="image/png,image/jpeg,image/webp,image/gif,text/plain,text/markdown,text/csv,application/json,application/pdf"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                setUploading(true);
                const form = new FormData();
                form.append("file", file);
                void act("upload", () => api(`/api/tasks/${taskId}/files`, { method: "POST", form })).finally(() => {
                  setUploading(false);
                  event.target.value = "";
                });
              }}
            />
          </label>
        ) : null}
      </div>
      {files.length === 0 ? (
        <p className="mt-3 text-xs text-zinc-500">No files attached. Images, PDFs, markdown, CSV and JSON up to 2 MB are allowed.</p>
      ) : (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {files.map((file) => (
            <li key={file.id}>
              <a
                href={`/api/files/${file.id}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2 text-xs text-zinc-300 transition hover:border-brand-400/40"
              >
                <FileText className="h-4 w-4 shrink-0 text-brand-300" />
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
                <span className="shrink-0 text-zinc-600">{Math.max(1, Math.round(file.sizeBytes / 1024))} KB</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function DisputeModal({ open, onClose, taskId, act, busy }: { open: boolean; onClose: () => void; taskId: string; act: Action; busy: string | null }) {
  const [reason, setReason] = useState("");
  return (
    <Modal open={open} onClose={onClose} title="Open a dispute">
      <p className="text-sm text-zinc-400">
        Escrow freezes immediately. Support reviews the brief, the delivery and this thread, then resolves for the provider,
        the requester, or a 50/50 split.
      </p>
      <div className="mt-4">
        <Field label="What went wrong?" required>
          <Textarea rows={5} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="The delivery is missing the negative prompt list and the edit order required by the brief." />
        </Field>
      </div>
      <Button
        variant="danger"
        className="mt-4 w-full"
        loading={busy === "dispute"}
        disabled={reason.trim().length < 10}
        onClick={() =>
          void act("dispute", async () => {
            await api(`/api/tasks/${taskId}/review`, { method: "POST", body: { action: "dispute", note: reason } });
            onClose();
          })
        }
      >
        <AlertTriangle className="h-4 w-4" /> Freeze escrow and dispute
      </Button>
    </Modal>
  );
}

function ApproveModal({ open, onClose, taskId, escrow, act, busy }: { open: boolean; onClose: () => void; taskId: string; escrow: number; act: Action; busy: string | null }) {
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState("");
  const fee = Math.floor((escrow * config.platformFeeBps) / 10000);
  return (
    <Modal open={open} onClose={onClose} title="Approve and release escrow">
      <div className="rounded-xl border border-white/8 bg-white/[0.03] p-4 text-sm">
        <div className="flex justify-between"><span className="text-zinc-400">Escrow</span><TokenAmount tokens={escrow} size="sm" /></div>
        <div className="mt-2 flex justify-between"><span className="text-zinc-400">Platform fee</span><span className="text-zinc-300 tabular-nums">{fmtTokens(fee)} tkn</span></div>
        <div className="mt-2 flex justify-between border-t border-white/8 pt-2"><span className="text-zinc-400">Provider receives</span><span className="font-bold text-mint-glow tabular-nums">{fmtTokens(escrow - fee)} tkn</span></div>
      </div>
      <div className="mt-4">
        <span className="tf-label">Rate the provider</span>
        <div className="flex gap-1.5">
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setStars(value)}
              className={`h-9 w-9 rounded-lg border text-sm font-bold transition ${value <= stars ? "border-gold-glow/50 bg-gold-glow/15 text-gold-glow" : "border-white/10 text-zinc-500"}`}
              aria-label={`${value} stars`}
            >
              {value}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-4">
        <Field label="Public review (optional)">
          <Textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Fast turnaround, prompts worked first try." />
        </Field>
      </div>
      <Button
        className="mt-4 w-full"
        loading={busy === "approve"}
        onClick={() =>
          void act("approve", async () => {
            await api(`/api/tasks/${taskId}/review`, { method: "POST", body: { action: "approve", stars, comment } });
            onClose();
          })
        }
      >
        <Sparkles className="h-4 w-4" /> Release {fmtTokens(escrow - fee)} tokens
      </Button>
    </Modal>
  );
}

function AdminResolve({ taskId, act, busy }: { taskId: string; act: Action; busy: string | null }) {
  const [note, setNote] = useState("");
  return (
    <Card className="border-rose-glow/25 p-5">
      <p className="text-sm font-bold text-white">Support resolution</p>
      <Textarea rows={3} className="mt-3" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reasoning for the decision" />
      <div className="mt-3 grid gap-2">
        {(["resolved_provider", "resolved_requester", "split"] as const).map((resolution) => (
          <Button
            key={resolution}
            variant={resolution === "resolved_provider" ? "primary" : resolution === "resolved_requester" ? "ghost" : "gold"}
            size="sm"
            loading={busy === resolution}
            disabled={note.trim().length < 5}
            onClick={() => void act(resolution, () => api("/api/admin", { method: "POST", body: { action: "resolve_dispute", taskId, resolution, note } }))}
          >
            {resolution === "resolved_provider" ? "Pay provider" : resolution === "resolved_requester" ? "Refund requester" : "Split 50/50"}
          </Button>
        ))}
      </div>
    </Card>
  );
}

function EditModal({ open, onClose, detail, act, busy }: { open: boolean; onClose: () => void; detail: TaskDetail; act: Action; busy: string | null }) {
  const { task } = detail;
  const [title, setTitle] = useState(task.title);
  const [brief, setBrief] = useState(task.brief);
  const [deliverables, setDeliverables] = useState(task.deliverables);
  const [budget, setBudget] = useState(task.budgetTokens);

  return (
    <Modal open={open} onClose={onClose} title="Edit the brief">
      <div className="space-y-3">
        <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Brief"><Textarea rows={7} value={brief} onChange={(e) => setBrief(e.target.value)} /></Field>
        <Field label="Deliverables"><Textarea rows={3} value={deliverables} onChange={(e) => setDeliverables(e.target.value)} /></Field>
        <Field label="Budget (tokens)" hint="Increasing the budget moves more tokens into escrow."><Input type="number" min={config.minTaskTokens} value={budget} onChange={(e) => setBudget(Number(e.target.value))} /></Field>
      </div>
      <Button
        className="mt-4 w-full"
        loading={busy === "edit"}
        onClick={() =>
          void act("edit", async () => {
            await api(`/api/tasks/${task.id}`, { method: "PATCH", body: { title, brief, deliverables, budgetTokens: Number(budget) } });
            onClose();
          })
        }
      >
        Save changes
      </Button>
      <p className="mt-2 text-center text-xs text-zinc-600">Editing is only possible before a provider is assigned.</p>
    </Modal>
  );
}