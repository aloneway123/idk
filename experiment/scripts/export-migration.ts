import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { SCHEMA_SQL } from "../src/lib/db/schema";

const TABLES = [
  "users",
  "sessions",
  "rate_limits",
  "audit_log",
  "tasks",
  "bids",
  "deliveries",
  "task_events",
  "messages",
  "disputes",
  "ratings",
  "files",
  "ai_connections",
  "ledger_tx",
  "ledger_entries",
  "purchases",
  "payouts",
  "notifications",
  "ai_runs",
  "webhook_events",
];

const rls = `
-- ---------------------------------------------------------------------------
-- Row level security. The application talks to Postgres with the service role
-- (server side only). Browser clients get no direct table access at all, which
-- keeps the token ledger and the sealed AI key vault unreachable from the client.
-- ---------------------------------------------------------------------------

${TABLES.map((table) => `alter table ${table} enable row level security;`).join("\n")}

${TABLES.map((table) => `revoke all on ${table} from anon, authenticated;`).join("\n")}

${TABLES.map((table) => `grant all on ${table} to service_role;`).join("\n")}

grant usage, select on all sequences in schema public to service_role;

-- Read only reporting access for a dashboard role, if you create one:
-- grant select on tasks, ledger_entries, ledger_tx to dashboard_reader;
`;

const header = `-- TokenForge initial schema for Supabase Postgres.
-- Generated from src/lib/db/schema.ts by: npx tsx scripts/export-migration.ts
-- Apply with: supabase db push, or paste into the Supabase SQL editor.
-- The same statements run automatically against embedded PGlite in local mode.

`;

const target = path.join(process.cwd(), "supabase", "migrations");
mkdirSync(target, { recursive: true });
writeFileSync(path.join(target, "0001_init.sql"), header + SCHEMA_SQL + rls);
console.log(`Wrote ${path.join(target, "0001_init.sql")}`);