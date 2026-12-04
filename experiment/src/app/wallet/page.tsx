"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDownLeft, ArrowUpRight, Banknote, Coins, CreditCard, Landmark, Lock, ShieldCheck, Sparkles, Wallet } from "lucide-react";
import { Alert, Badge, Button, Card, Empty, Field, Input, Select, Skeleton, Stat, Tabs, TokenAmount } from "@/components/ui";
import { useSession } from "@/components/session";
import { api, errorMessage, fieldErrors } from "@/lib/client";
import { fmtDate, fmtTokens, fmtUsd, fmtUsdCents, ledgerLabel, timeAgo } from "@/lib/format";
import type { TokenPack } from "@/lib/config";
import type { LedgerEntry, Payout, Purchase, WalletSummary } from "@/types";

interface WalletData {
  wallet: WalletSummary;
  ledger: LedgerEntry[];
  purchases: Purchase[];
  payouts: Payout[];
  packs: TokenPack[];
  paymentsMode: "stripe" | "sandbox";
  payoutAccount: string | null;
  minPayoutTokens: number;
  tokenCents: number;
}

const FLOW_META: Record<string, { label: string; className: string }> = {
  pending: { label: "Pending", className: "bg-gold-glow/12 text-gold-glow border-gold-glow/30" },
  paid: { label: "Paid", className: "bg-mint-glow/12 text-mint-glow border-mint-glow/30" },
  failed: { label: "Failed", className: "bg-rose-glow/12 text-rose-glow border-rose-glow/30" },
  refunded: { label: "Refunded", className: "bg-white/6 text-zinc-400 border-white/12" },
  requested: { label: "Requested", className: "bg-gold-glow/12 text-gold-glow border-gold-glow/30" },
  processing: { label: "Processing", className: "bg-brand-500/15 text-brand-300 border-brand-400/35" },
  rejected: { label: "Rejected", className: "bg-rose-glow/12 text-rose-glow border-rose-glow/30" },
};

function FlowBadge({ status }: { status: string }) {
  const meta = FLOW_META[status] ?? { label: status, className: "bg-white/6 text-zinc-400 border-white/12" };
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[0.7rem] font-semibold ${meta.className}`}>
      {meta.label}
    </span>
  );
}

function ContextAlerts() {
  const params = useSearchParams();
  const purchased = params.get("purchased");
  const connected = params.get("connected");
  const cancelled = params.get("cancelled");
  const connectRefresh = params.get("connect");
  if (!purchased && !connected && !cancelled && !connectRefresh) return null;
  return (
    <div className="space-y-3">
      {purchased ? (
        <Alert kind="success">
          Purchase received. Tokens are credited as soon as the payment settles, usually within seconds.
        </Alert>
      ) : null}
      {connected ? (
        <Alert kind="success">
          Payout account connected. You can now cash out with Stripe Connect.
        </Alert>
      ) : null}
      {cancelled ? (
        <Alert kind="info">Checkout cancelled. Nothing was charged and your balance is unchanged.</Alert>
      ) : null}
      {connectRefresh === "refresh" ? (
        <Alert kind="info">Stripe onboarding was interrupted. Press Connect payout account to pick up where you left off.</Alert>
      ) : null}
    </div>
  );
}

function LedgerTable({ entries }: { entries: LedgerEntry[] }) {
  if (!entries.length) {
    return <Empty title="No activity yet" body="Purchases, escrow movements and compute charges will appear here." />;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead>
          <tr className="border-b border-white/8 text-[0.7rem] uppercase tracking-wider text-zinc-500">
            <th className="px-3 py-2.5 font-semibold">Date</th>
            <th className="px-3 py-2.5 font-semibold">Entry</th>
            <th className="px-3 py-2.5 font-semibold">Account</th>
            <th className="px-3 py-2.5 text-right font-semibold">Amount</th>
            <th className="px-3 py-2.5 font-semibold">Memo</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id} className="border-b border-white/5 last:border-0 hover:bg-white/[0.02]">
              <td className="whitespace-nowrap px-3 py-2.5 text-zinc-400 tabular-nums">{fmtDate(entry.createdAt)}</td>
              <td className="px-3 py-2.5 font-medium text-zinc-200">{ledgerLabel(entry.kind ?? "")}</td>
              <td className="px-3 py-2.5">
                <Badge className={entry.account === "escrow" ? "border-gold-glow/30 text-gold-glow" : ""}>
                  {entry.account === "escrow" ? "Escrow" : "Wallet"}
                </Badge>
              </td>
              <td className={`whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums ${entry.amount >= 0 ? "text-mint-glow" : "text-rose-glow"}`}>
                {entry.amount >= 0 ? "+" : "-"}{fmtTokens(Math.abs(entry.amount))}
              </td>
              <td className="max-w-[260px] truncate px-3 py-2.5 text-zinc-500">{entry.memo ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PurchasesTable({ purchases }: { purchases: Purchase[] }) {
  if (!purchases.length) {
    return <Empty title="No purchases yet" body="Buy a token pack above to fund your first brief." />;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead>
          <tr className="border-b border-white/8 text-[0.7rem] uppercase tracking-wider text-zinc-500">
            <th className="px-3 py-2.5 font-semibold">Tokens</th>
            <th className="px-3 py-2.5 font-semibold">Amount</th>
            <th className="px-3 py-2.5 font-semibold">Status</th>
            <th className="px-3 py-2.5 font-semibold">Date</th>
          </tr>
        </thead>
        <tbody>
          {purchases.map((purchase) => (
            <tr key={purchase.id} className="border-b border-white/5 last:border-0 hover:bg-white/[0.02]">
              <td className="px-3 py-2.5 font-semibold text-gold-glow tabular-nums">{fmtTokens(purchase.tokens)}</td>
              <td className="px-3 py-2.5 text-zinc-200 tabular-nums">{fmtUsdCents(purchase.amountCents)}</td>
              <td className="px-3 py-2.5"><FlowBadge status={purchase.status} /></td>
              <td className="whitespace-nowrap px-3 py-2.5 text-zinc-400 tabular-nums">{fmtDate(purchase.paidAt ?? purchase.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PayoutsTable({ payouts }: { payouts: Payout[] }) {
  if (!payouts.length) {
    return <Empty title="No cash outs yet" body="Earnings you withdraw will be tracked here from request to settlement." />;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead>
          <tr className="border-b border-white/8 text-[0.7rem] uppercase tracking-wider text-zinc-500">
            <th className="px-3 py-2.5 font-semibold">Tokens</th>
            <th className="px-3 py-2.5 font-semibold">USD</th>
            <th className="px-3 py-2.5 font-semibold">Method</th>
            <th className="px-3 py-2.5 font-semibold">Status</th>
            <th className="px-3 py-2.5 font-semibold">Requested</th>
          </tr>
        </thead>
        <tbody>
          {payouts.map((payout) => (
            <tr key={payout.id} className="border-b border-white/5 last:border-0 hover:bg-white/[0.02]">
              <td className="px-3 py-2.5 font-semibold text-gold-glow tabular-nums">{fmtTokens(payout.tokens)}</td>
              <td className="px-3 py-2.5 text-zinc-200 tabular-nums">{fmtUsdCents(payout.amountCents)}</td>
              <td className="px-3 py-2.5 text-zinc-400">{payout.method === "stripe_connect" ? "Stripe Connect" : "Manual"}</td>
              <td className="px-3 py-2.5"><FlowBadge status={payout.status} /></td>
              <td className="whitespace-nowrap px-3 py-2.5 text-zinc-400 tabular-nums">{fmtDate(payout.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function WalletInner() {
  const { user, loading: sessionLoading, refresh } = useSession();
  const [data, setData] = useState<WalletData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState("activity");
  const [selectedPack, setSelectedPack] = useState("");
  const [buying, setBuying] = useState(false);
  const [buyError, setBuyError] = useState("");
  const [payoutTokens, setPayoutTokens] = useState("");
  const [payoutMethod, setPayoutMethod] = useState<"manual" | "stripe_connect">("manual");
  const [destination, setDestination] = useState("");
  const [payoutBusy, setPayoutBusy] = useState(false);
  const [payoutError, setPayoutError] = useState("");
  const [payoutFields, setPayoutFields] = useState<Record<string, string>>({});
  const [payoutSuccess, setPayoutSuccess] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState("");

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const result = await api<WalletData>("/api/wallet");
      setData(result);
      setSelectedPack((current) => current || result.packs[0]?.id || "");
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  if (sessionLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-52 w-full" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <Empty
        title="Sign in to view your wallet"
        body="Your token balance, purchases and cash outs are tied to your TokenForge account."
        action={<Button href="/login">Sign in</Button>}
      />
    );
  }

  if (loadError && !data) {
    return (
      <div className="space-y-4">
        <Alert kind="error">{loadError}</Alert>
        <Button variant="ghost" onClick={() => void load()}>Try again</Button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-52 w-full" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      </div>
    );
  }

  const { wallet } = data;
  const minPayout = data.minPayoutTokens;
  const amount = Number(payoutTokens);
  const amountValid = Number.isInteger(amount) && amount >= data.minPayoutTokens && amount <= wallet.available;

  async function buy() {
    if (!selectedPack) return;
    setBuying(true);
    setBuyError("");
    try {
      const result = await api<{ url: string; purchaseId: string; mode: "stripe" | "sandbox" }>("/api/checkout", {
        method: "POST",
        body: { packId: selectedPack },
      });
      window.location.href = result.url;
    } catch (e) {
      setBuyError(errorMessage(e));
      setBuying(false);
    }
  }

  async function connectPayout() {
    setConnecting(true);
    setConnectError("");
    try {
      const result = await api<{ url: string; mode: "stripe" | "sandbox" }>("/api/connect", { method: "POST" });
      window.location.href = result.url;
    } catch (e) {
      setConnectError(errorMessage(e));
      setConnecting(false);
    }
  }

  async function requestPayout() {
    setPayoutError("");
    setPayoutFields({});
    setPayoutSuccess("");
    if (!Number.isInteger(amount) || amount < minPayout) {
      setPayoutFields({ tokens: `Enter at least ${fmtTokens(minPayout)} tokens` });
      return;
    }
    if (amount > wallet.available) {
      setPayoutFields({ tokens: `You can cash out at most ${fmtTokens(wallet.available)} tokens` });
      return;
    }
    setPayoutBusy(true);
    try {
      await api<{ payout: Payout }>("/api/payouts", {
        method: "POST",
        body: { tokens: amount, method: payoutMethod, destination: destination.trim() },
      });
      setPayoutTokens("");
      setDestination("");
      setPayoutSuccess(`Cash out requested for ${fmtTokens(amount)} tokens (${fmtUsd(amount)}). Track its status in the Payouts tab.`);
      await Promise.all([load(), refresh()]);
    } catch (e) {
      setPayoutError(errorMessage(e));
      setPayoutFields(fieldErrors(e));
    } finally {
      setPayoutBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-bold uppercase tracking-[0.18em] text-brand-300">Wallet</p>
          <h1 className="text-3xl font-bold tracking-tight text-white">Your token balance</h1>
          <p className="mt-1 text-sm text-zinc-400">Fund briefs, track escrow and cash out your earnings. 1 token = $0.01.</p>
        </div>
        <Badge><ShieldCheck className="h-3.5 w-3.5 text-mint-glow" /> Escrow protected</Badge>
      </div>

      <Suspense fallback={null}>
        <ContextAlerts />
      </Suspense>

      <Card className="relative overflow-hidden p-6 sm:p-8">
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-brand-500/15 via-transparent to-cyan-glow/10" aria-hidden />
        <div className="relative grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <p className="flex items-center gap-2 text-[0.7rem] font-semibold uppercase tracking-wider text-zinc-500">
              <Wallet className="h-4 w-4 text-brand-300" /> Available to spend
            </p>
            <div className="mt-3">
              <TokenAmount tokens={wallet.available} size="lg" />
            </div>
            <p className="mt-2 text-sm text-zinc-400 tabular-nums">{fmtUsd(wallet.available)} USD equivalent</p>
            <div className="mt-5 flex items-center gap-2 rounded-xl border border-gold-glow/20 bg-gold-glow/5 px-3.5 py-2.5 text-sm">
              <Lock className="h-4 w-4 shrink-0 text-gold-glow" />
              <span className="text-zinc-300">
                <span className="font-semibold text-gold-glow tabular-nums">{fmtTokens(wallet.held)}</span> tokens held in escrow for active jobs
              </span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Lifetime earned" value={fmtTokens(wallet.lifetimeEarned)} sub={fmtUsd(wallet.lifetimeEarned)} accent="mint" />
            <Stat label="Lifetime spent" value={fmtTokens(wallet.lifetimeSpent)} sub={fmtUsd(wallet.lifetimeSpent)} accent="cyan" />
            <Stat label="Purchased" value={fmtTokens(wallet.lifetimePurchased)} sub={fmtUsd(wallet.lifetimePurchased)} accent="gold" />
            <Stat label="Withdrawn" value={fmtTokens(wallet.lifetimeWithdrawn)} sub={fmtUsd(wallet.lifetimeWithdrawn)} accent="brand" />
          </div>
        </div>
      </Card>

      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Coins className="h-5 w-5 text-gold-glow" />
          <h2 className="text-xl font-bold text-white">Buy tokens</h2>
        </div>
        {data.paymentsMode === "sandbox" ? (
          <Alert kind="info">
            Sandbox mode: no real card is charged. Pick a pack and tokens are credited to your balance instantly so you can test the full flow.
          </Alert>
        ) : (
          <Alert kind="info">Checkout is handled by Stripe. Your card details never touch TokenForge servers.</Alert>
        )}
        {buyError ? <Alert kind="error">{buyError}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {data.packs.map((pack) => {
            const selected = selectedPack === pack.id;
            return (
              <button
                key={pack.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setSelectedPack(pack.id)}
                className={`tf-card tf-card-hover relative p-5 text-left transition ${selected ? "border-brand-400/70 shadow-[0_14px_44px_-20px_rgba(109,92,255,0.9)]" : ""}`}
              >
                {selected ? (
                  <span className="absolute right-3 top-3 rounded-full bg-brand-500 px-2 py-0.5 text-[0.65rem] font-bold uppercase tracking-wide text-white">
                    Selected
                  </span>
                ) : null}
                <p className="text-sm font-bold uppercase tracking-wider text-brand-300">{pack.name}</p>
                <p className="mt-2 text-2xl font-bold text-gold-glow tabular-nums">{fmtTokens(pack.tokens)}</p>
                {pack.bonus > 0 ? (
                  <p className="mt-0.5 text-xs font-semibold text-mint-glow tabular-nums">+{fmtTokens(pack.bonus)} bonus tokens</p>
                ) : (
                  <p className="mt-0.5 text-xs text-zinc-500">No bonus</p>
                )}
                <p className="mt-3 text-lg font-bold text-white tabular-nums">{fmtUsdCents(pack.priceCents)}</p>
                <p className="mt-1 text-xs leading-relaxed text-zinc-500">{pack.blurb}</p>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="lg" loading={buying} disabled={!selectedPack} onClick={() => void buy()}>
            <CreditCard className="h-4 w-4" />
            {data.paymentsMode === "sandbox" ? "Buy in sandbox" : "Buy with Stripe"}
          </Button>
          {selectedPack ? (
            <span className="text-sm text-zinc-500">
              {(() => {
                const pack = data.packs.find((p) => p.id === selectedPack);
                return pack ? `${fmtTokens(pack.tokens + pack.bonus)} tokens total for ${fmtUsdCents(pack.priceCents)}` : "";
              })()}
            </span>
          ) : null}
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Banknote className="h-5 w-5 text-mint-glow" />
          <h2 className="text-xl font-bold text-white">Cash out</h2>
        </div>
        <Card className="p-5 sm:p-6">
          <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
            <div className="space-y-4">
              {payoutSuccess ? <Alert kind="success">{payoutSuccess}</Alert> : null}
              {payoutError ? <Alert kind="error">{payoutError}</Alert> : null}
              {connectError ? <Alert kind="error">{connectError}</Alert> : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Tokens to withdraw"
                  required
                  error={payoutFields.tokens}
                  hint={`Minimum ${fmtTokens(data.minPayoutTokens)} tokens. Available: ${fmtTokens(wallet.available)}.`}
                >
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={data.minPayoutTokens}
                    max={wallet.available}
                    step={1}
                    value={payoutTokens}
                    onChange={(e) => setPayoutTokens(e.target.value)}
                    placeholder={String(data.minPayoutTokens)}
                  />
                </Field>
                <Field label="Payout method" hint={payoutMethod === "manual" ? "Reviewed and sent by our team." : "Sent to your connected Stripe account."}>
                  <Select value={payoutMethod} onChange={(e) => setPayoutMethod(e.target.value as "manual" | "stripe_connect")}>
                    <option value="manual">Manual transfer</option>
                    <option value="stripe_connect">Stripe Connect</option>
                  </Select>
                </Field>
              </div>
              {payoutMethod === "manual" ? (
                <Field label="Destination (optional)" error={payoutFields.destination} hint="For example a PayPal email or bank reference. Leave blank to arrange details with support.">
                  <Input
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                    maxLength={200}
                    placeholder="payouts@yourstudio.com"
                  />
                </Field>
              ) : null}
              <div className="flex flex-wrap items-center gap-3">
                <Button loading={payoutBusy} disabled={!amountValid || (payoutMethod === "stripe_connect" && !data.payoutAccount)} onClick={() => void requestPayout()}>
                  <ArrowUpRight className="h-4 w-4" /> Request cash out
                </Button>
                {payoutTokens && amountValid ? (
                  <span className="text-sm text-zinc-400 tabular-nums">You receive {fmtUsd(amount)}</span>
                ) : null}
              </div>
            </div>
            <div className="rounded-xl border border-white/8 bg-white/[0.02] p-4">
              <p className="flex items-center gap-2 text-sm font-semibold text-zinc-200">
                <Landmark className="h-4 w-4 text-brand-300" /> Payout account
              </p>
              {data.payoutAccount ? (
                <p className="mt-2 text-sm text-mint-glow">Stripe account connected. Stripe Connect payouts are enabled.</p>
              ) : (
                <>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-500">
                    Connect a Stripe account to receive automated payouts. Manual transfers work without it.
                  </p>
                  <Button variant="outline" className="mt-3 w-full" loading={connecting} onClick={() => void connectPayout()}>
                    Connect payout account
                  </Button>
                </>
              )}
              <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-zinc-500">
                <ArrowDownLeft className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mint-glow" />
                Escrowed tokens become withdrawable once a job is approved and released.
              </p>
            </div>
          </div>
        </Card>
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-cyan-glow" />
            <h2 className="text-xl font-bold text-white">History</h2>
          </div>
          <Tabs
            tabs={[
              { id: "activity", label: "Activity", count: data.ledger.length },
              { id: "purchases", label: "Purchases", count: data.purchases.length },
              { id: "payouts", label: "Payouts", count: data.payouts.length },
            ]}
            active={tab}
            onChange={setTab}
          />
        </div>
        <Card className="p-2 sm:p-3">
          {tab === "activity" ? <LedgerTable entries={data.ledger} /> : null}
          {tab === "purchases" ? <PurchasesTable purchases={data.purchases} /> : null}
          {tab === "payouts" ? <PayoutsTable payouts={data.payouts} /> : null}
        </Card>
        {data.ledger.length ? (
          <p className="text-xs text-zinc-600">Most recent entry {timeAgo(data.ledger[0].createdAt)}.</p>
        ) : null}
      </section>
    </div>
  );
}

export default function WalletPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <WalletInner />
    </Suspense>
  );
}