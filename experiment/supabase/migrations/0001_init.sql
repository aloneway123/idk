-- TokenForge initial schema for Supabase Postgres.
-- Generated from src/lib/db/schema.ts by: npx tsx scripts/export-migration.ts
-- Apply with: supabase db push, or paste into the Supabase SQL editor.
-- The same statements run automatically against embedded PGlite in local mode.

-- TokenForge core schema. Postgres dialect: runs on embedded PGlite (local)
-- and on Supabase Postgres (production) without modification.

create table if not exists users (
  id uuid primary key,
  email text not null unique,
  password_hash text not null,
  display_name text not null,
  handle text not null unique,
  bio text not null default '',
  skills text[] not null default '{}',
  avatar_hue int not null default 210,
  role text not null default 'member' check (role in ('member', 'admin')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  email_verified boolean not null default false,
  stripe_customer_id text,
  stripe_account_id text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create table if not exists sessions (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  csrf_token text not null,
  ip text not null default '',
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists sessions_user_idx on sessions(user_id);

create table if not exists rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits int not null default 0,
  primary key (key, window_start)
);

create table if not exists audit_log (
  id bigint generated always as identity primary key,
  user_id uuid,
  action text not null,
  entity text not null default '',
  entity_id text not null default '',
  ip text not null default '',
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_created_idx on audit_log(created_at desc);

create table if not exists tasks (
  id uuid primary key,
  requester_id uuid not null references users(id) on delete cascade,
  title text not null,
  category text not null,
  brief text not null,
  deliverables text not null default '',
  tags text[] not null default '{}',
  reference_urls text[] not null default '{}',
  budget_tokens bigint not null check (budget_tokens > 0),
  compute_mode text not null default 'byok' check (compute_mode in ('byok', 'platform')),
  model_pref text not null default '',
  status text not null default 'open' check (status in
    ('open', 'assigned', 'delivered', 'revision', 'completed', 'disputed', 'cancelled', 'refunded')),
  assigned_provider_id uuid references users(id) on delete set null,
  accepted_bid_id uuid,
  escrow_tokens bigint not null default 0,
  revision_count int not null default 0,
  max_revisions int not null default 2,
  deadline_at timestamptz,
  views int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists tasks_status_idx on tasks(status, created_at desc);
create index if not exists tasks_requester_idx on tasks(requester_id, created_at desc);
create index if not exists tasks_provider_idx on tasks(assigned_provider_id, created_at desc);

create table if not exists bids (
  id uuid primary key,
  task_id uuid not null references tasks(id) on delete cascade,
  provider_id uuid not null references users(id) on delete cascade,
  amount_tokens bigint not null check (amount_tokens > 0),
  pitch text not null,
  eta_hours int not null default 24,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'withdrawn')),
  created_at timestamptz not null default now(),
  unique (task_id, provider_id)
);
create index if not exists bids_task_idx on bids(task_id, created_at desc);

create table if not exists deliveries (
  id uuid primary key,
  task_id uuid not null references tasks(id) on delete cascade,
  provider_id uuid not null references users(id) on delete cascade,
  version int not null default 1,
  summary text not null default '',
  content text not null,
  artifact_urls text[] not null default '{}',
  usage jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists deliveries_task_idx on deliveries(task_id, version desc);

create table if not exists task_events (
  id uuid primary key,
  task_id uuid not null references tasks(id) on delete cascade,
  actor_id uuid,
  kind text not null,
  note text not null default '',
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists task_events_task_idx on task_events(task_id, created_at);

create table if not exists messages (
  id uuid primary key,
  task_id uuid not null references tasks(id) on delete cascade,
  sender_id uuid not null references users(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists messages_task_idx on messages(task_id, created_at);

create table if not exists disputes (
  id uuid primary key,
  task_id uuid not null references tasks(id) on delete cascade,
  opened_by uuid not null references users(id) on delete cascade,
  reason text not null,
  status text not null default 'open' check (status in ('open', 'resolved_provider', 'resolved_requester', 'split')),
  resolution_note text not null default '',
  resolved_by uuid,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists ratings (
  id uuid primary key,
  task_id uuid not null references tasks(id) on delete cascade,
  rater_id uuid not null references users(id) on delete cascade,
  ratee_id uuid not null references users(id) on delete cascade,
  stars int not null check (stars between 1 and 5),
  comment text not null default '',
  created_at timestamptz not null default now(),
  unique (task_id, rater_id)
);
create index if not exists ratings_ratee_idx on ratings(ratee_id);

create table if not exists files (
  id uuid primary key,
  owner_id uuid not null references users(id) on delete cascade,
  task_id uuid references tasks(id) on delete cascade,
  name text not null,
  mime text not null,
  size_bytes int not null,
  data bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists files_task_idx on files(task_id);

create table if not exists ai_connections (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  provider text not null,
  label text not null,
  base_url text not null default '',
  key_ciphertext text not null,
  key_iv text not null,
  key_tag text not null,
  key_last4 text not null,
  key_fingerprint text not null,
  models text[] not null default '{}',
  status text not null default 'unverified' check (status in ('unverified', 'verified', 'error', 'revoked')),
  last_error text not null default '',
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  verified_at timestamptz
);
create index if not exists ai_connections_user_idx on ai_connections(user_id, created_at desc);

create table if not exists ledger_tx (
  id uuid primary key,
  kind text not null,
  ref_type text not null default '',
  ref_id text not null default '',
  actor_id uuid,
  memo text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists ledger_tx_ref_idx on ledger_tx(ref_type, ref_id);
create index if not exists ledger_tx_created_idx on ledger_tx(created_at desc);

create table if not exists ledger_entries (
  id bigint generated always as identity primary key,
  tx_id uuid not null references ledger_tx(id) on delete cascade,
  account text not null,
  amount bigint not null,
  created_at timestamptz not null default now()
);
create index if not exists ledger_entries_account_idx on ledger_entries(account, id desc);
create index if not exists ledger_entries_tx_idx on ledger_entries(tx_id);

create table if not exists purchases (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  tokens bigint not null check (tokens > 0),
  amount_cents int not null,
  currency text not null default 'usd',
  provider text not null default 'demo',
  provider_ref text not null default '',
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'refunded')),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists purchases_user_idx on purchases(user_id, created_at desc);
create unique index if not exists purchases_provider_ref_idx on purchases(provider_ref) where provider_ref <> '';

create table if not exists payouts (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  tokens bigint not null check (tokens > 0),
  amount_cents int not null,
  method text not null default 'manual' check (method in ('manual', 'stripe_connect')),
  destination text not null default '',
  status text not null default 'requested' check (status in ('requested', 'processing', 'paid', 'rejected')),
  note text not null default '',
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists payouts_user_idx on payouts(user_id, created_at desc);

create table if not exists notifications (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  link text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on notifications(user_id, created_at desc);

create table if not exists ai_runs (
  id uuid primary key,
  task_id uuid references tasks(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  connection_id uuid,
  provider text not null,
  model text not null,
  mode text not null check (mode in ('byok', 'platform', 'demo')),
  prompt_tokens int not null default 0,
  completion_tokens int not null default 0,
  cost_tokens bigint not null default 0,
  output text not null default '',
  status text not null default 'ok' check (status in ('ok', 'error')),
  error text not null default '',
  latency_ms int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ai_runs_task_idx on ai_runs(task_id, created_at desc);

create table if not exists webhook_events (
  id text primary key,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  processed_at timestamptz not null default now()
);
-- ---------------------------------------------------------------------------
-- Row level security. The application talks to Postgres with the service role
-- (server side only). Browser clients get no direct table access at all, which
-- keeps the token ledger and the sealed AI key vault unreachable from the client.
-- ---------------------------------------------------------------------------

alter table users enable row level security;
alter table sessions enable row level security;
alter table rate_limits enable row level security;
alter table audit_log enable row level security;
alter table tasks enable row level security;
alter table bids enable row level security;
alter table deliveries enable row level security;
alter table task_events enable row level security;
alter table messages enable row level security;
alter table disputes enable row level security;
alter table ratings enable row level security;
alter table files enable row level security;
alter table ai_connections enable row level security;
alter table ledger_tx enable row level security;
alter table ledger_entries enable row level security;
alter table purchases enable row level security;
alter table payouts enable row level security;
alter table notifications enable row level security;
alter table ai_runs enable row level security;
alter table webhook_events enable row level security;

revoke all on users from anon, authenticated;
revoke all on sessions from anon, authenticated;
revoke all on rate_limits from anon, authenticated;
revoke all on audit_log from anon, authenticated;
revoke all on tasks from anon, authenticated;
revoke all on bids from anon, authenticated;
revoke all on deliveries from anon, authenticated;
revoke all on task_events from anon, authenticated;
revoke all on messages from anon, authenticated;
revoke all on disputes from anon, authenticated;
revoke all on ratings from anon, authenticated;
revoke all on files from anon, authenticated;
revoke all on ai_connections from anon, authenticated;
revoke all on ledger_tx from anon, authenticated;
revoke all on ledger_entries from anon, authenticated;
revoke all on purchases from anon, authenticated;
revoke all on payouts from anon, authenticated;
revoke all on notifications from anon, authenticated;
revoke all on ai_runs from anon, authenticated;
revoke all on webhook_events from anon, authenticated;

grant all on users to service_role;
grant all on sessions to service_role;
grant all on rate_limits to service_role;
grant all on audit_log to service_role;
grant all on tasks to service_role;
grant all on bids to service_role;
grant all on deliveries to service_role;
grant all on task_events to service_role;
grant all on messages to service_role;
grant all on disputes to service_role;
grant all on ratings to service_role;
grant all on files to service_role;
grant all on ai_connections to service_role;
grant all on ledger_tx to service_role;
grant all on ledger_entries to service_role;
grant all on purchases to service_role;
grant all on payouts to service_role;
grant all on notifications to service_role;
grant all on ai_runs to service_role;
grant all on webhook_events to service_role;

grant usage, select on all sequences in schema public to service_role;

-- Read only reporting access for a dashboard role, if you create one:
-- grant select on tasks, ledger_entries, ledger_tx to dashboard_reader;
