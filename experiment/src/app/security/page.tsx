import type { Metadata } from "next";
import {
  Cookie,
  Database,
  EyeOff,
  FileCheck2,
  KeyRound,
  Lock,
  Mail,
  Scale,
  ScrollText,
  ShieldCheck,
  Timer,
  Webhook,
} from "lucide-react";
import { Badge, Button, Card } from "@/components/ui";
import { config } from "@/lib/config";

export const metadata: Metadata = {
  title: "Security",
  description:
    "The concrete security model behind TokenForge: scrypt passwords, hashed session tokens, CSRF protection, sealed API keys, a balanced double-entry ledger and signed Stripe webhooks.",
};

const CONTROLS = [
  {
    icon: Lock,
    title: "Password storage",
    points: [
      "Passwords are hashed with scrypt (64-byte derived key) using a fresh random 16-byte salt per user.",
      "Verification compares derived keys with a timing-safe equality check, so response timing does not leak matches.",
      "Login failures return one generic message for unknown emails and wrong passwords alike, and a dummy hash is verified even when the account does not exist.",
      "Changing a password re-hashes with a new salt and revokes every existing session for that account.",
    ],
  },
  {
    icon: Cookie,
    title: "Sessions and cookies",
    points: [
      `Session tokens are 32 random bytes. The browser gets the token in an HttpOnly, SameSite=Lax cookie (Secure in production); the database stores only its SHA-256 hash, so a database leak does not yield usable sessions.`,
      `Sessions expire after ${config.sessionDays} days and expired rows are purged. Suspended accounts have their sessions deleted immediately.`,
      "Session lookups join on the token hash and expiry, and every API request resolves the user from the cookie server-side. Nothing about your identity is trusted from client-supplied JSON.",
    ],
  },
  {
    icon: ShieldCheck,
    title: "CSRF protection",
    points: [
      "Every mutating request (POST, PATCH, PUT, DELETE) must present a double-submit CSRF token: a readable tf_csrf cookie value echoed in the x-csrf-token header.",
      "The header is compared against the CSRF secret stored with the session record using a constant-time loop, so a cross-site form post cannot forge it.",
      "SameSite=Lax cookies add a second layer: browsers will not attach the session cookie to cross-site POSTs at all.",
    ],
  },
  {
    icon: Timer,
    title: "Rate limiting",
    points: [
      "Per-IP, per-route fixed-window counters live in Postgres, so limits hold across processes and restarts.",
      "Sensitive routes carry explicit budgets, for example 120 admin actions per 10 minutes and 30 attachment uploads per hour per IP.",
      "Exceeding a window returns HTTP 429 with a retry hint; old buckets are garbage-collected probabilistically to keep the table small.",
    ],
  },
  {
    icon: KeyRound,
    title: "API key vault (BYOK)",
    points: [
      "Connected AI keys are sealed with AES-256-GCM: a random 12-byte IV per key and a GCM authentication tag, so tampered ciphertext fails to decrypt.",
      "The master key comes from the VAULT_MASTER_KEY environment secret (SHA-256 derived) or, in local development, a randomly generated key file written with 0600 permissions.",
      "Only the last 4 characters and a 16-hex-character SHA-256 fingerprint are ever returned to the browser. The full key is decrypted only in server memory at run time and is never written to logs, responses or the audit trail.",
      "Connections can be revoked, and a failing key is flagged with the provider error so you can rotate it.",
    ],
  },
  {
    icon: Database,
    title: "Database and query safety",
    points: [
      "Every query is parameterized; user input never interpolates into SQL strings.",
      "The schema runs unchanged on embedded PGlite locally and on Supabase Postgres in production. On the Supabase path, row-level security policies can be enabled in the migration as an additional database-enforced guard on top of the application checks.",
      "Authorization is enforced server-side on every route: task parties, bid ownership, admin role and file ownership are checked against the session user, not against client claims.",
      "Money-moving operations run inside transactions with row locks (SELECT ... FOR UPDATE), so concurrent approvals or payouts cannot double-spend.",
    ],
  },
  {
    icon: Scale,
    title: "Double-entry ledger",
    points: [
      "Every token movement is a transaction with at least two postings that must sum to exactly zero, or the write is rejected outright.",
      "Amounts must be whole safe integers; fractional or overflowing token amounts cannot be posted.",
      "Wallets, per-task escrow, fee, compute and payout-clearing accounts are all ledger accounts. A continuous integrity check sums every entry ever written and surfaces OUT OF BALANCE in the admin console if the total is not zero.",
      "Cash-outs move tokens to a clearing account at request time, settle to cash:out when paid, and return to the wallet when rejected.",
    ],
  },
  {
    icon: ScrollText,
    title: "Audit log",
    points: [
      "Sensitive actions (account creation, task lifecycle, purchases, dispute resolutions, admin suspensions, grants and payout settlements) are written to an append-only audit log with actor, action, entity, entity id, IP and timestamp.",
      "Admins can review the latest entries in the console; every admin action is itself audited, including who resolved a dispute and with what note.",
    ],
  },
  {
    icon: Webhook,
    title: "Payments and webhooks",
    points: [
      "Card purchases run through Stripe Checkout when keys are configured; without keys the deployment runs in an explicit sandbox mode and no card is charged.",
      "Stripe webhooks are verified with constructEvent against the raw body and the webhook signing secret; invalid signatures are rejected with HTTP 400.",
      "Idempotency is enforced twice: each Stripe event id is recorded in a webhook_events table with a primary-key conflict guard, and purchase fulfillment short-circuits if the purchase is already paid. Replayed deliveries cannot mint tokens twice.",
      "Stored webhook payloads are redacted; only the event id and type are kept.",
    ],
  },
  {
    icon: FileCheck2,
    title: "Attachments",
    points: [
      `Uploads are capped at ${config.maxUploadBytes / (1024 * 1024)} MB per file.`,
      "MIME types are allowlisted: PNG, JPEG, WebP and GIF images, plain text, Markdown, CSV, JSON and PDF. Anything else is refused with HTTP 415.",
      "Only the task parties (and admins) can attach or download a task's files; downloads are served with nosniff and private cache headers.",
    ],
  },
  {
    icon: EyeOff,
    title: "Secrets stay out of logs",
    points: [
      "API error logging records only the method, path and error message. Request bodies, cookies, API keys and passwords are never logged.",
      "Provider error messages surfaced to users are truncated, and webhook payloads are stored redacted.",
      "Client-side error payloads are generic; stack traces and internal details are not returned in API responses.",
    ],
  },
];

export default function SecurityPage() {
  return (
    <div className="space-y-14">
      <section className="tf-grid-bg relative rounded-2xl px-2 py-10 text-center sm:py-14">
        <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-brand-300">Security model</p>
        <h1 className="mx-auto max-w-3xl text-3xl font-bold tracking-tight sm:text-5xl">
          <span className="tf-gradient-text">Built like a ledger, guarded like a vault.</span>
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-[0.95rem] leading-relaxed text-zinc-400">
          TokenForge holds escrowed money and other people&apos;s AI keys, so the security model is concrete and
          verifiable in the code. This page describes what is actually implemented, control by control. We do not claim
          certifications or audits that do not exist.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <Badge className="border-mint-glow/30 bg-mint-glow/12 text-mint-glow">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
            Escrowed payments
          </Badge>
          <Badge className="border-brand-400/40 bg-brand-500/15 text-brand-300">
            <KeyRound className="h-3.5 w-3.5" aria-hidden />
            AES-256-GCM key vault
          </Badge>
          <Badge className="border-cyan-glow/30 bg-cyan-glow/12 text-cyan-glow">
            <Scale className="h-3.5 w-3.5" aria-hidden />
            Zero-sum ledger
          </Badge>
        </div>
      </section>

      <section aria-label="Security controls" className="grid gap-4 md:grid-cols-2">
        {CONTROLS.map((control) => (
          <Card key={control.title} className="p-6">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-500/15 text-brand-300">
                <control.icon className="h-5 w-5" aria-hidden />
              </span>
              <h2 className="text-base font-bold text-white">{control.title}</h2>
            </div>
            <ul className="mt-4 space-y-2.5">
              {control.points.map((point) => (
                <li key={point} className="flex items-start gap-2 text-sm leading-relaxed text-zinc-400">
                  <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-gradient-to-r from-brand-400 to-cyan-glow" aria-hidden />
                  {point}
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </section>

      <section aria-labelledby="disclosure-heading">
        <Card className="border-brand-400/30 p-6 sm:p-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700">
              <Mail className="h-5 w-5 text-white" aria-hidden />
            </span>
            <div className="flex-1">
              <h2 id="disclosure-heading" className="text-lg font-bold text-white">
                Report a vulnerability
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                Found something? Email{" "}
                <a href="mailto:security@tokenforge.example" className="font-semibold text-brand-300 underline decoration-brand-400/40 underline-offset-2 hover:text-brand-200">
                  security@tokenforge.example
                </a>{" "}
                with a description, reproduction steps and the affected route or component. Encrypt sensitive details
                if you can, and never include real API keys or other people&apos;s data in a report.
              </p>
              <p className="mt-3 text-sm leading-relaxed text-zinc-500">
                Responsible disclosure: give us a reasonable window to investigate and ship a fix before publishing
                details. We will acknowledge your report, keep you updated on remediation, and credit you if you want
                it. Please do not access accounts that are not yours, run destructive tests against live data, or
                exfiltrate anything beyond the minimum needed to demonstrate the issue.
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                <Button href="mailto:security@tokenforge.example">
                  <Mail className="h-4 w-4" />
                  Email the security team
                </Button>
                <Button variant="ghost" href="/how-it-works#escrow">
                  How escrow protects funds
                </Button>
              </div>
            </div>
          </div>
        </Card>
      </section>
    </div>
  );
}