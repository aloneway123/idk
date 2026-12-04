import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowRight,
  Banknote,
  ChevronDown,
  Coins,
  Cpu,
  FileText,
  Gavel,
  KeyRound,
  Lock,
  Plug,
  RefreshCw,
  Rocket,
  Scale,
  ShieldCheck,
  Star,
  Timer,
  Undo2,
} from "lucide-react";
import { Badge, Button, Card, SectionHeading, TokenAmount } from "@/components/ui";
import { config, MODELS, platformFee, providerName, usd } from "@/lib/config";
import { fmtTokens, ledgerLabel } from "@/lib/format";

export const metadata: Metadata = {
  title: "How it works",
  description:
    "How TokenForge escrows tokens, meters AI compute, charges fees and resolves disputes. The full lifecycle of a job, for requesters and providers.",
};

const FEE_PCT = config.platformFeeBps / 100;
const MARGIN_PCT = config.computeMarginBps / 100;

const REQUESTER_STEPS = [
  { title: "Post a brief", body: `Describe the work, the deliverables and the category. Set a budget between ${fmtTokens(config.minTaskTokens)} and ${fmtTokens(config.maxTaskTokens)} tokens, a deadline and a revision limit.` },
  { title: "Escrow locks the budget", body: "The full budget moves from your wallet into a per-task escrow account the moment you post. Providers can see the money is real before they bid." },
  { title: "Bids arrive", body: "Providers bid at or below your budget with a pitch and an ETA. You can message bidders before choosing." },
  { title: "Accept a bid", body: "Accepting a lower bid instantly returns the unused difference to your wallet. The accepted amount stays locked until the job settles." },
  { title: "Review the delivery", body: `The provider delivers versioned output. Request changes up to the revision limit you set (default 2, maximum 5), or open a dispute if things go wrong.` },
  { title: "Approve and rate", body: "Approving releases escrow to the provider and lets you leave a 1 to 5 star review that appears on their public profile." },
  { title: "Tokens settle", body: `The provider receives the escrow minus the ${FEE_PCT}% platform fee. If you never review, escrow auto-releases after ${config.autoReleaseDays} days so providers are not left waiting.` },
];

const PROVIDER_STEPS = [
  { title: "Connect your AI account", body: "Bring your own key (BYOK) from OpenAI, Anthropic, Google, OpenRouter or any OpenAI-compatible endpoint. Keys are sealed with AES-256-GCM and never shown again." },
  { title: "Bid on work", body: "Browse open briefs and bid any amount from 10 tokens up to the budget. Your pitch, price and ETA are what win the job." },
  { title: "Run compute", body: "Run the model directly from the task page using your connected account. On platform-compute jobs, TokenForge runs the model and meters the cost from escrow." },
  { title: "Deliver", body: "Submit a summary, the full deliverable and artifact links. Each submission is versioned, and revisions create new versions." },
  { title: "Get paid", body: `On approval (or auto-release after ${config.autoReleaseDays} days) the escrow lands in your wallet minus the ${FEE_PCT}% fee.` },
  { title: "Cash out", body: `Withdraw from ${fmtTokens(config.minPayoutTokens)} tokens at 1 token = $0.01, by manual transfer or Stripe Connect where configured.` },
];

const ESCROW_MOVES = [
  { stage: "You post a task", kind: "escrow_hold", effect: "Full budget moves wallet to escrow." },
  { stage: "You accept a lower bid", kind: "escrow_adjust", effect: "The unused difference returns escrow to wallet." },
  { stage: "You edit the budget while open", kind: "escrow_adjust", effect: "Escrow is topped up or trimmed to the new budget." },
  { stage: "Platform compute runs", kind: "compute_charge", effect: `Metered model cost plus ${MARGIN_PCT}% margin moves escrow to platform compute.` },
  { stage: "Delivery approved or auto-released", kind: "escrow_release", effect: `Escrow pays the provider, minus the ${FEE_PCT}% platform fee.` },
  { stage: "You cancel while still open", kind: "escrow_refund", effect: "The entire escrow returns to your wallet. No fee." },
  { stage: "Dispute resolved for the requester", kind: "escrow_refund", effect: "The entire escrow returns to the requester. No fee." },
];

const FAQ = [
  {
    q: "What exactly is a token?",
    a: `A token is the unit of account on TokenForge, fixed at $0.01 (100 tokens = $1.00). You buy token packs, escrow them on jobs, earn them by delivering, and cash them out at the same rate. There is no floating exchange rate and no hidden conversion.`,
  },
  {
    q: "Do providers need their own AI subscription?",
    a: "For BYOK jobs, yes: you connect your own OpenAI, Anthropic, Google or OpenRouter key, or any OpenAI-compatible endpoint, and your provider bills you directly for usage. TokenForge never marks up BYOK compute. For platform-compute jobs, TokenForge runs the model and deducts the metered cost plus a 25% margin from escrow.",
  },
  {
    q: "What happens if I post a task and never review the delivery?",
    a: `Deliveries auto-release after ${config.autoReleaseDays} days without requester action. The provider is paid the escrow minus the ${FEE_PCT}% fee, exactly as if you had approved. Review promptly if you want changes: once escrow releases, the job is settled.`,
  },
  {
    q: "Can I get my tokens back?",
    a: "Yes, in three situations. Cancelling a task while it is still open refunds the full escrow. Accepting a bid below budget instantly returns the difference. And if a dispute is resolved in your favor, the full escrow comes back with no fee. Once a delivery is approved or auto-released, payment is final.",
  },
  {
    q: "How do revisions work?",
    a: `Requesters set a revision limit when posting (0 to 5, default 2). Each request for changes consumes one revision and sends the task back to the provider with your note. When the limit is reached you must approve or open a dispute; the provider cannot be asked for endless free rounds.`,
  },
  {
    q: "Who can open a dispute, and when?",
    a: "Either party, but only while the task is assigned, delivered or in revision. Open tasks are cancelled instead, and completed jobs are already settled. An admin reviews the brief, deliveries, messages and compute runs, then resolves for the provider, for the requester, or splits the escrow 50/50.",
  },
  {
    q: "When can I cash out my earnings?",
    a: `As soon as your available balance reaches ${fmtTokens(config.minPayoutTokens)} tokens ($10.00). Request a payout from the wallet page: manual transfers are settled by the TokenForge team, and Stripe Connect transfers run automatically where Stripe is configured. Rejected payouts return the tokens to your wallet.`,
  },
  {
    q: "Is my API key safe?",
    a: "Keys are encrypted server-side with AES-256-GCM before they touch the database. Only the last 4 characters and a short fingerprint are ever returned to your browser, and the plaintext is decrypted only in server memory at run time. See the security model for the full detail.",
  },
];

export default function HowItWorksPage() {
  const exampleBudget = 1000;
  const exampleFee = platformFee(exampleBudget);
  const exampleNet = exampleBudget - exampleFee;

  return (
    <div className="space-y-16">
      <section className="tf-grid-bg relative rounded-2xl px-2 py-10 text-center sm:py-14">
        <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-brand-300">How TokenForge works</p>
        <h1 className="mx-auto max-w-3xl text-3xl font-bold tracking-tight sm:text-5xl">
          <span className="tf-gradient-text">Post work. Escrow tokens. Deliver with any AI.</span>
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-[0.95rem] leading-relaxed text-zinc-400">
          TokenForge is a two-sided marketplace for creative AI work. Requesters post briefs and lock the budget in
          escrow. Providers connect their own Claude, ChatGPT, Gemini or OpenRouter accounts, do the work, and get paid
          in tokens that cash out at 1 token = $0.01.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <Button href="/tasks/new">
            Post a brief
            <ArrowRight className="h-4 w-4" />
          </Button>
          <Button variant="ghost" href="/marketplace">
            Browse open work
          </Button>
        </div>
      </section>

      <section aria-labelledby="two-sides" className="grid gap-4 md:grid-cols-2">
        <Card className="p-6">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-500/15 text-brand-300">
            <FileText className="h-5 w-5" aria-hidden />
          </span>
          <h2 id="two-sides" className="mt-4 text-lg font-bold text-white">
            For requesters
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">
            You need video prompts, scene concepts, product workflows, copy, research or annotation done well. Post a
            brief with a token budget, compare bids from real providers with public track records, and pay only when
            the delivery is approved. Your budget sits in escrow the whole time, so providers know the job is funded
            and you know the money cannot run away.
          </p>
          <ul className="mt-4 space-y-2 text-sm text-zinc-300">
            <li className="flex items-start gap-2"><Lock className="mt-0.5 h-4 w-4 shrink-0 text-mint-glow" aria-hidden />Budget escrowed at posting, refunded if you cancel before assignment.</li>
            <li className="flex items-start gap-2"><RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-mint-glow" aria-hidden />Revisions bounded by the limit you set, disputes handled by a human admin.</li>
            <li className="flex items-start gap-2"><Star className="mt-0.5 h-4 w-4 shrink-0 text-mint-glow" aria-hidden />Rate every delivery; ratings build the public reputation you can check before hiring.</li>
          </ul>
        </Card>
        <Card className="p-6">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-cyan-glow/15 text-cyan-glow">
            <Plug className="h-5 w-5" aria-hidden />
          </span>
          <h2 className="mt-4 text-lg font-bold text-white">For providers</h2>
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">
            You are good at getting production-quality output from AI models. Connect your own API key (BYOK), bid on
            funded briefs, run compute from the task page, and deliver versioned work. Your AI subscription is your
            cost of goods; TokenForge takes a flat {FEE_PCT}% of the released escrow and nothing else on BYOK jobs.
          </p>
          <ul className="mt-4 space-y-2 text-sm text-zinc-300">
            <li className="flex items-start gap-2"><KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-cyan-glow" aria-hidden />Keys sealed with AES-256-GCM; only the last 4 characters ever leave the server.</li>
            <li className="flex items-start gap-2"><Coins className="mt-0.5 h-4 w-4 shrink-0 text-cyan-glow" aria-hidden />Escrow is locked before you start, and auto-releases after {config.autoReleaseDays} days if the requester goes quiet.</li>
            <li className="flex items-start gap-2"><Banknote className="mt-0.5 h-4 w-4 shrink-0 text-cyan-glow" aria-hidden />Cash out from {fmtTokens(config.minPayoutTokens)} tokens at a fixed $0.01 per token.</li>
          </ul>
        </Card>
      </section>

      <section aria-labelledby="steps" className="space-y-6">
        <SectionHeading
          eyebrow="Step by step"
          title="The lifecycle of a job"
          body="Every task follows the same state machine: open, assigned, delivered, revision, completed, disputed, cancelled or refunded. Here is what each side does along the way."
        />
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-6">
            <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-brand-300">
              <Rocket className="h-4 w-4" aria-hidden />
              Requester path
            </h3>
            <ol className="mt-4 space-y-4">
              {REQUESTER_STEPS.map((step, index) => (
                <li key={step.title} className="flex gap-3">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-brand-400/40 bg-brand-500/15 text-xs font-bold text-brand-300">
                    {index + 1}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-zinc-100">{step.title}</p>
                    <p className="mt-0.5 text-sm leading-relaxed text-zinc-500">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Card>
          <Card className="p-6">
            <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-cyan-glow">
              <Cpu className="h-4 w-4" aria-hidden />
              Provider path
            </h3>
            <ol className="mt-4 space-y-4">
              {PROVIDER_STEPS.map((step, index) => (
                <li key={step.title} className="flex gap-3">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-cyan-glow/40 bg-cyan-glow/12 text-xs font-bold text-cyan-glow">
                    {index + 1}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-zinc-100">{step.title}</p>
                    <p className="mt-0.5 text-sm leading-relaxed text-zinc-500">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </section>

      <section id="escrow" aria-labelledby="escrow-heading" className="scroll-mt-24 space-y-6">
        <SectionHeading
          eyebrow="Escrow"
          title="Where your tokens sit at every stage"
          body={`Escrow is a real double-entry ledger account per task, not a promise. Every movement is a balanced transaction that must sum to zero, and the whole ledger is integrity-checked continuously. The platform fee is ${FEE_PCT}% (config ${config.platformFeeBps} basis points) and applies only when escrow is released to a provider.`}
        />
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-white/8 text-[0.7rem] uppercase tracking-wider text-zinc-500">
                <th className="px-4 py-3 font-semibold">Stage</th>
                <th className="px-4 py-3 font-semibold">Ledger entry</th>
                <th className="px-4 py-3 font-semibold">Token movement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6">
              {ESCROW_MOVES.map((move) => (
                <tr key={move.stage}>
                  <td className="px-4 py-3 font-semibold text-zinc-200">{move.stage}</td>
                  <td className="px-4 py-3">
                    <Badge className="border-brand-400/30 bg-brand-500/10 font-mono text-brand-300">{ledgerLabel(move.kind)}</Badge>
                  </td>
                  <td className="px-4 py-3 text-zinc-400">{move.effect}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <div className="grid gap-4 md:grid-cols-3">
          <Card className="p-5">
            <Timer className="h-5 w-5 text-gold-glow" aria-hidden />
            <h3 className="mt-3 text-sm font-bold text-white">Auto-release after {config.autoReleaseDays} days</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-zinc-500">
              A delivered task that sits untouched for {config.autoReleaseDays} days is approved automatically by the
              scheduled job, with the same {FEE_PCT}% fee. Silence never strands a provider&apos;s payout.
            </p>
          </Card>
          <Card className="p-5">
            <RefreshCw className="h-5 w-5 text-brand-300" aria-hidden />
            <h3 className="mt-3 text-sm font-bold text-white">Bounded revisions</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-zinc-500">
              Each task carries a maxRevisions limit (0 to 5, default 2) chosen at posting. Once the limit is reached,
              the requester must approve or dispute. No infinite revision loops.
            </p>
          </Card>
          <Card className="p-5">
            <Undo2 className="h-5 w-5 text-mint-glow" aria-hidden />
            <h3 className="mt-3 text-sm font-bold text-white">Lower bids refund the difference</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-zinc-500">
              Post a 1,000 token budget, accept a 700 token bid, and 300 tokens return to your wallet in the same
              transaction that assigns the job. You never overpay for accepted work.
            </p>
          </Card>
        </div>

        <div className="space-y-4">
          <h3 className="flex items-center gap-2 text-lg font-bold text-white">
            <Gavel className="h-5 w-5 text-rose-glow" aria-hidden />
            Disputes
          </h3>
          <p className="max-w-3xl text-sm leading-relaxed text-zinc-400">
            Either party can open a dispute while the task is assigned, delivered or in revision. The escrow freezes,
            both sides are notified, and every admin is alerted. An admin reviews the brief, deliveries, messages and
            compute runs, then picks one of three outcomes. The resolution note is shared with both parties and written
            to the audit log.
          </p>
          <Card className="overflow-x-auto p-0">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/8 text-[0.7rem] uppercase tracking-wider text-zinc-500">
                  <th className="px-4 py-3 font-semibold">Resolution</th>
                  <th className="px-4 py-3 font-semibold">Provider receives</th>
                  <th className="px-4 py-3 font-semibold">Requester receives</th>
                  <th className="px-4 py-3 font-semibold">Platform fee</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6">
                <tr>
                  <td className="px-4 py-3 font-semibold text-zinc-200">For the provider</td>
                  <td className="px-4 py-3 text-zinc-400">Full escrow minus {FEE_PCT}%</td>
                  <td className="px-4 py-3 text-zinc-400">Nothing</td>
                  <td className="px-4 py-3 text-zinc-400">{FEE_PCT}% of escrow</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-zinc-200">For the requester</td>
                  <td className="px-4 py-3 text-zinc-400">Nothing</td>
                  <td className="px-4 py-3 text-zinc-400">Full escrow refund</td>
                  <td className="px-4 py-3 text-zinc-400">None</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-zinc-200">50/50 split</td>
                  <td className="px-4 py-3 text-zinc-400">Half minus {FEE_PCT}% of that half</td>
                  <td className="px-4 py-3 text-zinc-400">The other half, in full</td>
                  <td className="px-4 py-3 text-zinc-400">{FEE_PCT}% of the provider half only</td>
                </tr>
              </tbody>
            </table>
          </Card>
        </div>
      </section>

      <section id="compute" aria-labelledby="compute-heading" className="scroll-mt-24 space-y-6">
        <SectionHeading
          eyebrow="Compute modes"
          title="BYOK or platform compute"
          body="Every task declares how the AI work gets run. The mode is visible on the listing before anyone bids, so costs are never a surprise."
        />
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">BYOK (bring your own key)</h3>
              <Badge className="border-mint-glow/30 bg-mint-glow/12 text-mint-glow">Default</Badge>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">
              The provider runs the model through their own connected account. The AI provider bills them directly at
              whatever rate they have. TokenForge charges nothing for compute: the provider keeps the full payout
              minus the {FEE_PCT}% platform fee.
            </p>
          </Card>
          <Card className="p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Platform compute</h3>
              <Badge className="border-cyan-glow/30 bg-cyan-glow/12 text-cyan-glow">Metered</Badge>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">
              TokenForge runs the model with platform keys. Each run meters real input and output tokens, converts
              them at the model prices below, adds a {MARGIN_PCT}% margin ({config.computeMarginBps} basis points), and
              deducts that cost from escrow before payout. If escrow cannot cover a run, the run is refused. Without
              platform keys configured, runs fall back to a clearly labeled sandbox draft at no charge.
            </p>
          </Card>
        </div>
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[680px] text-left text-sm">
            <caption className="px-4 pt-4 text-left text-xs text-zinc-500">
              Platform model prices, USD per million model tokens. Compute cost = usage at these rates, plus {MARGIN_PCT}% margin, charged in tokens at $0.01 each.
            </caption>
            <thead>
              <tr className="border-b border-white/8 text-[0.7rem] uppercase tracking-wider text-zinc-500">
                <th className="px-4 py-3 font-semibold">Model</th>
                <th className="px-4 py-3 font-semibold">Provider</th>
                <th className="px-4 py-3 font-semibold">Tier</th>
                <th className="px-4 py-3 font-semibold">Input / 1M</th>
                <th className="px-4 py-3 font-semibold">Output / 1M</th>
                <th className="px-4 py-3 font-semibold">Context</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6">
              {MODELS.map((model) => (
                <tr key={model.id}>
                  <td className="px-4 py-3 font-semibold text-zinc-100">{model.name}</td>
                  <td className="px-4 py-3 text-zinc-400">{providerName(model.provider)}</td>
                  <td className="px-4 py-3">
                    <Badge
                      className={
                        model.tier === "flagship"
                          ? "border-brand-400/40 bg-brand-500/15 text-brand-300"
                          : model.tier === "fast"
                            ? "border-mint-glow/30 bg-mint-glow/12 text-mint-glow"
                            : ""
                      }
                    >
                      {model.tier}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 tabular-nums text-zinc-300">${model.inputPerMillion.toFixed(2)}</td>
                  <td className="px-4 py-3 tabular-nums text-zinc-300">${model.outputPerMillion.toFixed(2)}</td>
                  <td className="px-4 py-3 tabular-nums text-zinc-500">{fmtTokens(model.context)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>

      <section id="fees" aria-labelledby="fees-heading" className="scroll-mt-24 space-y-6">
        <SectionHeading
          eyebrow="Fees"
          title={`One flat fee: ${FEE_PCT}% on release`}
          body="No listing fees, no subscription, no bid fees, no withdrawal fee. The platform earns only when work is successfully delivered and paid."
        />
        <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
          <Card className="overflow-x-auto p-0">
            <table className="w-full min-w-[480px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/8 text-[0.7rem] uppercase tracking-wider text-zinc-500">
                  <th className="px-4 py-3 font-semibold">Event</th>
                  <th className="px-4 py-3 font-semibold">Fee</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6">
                <tr><td className="px-4 py-3 text-zinc-300">Posting, bidding, messaging</td><td className="px-4 py-3 font-semibold text-mint-glow">Free</td></tr>
                <tr><td className="px-4 py-3 text-zinc-300">Escrow released to a provider (approval, auto-release or dispute award)</td><td className="px-4 py-3 font-semibold text-gold-glow">{FEE_PCT}% of the released amount</td></tr>
                <tr><td className="px-4 py-3 text-zinc-300">Platform compute runs</td><td className="px-4 py-3 font-semibold text-gold-glow">Metered model cost + {MARGIN_PCT}% margin</td></tr>
                <tr><td className="px-4 py-3 text-zinc-300">BYOK compute</td><td className="px-4 py-3 font-semibold text-mint-glow">Free (your AI provider bills you)</td></tr>
                <tr><td className="px-4 py-3 text-zinc-300">Refunds to requesters (cancel, lower bid, dispute refund)</td><td className="px-4 py-3 font-semibold text-mint-glow">No fee</td></tr>
                <tr><td className="px-4 py-3 text-zinc-300">Cashing out tokens</td><td className="px-4 py-3 font-semibold text-mint-glow">1 token = $0.01, no fee</td></tr>
              </tbody>
            </table>
          </Card>
          <Card className="p-6">
            <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-brand-300">
              <Scale className="h-4 w-4" aria-hidden />
              Worked example
            </h3>
            <p className="mt-2 text-sm text-zinc-500">A {fmtTokens(exampleBudget)} token job, delivered and approved:</p>
            <dl className="mt-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-sm text-zinc-400">Escrow released</dt>
                <dd><TokenAmount tokens={exampleBudget} size="sm" /></dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-sm text-zinc-400">Platform fee ({FEE_PCT}%)</dt>
                <dd className="text-sm font-bold tabular-nums text-rose-glow">-{fmtTokens(exampleFee)} tkn</dd>
              </div>
              <div className="tf-divider" />
              <div className="flex items-center justify-between gap-3">
                <dt className="text-sm font-semibold text-zinc-200">Provider receives</dt>
                <dd><TokenAmount tokens={exampleNet} size="sm" /></dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-sm text-zinc-400">Cash out value</dt>
                <dd className="text-sm font-bold tabular-nums text-mint-glow">{usd(exampleNet)}</dd>
              </div>
            </dl>
            <p className="mt-4 text-xs leading-relaxed text-zinc-600">
              On a platform-compute job, any metered compute charges are deducted from escrow first, and the {FEE_PCT}%
              fee applies to what remains at release.
            </p>
          </Card>
        </div>
      </section>

      <section aria-labelledby="faq-heading" className="space-y-6">
        <SectionHeading eyebrow="FAQ" title="Questions people actually ask" />
        <div className="mx-auto max-w-3xl space-y-2.5">
          {FAQ.map((item) => (
            <details key={item.q} className="group rounded-xl border border-white/8 bg-white/[0.03] px-4 py-3 transition open:border-brand-400/30 open:bg-brand-500/[0.06]">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-zinc-100 [&::-webkit-details-marker]:hidden">
                {item.q}
                <ChevronDown className="h-4 w-4 shrink-0 text-zinc-500 transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="tf-card relative overflow-hidden rounded-2xl p-8 text-center">
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-brand-500/12 via-transparent to-cyan-glow/10" aria-hidden />
        <ShieldCheck className="mx-auto h-8 w-8 text-mint-glow" aria-hidden />
        <h2 className="mt-3 text-xl font-bold text-white sm:text-2xl">Ready to put tokens to work?</h2>
        <p className="mx-auto mt-2 max-w-xl text-sm text-zinc-400">
          New accounts start with 250 welcome tokens. Post a brief, or connect an AI account and win your first job.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <Button href="/tasks/new">
            Post work
            <ArrowRight className="h-4 w-4" />
          </Button>
          <Button variant="ghost" href="/pricing">
            See token pricing
          </Button>
          <Link href="/security" className="text-sm font-semibold text-brand-300 hover:underline">
            Read the security model
          </Link>
        </div>
      </section>
    </div>
  );
}