# TokenForge

A token-metered marketplace for creative AI work. Requesters post briefs (video prompts, scene
systems, product workflows, campaign ideas, annotation schemas) and escrow tokens. Providers bid,
deliver using their **own** connected Claude / ChatGPT / Gemini / OpenRouter accounts, get paid in
tokens, and cash out in real money.

Everything runs locally with zero configuration: embedded Postgres, sandbox payments, sandbox AI
output. Add Supabase, Stripe and provider keys to go live.

---

## Quickstart

```bash
cd experiment
npm install
npm run seed      # demo users, tasks, bids, deliveries, ratings
npm run dev       # http://localhost:3000
```

Demo accounts (password for all: `tokenforge-demo`):

| Role | Email | What they have |
| --- | --- | --- |
| Admin | `admin@tokenforge.dev` | Dispute queue, payout settlement, audit log |
| Requester | `nova@studio.dev` | Open tasks, a delivery to review, a dispute |
| Requester | `kai@studio.dev` | Work in progress and completed jobs |
| Provider | `lyra@studio.dev` | Connected Claude key, bids, completed jobs, 5 star rating |
| Provider | `mirasolis@studio.dev` | Workflow job awaiting review |

Production build and end-to-end smoke test:

```bash
npm run build
npm run start &
npm run smoke     # 50+ assertions against the running server
npm test          # 27 unit and integration tests
npm run typecheck
```

---

## What is implemented

**Marketplace**
- Post tasks with brief, exact deliverables, tags, reference links and file attachments
- 10 categories, budget presets, deadline, revision allowance, preferred model
- Search, category/status/compute/budget filters, three sort orders, pagination
- Bidding with pitch and turnaround, bid updates and withdrawal
- Accept a bid (unused budget returns automatically), deliver versions, request changes,
  approve with a public rating, open disputes, cancel with a full refund
- Per-task discussion thread, immutable event timeline, public provider profiles with ratings

**Tokens and money**
- Double-entry ledger where every transaction sums to zero (`/api/stats` reports integrity)
- Escrow funded at posting, adjusted on acceptance, released on approval
- 10% platform fee on release, 1 token = $0.01
- Token packs with bonuses, Stripe Checkout (sandbox fallback credits instantly)
- Provider cash out: manual queue or Stripe Connect transfers, admin settlement, rejection refunds
- Welcome grant of 250 tokens on signup

**AI compute**
- Bring your own key: OpenAI, Anthropic, Google, OpenRouter, or any OpenAI-compatible endpoint
- Keys sealed with AES-256-GCM; only last4 and a fingerprint ever reach the browser
- In-task workbench: pick account and model, run, copy output, promote it straight into a delivery
- Platform compute mode: metered model cost plus 25% margin charged against escrow
- Sandbox mode produces a structured draft when no key is configured, so the flow is always demoable

**Trust and operations**
- scrypt password hashing, HttpOnly SameSite=Lax sessions with hashed tokens
- Double-submit CSRF protection on every mutating request
- Per-IP rate limits stored in Postgres, Zod validation on every input
- Audit log, notifications, admin console (disputes, payouts, users, grants, AI runs, ledger integrity)
- Scheduled auto-release of unreviewed deliveries after 7 days (`/api/cron`)
- Row level security migration for Supabase, signature-verified idempotent Stripe webhooks

---

## Architecture

```
src/
  app/                    Next.js App Router pages and API routes
    api/                  25 route handlers (auth, tasks, wallet, connections, admin, cron, webhooks)
    marketplace/          Browse and filter funded work
    tasks/new/            Post work with live escrow preview
    tasks/[id]/           Brief, bids, deliveries, workbench, discussion, timeline
    dashboard/            Requester and provider views, ledger activity
    wallet/               Packs, checkout, cash out, ledger
    connections/          Sealed AI account vault
    admin/                Disputes, payouts, users, audit
    u/[handle]/           Public provider profile
    how-it-works/ pricing/ security/
  components/             Design system, nav, task cards, task view, markdown renderer
  lib/
    db/                   Postgres driver: PGlite locally, Supabase in production, one schema
    auth.ts               Sessions, scrypt, CSRF
    crypto.ts             AES-256-GCM vault, hashing
    ledger.ts             Accounts, balanced postings, wallet summaries, integrity check
    tasks.ts              Marketplace state machine and escrow lifecycle
    payments.ts           Stripe Checkout, Connect, webhooks, payouts
    ai.ts                 Provider adapters, metering, sandbox completion
    http.ts               Route wrapper: rate limit, CSRF, auth, error mapping
    validation.ts         Zod schemas
supabase/migrations/      Generated schema plus row level security
scripts/                  seed, smoke, export-migration, reset
tests/                    Vitest unit and integration suites
```

The database layer speaks one Postgres dialect. With no `DATABASE_URL` it boots embedded
[PGlite](https://pglite.dev) into `.data/pg`; with a Supabase connection string it uses the same
SQL against managed Postgres. No ORM, no duplicated queries.

### Token ledger

Every movement is a set of postings that sum to zero:

| Event | Debit | Credit |
| --- | --- | --- |
| Purchase | `mint:purchase` | `wallet:<user>` |
| Post task | `wallet:<user>` | `escrow:<task>` |
| Accept lower bid | `escrow:<task>` | `wallet:<user>` (difference) |
| Platform compute | `escrow:<task>` | `platform:compute` |
| Approve | `escrow:<task>` | `wallet:<provider>` + `platform:fees` |
| Cancel / refund | `escrow:<task>` | `wallet:<user>` |
| Cash out request | `wallet:<user>` | `payouts:clearing` |
| Cash out settled | `payouts:clearing` | `cash:out` |

`select sum(amount) from ledger_entries` must always be `0`. The admin console and `/api/stats`
surface this continuously.

---

## Configuration

Copy `.env.example` to `.env.local`. Everything is optional locally.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_APP_URL` | Origin for Stripe redirects and OpenRouter attribution |
| `DATABASE_URL` | Supabase Postgres URI. Empty means embedded PGlite |
| `VAULT_MASTER_KEY` | 32+ random chars, required in production, seals API keys |
| `STRIPE_SECRET_KEY` | Enables real Checkout and Connect |
| `STRIPE_WEBHOOK_SECRET` | Verifies `/api/webhooks/stripe` |
| `PLATFORM_OPENAI_KEY` / `PLATFORM_ANTHROPIC_KEY` / `PLATFORM_GOOGLE_KEY` | Platform compute mode |
| `CRON_SECRET` | Protects `/api/cron` (Vercel Cron sends it automatically) |

Without Stripe keys the app runs in **sandbox payments**: packs credit instantly and Connect
onboarding returns a local account, so the whole money flow is testable offline.

---

## Deploying to Vercel + Supabase

1. **Supabase**: create a project, then apply the schema.
   ```bash
   npx tsx scripts/export-migration.ts   # regenerates supabase/migrations/0001_init.sql
   supabase link --project-ref <ref> && supabase db push
   ```
   Or paste `supabase/migrations/0001_init.sql` into the SQL editor. It creates every table,
   index, and enables row level security with no public policies (server access only).
2. **Environment**: in Vercel set `DATABASE_URL` (Supabase connection string, pooler recommended),
   `VAULT_MASTER_KEY` (`openssl rand -hex 32`), `NEXT_PUBLIC_APP_URL`, and the Stripe keys.
3. **Deploy**: `vercel deploy --prod`. The included `vercel.json` registers a daily cron at
   `/api/cron` that auto-releases unreviewed deliveries.
4. **Stripe**: add endpoint `https://<your-domain>/api/webhooks/stripe` with events
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `checkout.session.async_payment_failed`, `checkout.session.expired`. Enable Connect Express
   for provider payouts.
5. **Smoke test production**: `SMOKE_URL=https://<your-domain> npm run smoke`.

Embedded PGlite is single-node and file backed, so it is for local development only. Any
multi-instance deployment must set `DATABASE_URL`.

---

## API surface

All mutating routes require the `x-csrf-token` header (issued as a readable cookie at login) and
return `{ error, code, details }` on failure.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/auth/signup` | Create account, 250 welcome tokens |
| POST | `/api/auth/login` / `logout` | Session lifecycle |
| GET | `/api/auth/me` | User, wallet, unread count |
| GET/POST | `/api/tasks` | List with filters, create with escrow |
| GET/PATCH/DELETE | `/api/tasks/{id}` | Detail, edit while open, cancel and refund |
| GET/POST | `/api/tasks/{id}/bids` | Bid list, place or update a bid |
| DELETE | `/api/tasks/{id}/bids/{bidId}` | Withdraw |
| POST | `/api/tasks/{id}/accept` | Accept a bid, adjust escrow |
| POST | `/api/tasks/{id}/deliver` | Submit a delivery version |
| POST | `/api/tasks/{id}/review` | Approve, request changes, or dispute |
| GET/POST | `/api/tasks/{id}/messages` | Task discussion |
| POST | `/api/tasks/{id}/run` | Run AI compute (BYOK or platform) |
| POST | `/api/tasks/{id}/files` | Attach a file (2 MB allowlist) |
| GET | `/api/files/{id}` | Party-only attachment download |
| GET | `/api/wallet` | Balance, ledger, purchases, payouts, packs |
| POST | `/api/checkout` | Buy a token pack |
| POST | `/api/payouts` | Request cash out |
| POST | `/api/connect` | Stripe Connect onboarding |
| GET/POST | `/api/connections` | List or add a sealed AI account |
| DELETE | `/api/connections/{id}` | Remove |
| POST | `/api/connections/{id}/verify` | Live key check |
| GET/POST | `/api/notifications` | Inbox, mark read |
| PATCH/POST | `/api/profile` | Update profile, change password |
| GET/POST | `/api/admin` | Operations console and actions |
| GET | `/api/users/{handle}` | Public profile |
| GET | `/api/stats` | Marketplace stats and ledger integrity |
| POST | `/api/cron` | Auto-release stale deliveries |
| POST | `/api/webhooks/stripe` | Signature-verified fulfillment |

---

## Testing

- `npm test` runs Vitest suites covering the vault, ledger balancing, the full job lifecycle,
  marketplace permission rules, revision limits, dispute resolutions, sandbox payments, payout
  settlement and rejection, validation schemas, and the sandbox AI engine. Each suite boots its
  own isolated embedded Postgres.
- `npm run smoke` drives the real HTTP surface: signup, CSRF rejection, escrow, bidding,
  acceptance refunds, compute, delivery privacy, approval payouts, cash out, admin actions, and
  every rendered page. Each run creates three accounts, so it consumes part of the per-IP signup
  quota (30 per hour). Wait for the window to roll over if you run it repeatedly.

## Security notes

Report issues to `security@tokenforge.example`. Keys are sealed at rest, sessions are hashed,
CSRF is enforced, rate limits are per IP, attachments are allowlisted and party-only, and the
ledger is continuously checked for balance. No compliance certifications are claimed.