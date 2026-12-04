import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export async function freshDatabase() {
  process.env.PGLITE_DIR = mkdtempSync(path.join(tmpdir(), "tokenforge-test-"));
  const db = await import("@/lib/db");
  const auth = await import("@/lib/auth");
  const ledger = await import("@/lib/ledger");
  const tasks = await import("@/lib/tasks");
  const payments = await import("@/lib/payments");
  const crypto = await import("@/lib/crypto");
  const notify = await import("@/lib/notify");
  const ai = await import("@/lib/ai");
  await db.getDb();
  return { db, auth, ledger, tasks, payments, crypto, notify, ai };
}

export type Fresh = Awaited<ReturnType<typeof freshDatabase>>;