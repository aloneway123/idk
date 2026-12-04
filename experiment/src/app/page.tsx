import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  Banknote,
  Clapperboard,
  Cpu,
  Database,
  FileCheck2,
  Gavel,
  Image as ImageIcon,
  KeyRound,
  Lightbulb,
  Lock,
  Mountain,
  PenLine,
  Search,
  ShieldCheck,
  Sparkles,
  AudioLines,
  Workflow,
  Zap,
} from "lucide-react";
import { Avatar, Badge, Button, Card, SectionHeading, Stat, TokenAmount } from "@/components/ui";
import { TaskCard } from "@/components/task-card";
import { CATEGORIES, MODELS, TOKEN_PACKS, config, usd } from "@/lib/config";
import { fmtTokens, fmtUsdCents } from "@/lib/format";
import { listTasks, marketplaceStats } from "@/lib/tasks";
import { topProviders } from "@/lib/users";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const ICONS: Record<string, typeof Sparkles> = {
  Clapperboard,
  Mountain,
  Image: ImageIcon,
  Workflow,
  Lightbulb,
  Database,
  PenLine,
  Search,
  AudioLines,
  Sparkles,
};

export default async function LandingPage() {
  const [stats, latest, providers, user] = await Promise.all([
    marketplaceStats(),
    listTasks({ sort: "newest", page: 1, status: "open" }),
    topProviders(4),
    currentUser(),
  ]);

  return (
    <div className="space-y-24">
      <section className="relative overflow-hidden rounded-3xl border border-white/8 bg-ink-900/40 px-6 py-16 sm:px-12 sm:py-20">
        <div className="tf-grid-bg pointer-events-none absolute inset-0" />
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-brand-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-20 h-72 w-72 rounded-full bg-cyan-glow/10 blur-3xl" />

        <div className="relative mx-auto max-w-3xl text-center">
          <Badge className="border-mint-glow/25 bg-mint-glow/10 text-mint-glow">
            <ShieldCheck className="h-3.5 w-3.5" /> Escrowed payments - bring your own AI
          </Badge>
          <h1 className="mt-6 text-4xl font-bold leading-[1.08] tracking-tight text-white sm:text-6xl">
            Post the brief.
            <br />
            <span className="tf-gradient-text">Pay in tokens.</span> Ship the work.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-zinc-400 sm:text-lg">
            TokenForge is where creative work meets AI compute. Requesters escrow tokens for video prompts, scenes,
            product workflows and ideas. Providers deliver using their own Claude, ChatGPT, Gemini or OpenRouter
            accounts, then cash out in real money.
          </p>

          <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button size="lg" href="/tasks/new">
              Post work <ArrowRight className="h-4 w-4" />
            </Button>
            <Button size="lg" variant="ghost" href={user ? "/marketplace" : "/signup"}>
              {user ? "Browse the marketplace" : "Start earning tokens"}
            </Button>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-zinc-500">
            <span className="flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-brand-300" /> Tokens held in escrow until you approve
            </span>
            <span className="flex items-center gap-1.5">
              <KeyRound className="h-3.5 w-3.5 text-brand-300" /> API keys sealed with AES-256-GCM
            </span>
            <span className="flex items-center gap-1.5">
              <Banknote className="h-3.5 w-3.5 text-brand-300" /> 1 token = $0.01 - {config.platformFeeBps / 100}% fee
            </span>
          </div>
        </div>

        <div className="relative mx-auto mt-14 grid max-w-4xl grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Open tasks" value={fmtTokens(stats.openTasks)} accent="mint" />
          <Stat label="Jobs completed" value={fmtTokens(stats.completedTasks)} accent="cyan" />
          <Stat label="Tokens in escrow" value={fmtTokens(stats.tokensEscrowed)} accent="gold" />
          <Stat label="Paid to providers" value={fmtTokens(stats.tokensPaidOut)} accent="brand" sub={usd(stats.tokensPaidOut)} />
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <Card className="relative overflow-hidden p-8">
          <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-brand-500/15 blur-3xl" />
          <Badge className="border-brand-400/30 bg-brand-500/12 text-brand-300">For requesters</Badge>
          <h2 className="mt-4 text-2xl font-bold text-white">Buy outcomes, not subscriptions</h2>
          <p className="mt-3 text-sm leading-relaxed text-zinc-400">
            Describe the video you want, the scene you need, the workflow your product should run. Set a token budget,
            lock it in escrow, and only release it when the delivery matches the brief.
          </p>
          <ul className="mt-6 space-y-3 text-sm text-zinc-300">
            {[
              "Post a brief with references, attachments and exact deliverables",
              "Receive competitive bids from providers who already own the compute",
              "Approve, request revisions, or open a dispute with escrow protection",
              "Pay per outcome: 100 tokens for a prompt pack, 5000 for a full scene system",
            ].map((item) => (
              <li key={item} className="flex gap-2.5">
                <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-mint-glow" />
                {item}
              </li>
            ))}
          </ul>
          <Button className="mt-7" href="/tasks/new">
            Post your first task
          </Button>
        </Card>

        <Card className="relative overflow-hidden p-8">
          <div className="pointer-events-none absolute -bottom-16 -left-16 h-48 w-48 rounded-full bg-mint-glow/12 blur-3xl" />
          <Badge className="border-mint-glow/30 bg-mint-glow/12 text-mint-glow">For providers</Badge>
          <h2 className="mt-4 text-2xl font-bold text-white">Turn your AI accounts into income</h2>
          <p className="mt-3 text-sm leading-relaxed text-zinc-400">
            Connect the OpenAI, Anthropic, Google or OpenRouter key you already pay for. Run the job, deliver the work,
            keep the payout minus a flat {config.platformFeeBps / 100}% fee, and withdraw to your bank through Stripe.
          </p>
          <ul className="mt-6 space-y-3 text-sm text-zinc-300">
            {[
              "Your key stays yours: sealed server side, never shown again, never resold",
              "Bid your price, set your turnaround, build a public rating",
              "Metered compute option: let the platform run the model and bill escrow",
              `Cash out from ${fmtTokens(config.minPayoutTokens)} tokens (${usd(config.minPayoutTokens)})`,
            ].map((item) => (
              <li key={item} className="flex gap-2.5">
                <Zap className="mt-0.5 h-4 w-4 shrink-0 text-gold-glow" />
                {item}
              </li>
            ))}
          </ul>
          <Button className="mt-7" variant="ghost" href="/connections">
            Connect an AI account
          </Button>
        </Card>
      </section>

      <section>
        <SectionHeading
          eyebrow="Categories"
          title="Every kind of creative AI work"
          body="From a single text-to-video prompt to a full product workflow, each category has its own brief template and deliverable expectations."
        />
        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {CATEGORIES.map((category) => {
            const Icon = ICONS[category.icon] ?? Sparkles;
            return (
              <Link key={category.id} href={`/marketplace?category=${category.id}`}>
                <Card hover className="h-full p-4">
                  <Icon className="h-5 w-5 text-brand-300" />
                  <p className="mt-3 text-sm font-bold text-white">{category.name}</p>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-500">{category.blurb}</p>
                </Card>
              </Link>
            );
          })}
        </div>
      </section>

      <section>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <SectionHeading eyebrow="Live marketplace" title="Open work right now" />
          <Button variant="ghost" href="/marketplace">
            See all tasks <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {latest.tasks.slice(0, 6).map((task) => (
            <TaskCard key={task.id} task={task} />
          ))}
        </div>
        {latest.tasks.length === 0 ? (
          <Card className="mt-6 p-8 text-center text-sm text-zinc-400">
            No open tasks yet. Be the first to post work and set the price.
          </Card>
        ) : null}
      </section>

      <section className="grid gap-10 lg:grid-cols-[1fr_1.1fr]">
        <div>
          <SectionHeading
            eyebrow="How it works"
            title="Escrow in, deliverable out"
            body="Every token movement is a balanced double-entry ledger transaction. Nothing is released until the requester approves, and every action is written to an audit trail."
          />
          <div className="mt-8 space-y-4">
            {[
              { icon: FileCheck2, title: "1. Post and fund", body: "Write the brief, set the budget. Tokens move from your wallet into task escrow immediately." },
              { icon: Cpu, title: "2. Provider runs the work", body: "The winning bidder uses their own connected AI account, or platform compute metered against escrow." },
              { icon: ShieldCheck, title: "3. Review and release", body: `Approve to pay out minus ${config.platformFeeBps / 100}%, request revisions inside the review window, or dispute for admin resolution. Unreviewed deliveries auto-release after ${config.autoReleaseDays} days.` },
            ].map((step) => (
              <div key={step.title} className="flex gap-4">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-brand-400/25 bg-brand-500/12">
                  <step.icon className="h-5 w-5 text-brand-300" />
                </span>
                <div>
                  <p className="text-sm font-bold text-white">{step.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-zinc-400">{step.body}</p>
                </div>
              </div>
            ))}
          </div>
          <Button variant="ghost" className="mt-8" href="/how-it-works">
            Read the full flow
          </Button>
        </div>

        <Card className="p-6">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-zinc-400">Supported models</p>
          <p className="mt-2 text-sm text-zinc-500">
            Providers can route work to any of these, or point a custom OpenAI-compatible endpoint at their own stack.
          </p>
          <div className="mt-5 space-y-2">
            {MODELS.map((model) => (
              <div key={model.id} className="flex items-center justify-between gap-3 rounded-lg border border-white/6 bg-white/[0.02] px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-zinc-100">{model.name}</p>
                  <p className="text-[0.68rem] uppercase tracking-wide text-zinc-600">{model.provider}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-semibold text-zinc-300 tabular-nums">
                    ${model.inputPerMillion} / ${model.outputPerMillion}
                  </p>
                  <p className="text-[0.65rem] text-zinc-600">per 1M tokens in / out</p>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </section>

      <section>
        <SectionHeading
          eyebrow="Tokens"
          title="Simple, honest pricing"
          body="One token is one cent. Buy a pack, spend it on work, or earn it by delivering. Providers keep 90% of every completed job."
          center
        />
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {TOKEN_PACKS.map((pack, index) => (
            <Card key={pack.id} hover className={`relative p-6 ${index === 2 ? "border-brand-400/40" : ""}`}>
              {index === 2 ? (
                <span className="absolute -top-2.5 left-6 rounded-full bg-brand-500 px-2.5 py-0.5 text-[0.65rem] font-bold uppercase tracking-wide text-white">
                  Most popular
                </span>
              ) : null}
              <p className="text-sm font-bold text-white">{pack.name}</p>
              <p className="mt-3 text-3xl font-bold text-white tabular-nums">{fmtUsdCents(pack.priceCents)}</p>
              <p className="mt-1 text-xs text-zinc-500">{pack.blurb}</p>
              <div className="mt-4 border-t border-white/6 pt-4">
                <TokenAmount tokens={pack.tokens + pack.bonus} showUsd={false} />
                {pack.bonus ? <p className="mt-1 text-xs text-mint-glow">includes {fmtTokens(pack.bonus)} bonus</p> : null}
              </div>
              <Button className="mt-5 w-full" variant={index === 2 ? "primary" : "ghost"} href="/wallet">
                Buy pack
              </Button>
            </Card>
          ))}
        </div>
        <p className="mt-6 text-center text-xs text-zinc-600">
          Sandbox checkout is enabled until Stripe keys are configured. No card is charged in sandbox mode.
        </p>
      </section>

      {providers.length ? (
        <section>
          <SectionHeading eyebrow="Top providers" title="People already delivering" />
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {providers.map((provider) => (
              <Link key={provider.id} href={`/u/${provider.handle}`}>
                <Card hover className="p-5">
                  <div className="flex items-center gap-3">
                    <Avatar name={provider.displayName} hue={provider.avatarHue} size={42} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-white">{provider.displayName}</p>
                      <p className="truncate text-xs text-zinc-500">@{provider.handle}</p>
                    </div>
                  </div>
                  <div className="mt-4 flex items-center justify-between text-xs text-zinc-400">
                    <span className="text-gold-glow">{"★".repeat(Math.round(provider.rating || 5))}</span>
                    <span>{provider.completedJobs} jobs</span>
                  </div>
                  {provider.skills.length ? (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {provider.skills.slice(0, 3).map((skill) => (
                        <span key={skill} className="rounded-md bg-white/5 px-2 py-0.5 text-[0.65rem] text-zinc-400">
                          {skill}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </Card>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <section className="grid gap-6 lg:grid-cols-3">
        {[
          { icon: Lock, title: "Keys never leak", body: "Provider API keys are sealed with AES-256-GCM before they touch the database. Only the last four characters and a fingerprint are ever returned to a browser." },
          { icon: Gavel, title: "Disputes with teeth", body: "Either party can freeze a job. An admin resolves for the provider, the requester, or a 50/50 split, and the ledger records every posting." },
          { icon: Banknote, title: "Real cash out", body: "Stripe Connect transfers for providers, Stripe Checkout for buyers, signature-verified webhooks and idempotent fulfillment." },
        ].map((item) => (
          <Card key={item.title} className="p-6">
            <item.icon className="h-6 w-6 text-brand-300" />
            <p className="mt-4 text-base font-bold text-white">{item.title}</p>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">{item.body}</p>
          </Card>
        ))}
      </section>

      <section className="relative overflow-hidden rounded-3xl border border-brand-400/25 bg-gradient-to-br from-brand-600/25 via-ink-900 to-cyan-glow/10 px-6 py-14 text-center sm:px-12">
        <div className="tf-grid-bg pointer-events-none absolute inset-0 opacity-60" />
        <div className="relative">
          <h2 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
            {user ? `Welcome back, ${user.displayName.split(" ")[0]}` : "Start with 250 free tokens"}
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-zinc-300 sm:text-base">
            {user
              ? "Your wallet, escrow and connections are ready. Post work or pick up a job."
              : "Create an account and we credit 250 tokens so you can post your first brief or bid on live work immediately."}
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button size="lg" href={user ? "/tasks/new" : "/signup"}>
              {user ? "Post work" : "Create free account"}
            </Button>
            <Button size="lg" variant="outline" href="/marketplace">
              Explore live tasks
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}