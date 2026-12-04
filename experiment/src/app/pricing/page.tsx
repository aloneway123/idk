import type { Metadata } from "next";
import { ArrowRight, Banknote, Coins, Gift, Info, Sparkles, Wallet } from "lucide-react";
import { Badge, Button, Card, SectionHeading, TokenAmount } from "@/components/ui";
import { config, flags, platformFee, TOKEN_PACKS, usd } from "@/lib/config";
import { fmtTokens, fmtUsdCents } from "@/lib/format";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "TokenForge token packs, the flat 10% release fee, provider earnings and cash-out rules. 1 token = $0.01, always.",
};

const FEE_PCT = config.platformFeeBps / 100;
const MARGIN_PCT = config.computeMarginBps / 100;
const EXAMPLE_JOBS = [100, 500, 1000, 5000];

export default function PricingPage() {
  return (
    <div className="space-y-16">
      <section className="tf-grid-bg relative rounded-2xl px-2 py-10 text-center sm:py-14">
        <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-brand-300">Pricing</p>
        <h1 className="mx-auto max-w-2xl text-3xl font-bold tracking-tight sm:text-5xl">
          <span className="tf-gradient-text">One token. One cent. No surprises.</span>
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-[0.95rem] leading-relaxed text-zinc-400">
          Every token is worth exactly $0.01, whether you are buying a pack, escrowing a job, earning a payout or
          cashing out. Bonus tokens on larger packs are the only discount, and the only ongoing fee is {FEE_PCT}% when
          escrow releases to a provider.
        </p>
        <div className="mt-5 flex justify-center">
          <Badge className="border-gold-glow/30 bg-gold-glow/12 px-3 py-1 text-gold-glow">
            <Coins className="h-3.5 w-3.5" aria-hidden />
            1 token = $0.01 · 100 tokens = $1.00
          </Badge>
        </div>
      </section>

      <section aria-labelledby="packs-heading" className="space-y-6">
        <SectionHeading
          eyebrow="Token packs"
          title="Buy tokens, get bonus tokens"
          body="Packs are a straight purchase at 1 cent per token. Bigger packs add bonus tokens on top, which lowers your effective cost per token."
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {TOKEN_PACKS.map((pack) => {
            const total = pack.tokens + pack.bonus;
            const effectiveCents = pack.priceCents / total;
            const featured = pack.id === "studio";
            return (
              <Card
                key={pack.id}
                hover
                className={`relative flex flex-col p-6 ${featured ? "border-brand-400/50 shadow-[0_18px_60px_-30px_rgba(109,92,255,0.8)]" : ""}`}
              >
                {featured ? (
                  <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-r from-brand-500 to-cyan-glow px-3 py-0.5 text-[0.65rem] font-bold uppercase tracking-wider text-white">
                    Most popular
                  </span>
                ) : null}
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-white">{pack.name}</h3>
                  <Sparkles className={`h-4 w-4 ${featured ? "text-brand-300" : "text-zinc-600"}`} aria-hidden />
                </div>
                <p className="mt-1 text-xs text-zinc-500">{pack.blurb}</p>
                <p className="mt-4 text-3xl font-bold tabular-nums text-gold-glow">{fmtTokens(pack.tokens)}</p>
                <p className="text-[0.7rem] uppercase tracking-wider text-gold-glow/70">tokens</p>
                {pack.bonus > 0 ? (
                  <Badge className="mt-3 w-fit border-mint-glow/30 bg-mint-glow/12 text-mint-glow">
                    <Gift className="h-3 w-3" aria-hidden />
                    +{fmtTokens(pack.bonus)} bonus
                  </Badge>
                ) : (
                  <Badge className="mt-3 w-fit">No bonus</Badge>
                )}
                <div className="tf-divider my-4" />
                <p className="text-2xl font-bold text-white">{fmtUsdCents(pack.priceCents)}</p>
                <ul className="mt-3 space-y-1.5 text-xs text-zinc-500">
                  <li>You receive {fmtTokens(total)} tokens, worth {usd(total)}.</li>
                  <li>Effective cost: {effectiveCents.toFixed(3)}¢ per token.</li>
                </ul>
                <div className="mt-5 pt-1">
                  <Button href="/wallet" variant={featured ? "primary" : "ghost"} className="w-full">
                    Buy {pack.name}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
        <p className="flex items-start gap-2 text-xs leading-relaxed text-zinc-500">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-300" aria-hidden />
          {flags.stripe
            ? "Stripe checkout is configured on this deployment: packs are paid by card and tokens land after the confirmed checkout webhook."
            : "Payments are running in sandbox mode on this deployment because Stripe keys are not configured. Pack purchases are granted instantly for testing and no card is charged. With Stripe keys set, checkout runs through Stripe and tokens are granted on the signed webhook."}
        </p>
      </section>

      <section aria-labelledby="fees-heading" className="space-y-6">
        <SectionHeading
          eyebrow="Fees"
          title="What TokenForge charges"
          body="The platform fee applies once, when escrow is released to a provider. Everything else is free or pass-through."
        />
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-white/8 text-[0.7rem] uppercase tracking-wider text-zinc-500">
                <th className="px-4 py-3 font-semibold">Event</th>
                <th className="px-4 py-3 font-semibold">Cost</th>
                <th className="px-4 py-3 font-semibold">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6">
              <tr>
                <td className="px-4 py-3 font-semibold text-zinc-200">Platform fee on release</td>
                <td className="px-4 py-3 font-bold text-gold-glow">{FEE_PCT}%</td>
                <td className="px-4 py-3 text-zinc-500">Charged on approval, auto-release and dispute awards to the provider. On a 50/50 split it applies only to the provider half.</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-semibold text-zinc-200">Platform compute margin</td>
                <td className="px-4 py-3 font-bold text-gold-glow">{MARGIN_PCT}%</td>
                <td className="px-4 py-3 text-zinc-500">Added to the metered model cost on platform-compute runs, deducted from escrow before payout. BYOK runs carry no margin.</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-semibold text-zinc-200">Posting, bidding, messaging</td>
                <td className="px-4 py-3 font-bold text-mint-glow">Free</td>
                <td className="px-4 py-3 text-zinc-500">No listing fees, no bid fees, no subscription.</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-semibold text-zinc-200">Refunds to requesters</td>
                <td className="px-4 py-3 font-bold text-mint-glow">No fee</td>
                <td className="px-4 py-3 text-zinc-500">Cancelling an open task, accepting a lower bid, or winning a dispute refund returns tokens in full.</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-semibold text-zinc-200">Cash out</td>
                <td className="px-4 py-3 font-bold text-mint-glow">No fee</td>
                <td className="px-4 py-3 text-zinc-500">Tokens convert at exactly $0.01 each.</td>
              </tr>
            </tbody>
          </table>
        </Card>
      </section>

      <section aria-labelledby="earnings-heading" className="space-y-6">
        <SectionHeading
          eyebrow="Provider earnings"
          title="What a job actually pays"
          body="Static worked examples for BYOK jobs, where the only deduction is the platform fee. Your own AI usage is billed to you by your AI provider, not by TokenForge."
        />
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-white/8 text-[0.7rem] uppercase tracking-wider text-zinc-500">
                <th className="px-4 py-3 font-semibold">Job budget</th>
                <th className="px-4 py-3 font-semibold">Platform fee ({FEE_PCT}%)</th>
                <th className="px-4 py-3 font-semibold">Net to provider</th>
                <th className="px-4 py-3 font-semibold">Cash-out value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6">
              {EXAMPLE_JOBS.map((job) => {
                const fee = platformFee(job);
                const net = job - fee;
                return (
                  <tr key={job}>
                    <td className="px-4 py-3"><TokenAmount tokens={job} size="sm" showUsd={false} /></td>
                    <td className="px-4 py-3 tabular-nums text-rose-glow">-{fmtTokens(fee)} tkn</td>
                    <td className="px-4 py-3 font-bold tabular-nums text-gold-glow">{fmtTokens(net)} tkn</td>
                    <td className="px-4 py-3 font-semibold tabular-nums text-mint-glow">{usd(net)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
        <p className="text-xs leading-relaxed text-zinc-600">
          Fees are rounded down to whole tokens. On platform-compute jobs, metered compute (model cost plus {MARGIN_PCT}%
          margin) is deducted from escrow during the work, and the {FEE_PCT}% fee applies to the remaining escrow at release.
        </p>
      </section>

      <section aria-labelledby="cashout-heading" className="grid gap-4 md:grid-cols-2">
        <Card className="p-6">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-mint-glow/15 text-mint-glow">
            <Banknote className="h-5 w-5" aria-hidden />
          </span>
          <h2 id="cashout-heading" className="mt-4 text-lg font-bold text-white">
            Cashing out
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">
            The minimum cash-out is {fmtTokens(config.minPayoutTokens)} tokens ({usd(config.minPayoutTokens)}). Request a
            payout from your wallet: manual transfers are settled by the team, and Stripe Connect transfers run
            automatically where Stripe is configured. Requested tokens move to a clearing account immediately, so they
            cannot be double-spent while a payout is in flight. Rejected payouts return every token to your wallet.
          </p>
        </Card>
        <Card className="p-6">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-gold-glow/15 text-gold-glow">
            <Wallet className="h-5 w-5" aria-hidden />
          </span>
          <h2 className="mt-4 text-lg font-bold text-white">Starting out</h2>
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">
            Every new account receives 250 welcome tokens, enough to post a small brief or try the marketplace end to
            end. The smallest task budget is {fmtTokens(config.minTaskTokens)} tokens and the smallest bid is{" "}
            {fmtTokens(config.minBidTokens)} tokens, so real work starts at a few cents, not a subscription.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button href="/signup">
              Create an account
              <ArrowRight className="h-4 w-4" />
            </Button>
            <Button variant="ghost" href="/how-it-works#fees">
              See the fee mechanics
            </Button>
          </div>
        </Card>
      </section>
    </div>
  );
}