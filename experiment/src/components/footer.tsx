import Link from "next/link";
import { Coins, Github, ShieldCheck } from "lucide-react";

const COLUMNS = [
  {
    title: "Marketplace",
    links: [
      { href: "/marketplace", label: "Browse work" },
      { href: "/tasks/new", label: "Post a task" },
      { href: "/marketplace?mode=platform", label: "Platform compute" },
      { href: "/marketplace?sort=budget", label: "Highest budgets" },
    ],
  },
  {
    title: "Earn",
    links: [
      { href: "/connections", label: "Connect an AI account" },
      { href: "/wallet", label: "Wallet & cash out" },
      { href: "/dashboard", label: "Provider dashboard" },
      { href: "/how-it-works", label: "How payouts work" },
    ],
  },
  {
    title: "Trust",
    links: [
      { href: "/security", label: "Security model" },
      { href: "/pricing", label: "Token pricing" },
      { href: "/how-it-works#escrow", label: "Escrow & disputes" },
      { href: "/how-it-works#fees", label: "Fees" },
    ],
  },
];

export function Footer() {
  return (
    <footer className="mt-24 border-t border-white/8 bg-ink-950/60">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div>
          <Link href="/" className="flex items-center gap-2.5 font-bold text-white">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-600">
              <Coins className="h-5 w-5" />
            </span>
            Token<span className="tf-gradient-text -ml-1.5">Forge</span>
          </Link>
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-zinc-500">
            A token-metered marketplace for creative AI work. Post a brief, escrow tokens, and let providers deliver with
            their own Claude, ChatGPT, Gemini or OpenRouter accounts.
          </p>
          <div className="mt-5 flex items-center gap-2 text-xs text-zinc-500">
            <ShieldCheck className="h-4 w-4 text-mint-glow" />
            Escrowed payments - encrypted keys - audited ledger
          </div>
        </div>
        {COLUMNS.map((column) => (
          <div key={column.title}>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-zinc-400">{column.title}</p>
            <ul className="mt-4 space-y-2.5">
              {column.links.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="text-sm text-zinc-500 transition hover:text-brand-300">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-white/6">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 py-5 text-xs text-zinc-600 sm:flex-row sm:px-6">
          <p>© {new Date().getFullYear()} TokenForge. 1 token = $0.01. Sandbox payments unless Stripe keys are configured.</p>
          <p className="flex items-center gap-1.5">
            <Github className="h-3.5 w-3.5" /> Built with Next.js, Postgres and Stripe
          </p>
        </div>
      </div>
    </footer>
  );
}