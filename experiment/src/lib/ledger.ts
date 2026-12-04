import { getDb, iso, num, type Queryable } from "./db";
import { newId } from "./crypto";
import { ApiError } from "./http";
import type { LedgerEntry, WalletSummary } from "@/types";

export const accounts = {
  wallet: (userId: string) => `wallet:${userId}`,
  escrow: (taskId: string) => `escrow:${taskId}`,
  mint: (source: string) => `mint:${source}`,
  fees: () => "platform:fees",
  compute: () => "platform:compute",
  payoutClearing: () => "payouts:clearing",
};

export interface Posting {
  account: string;
  amount: number;
}

export interface TxInput {
  kind: string;
  postings: Posting[];
  refType?: string;
  refId?: string;
  actorId?: string | null;
  memo?: string;
}

export async function postTx(q: Queryable, input: TxInput): Promise<string> {
  const postings = input.postings.filter((p) => p.amount !== 0);
  if (postings.length < 2) {
    throw new ApiError(400, "A ledger transaction needs at least two postings", "ledger_invalid");
  }
  const total = postings.reduce((sum, p) => sum + p.amount, 0);
  if (total !== 0) {
    throw new ApiError(500, "Ledger transaction is not balanced", "ledger_unbalanced");
  }
  for (const posting of postings) {
    if (!Number.isSafeInteger(posting.amount)) {
      throw new ApiError(400, "Token amounts must be whole numbers", "ledger_invalid");
    }
  }
  const txId = newId();
  await q.query(
    `insert into ledger_tx (id, kind, ref_type, ref_id, actor_id, memo) values ($1,$2,$3,$4,$5,$6)`,
    [txId, input.kind, input.refType ?? "", input.refId ?? "", input.actorId ?? null, input.memo ?? ""],
  );
  for (const posting of postings) {
    await q.query(`insert into ledger_entries (tx_id, account, amount) values ($1,$2,$3)`, [
      txId,
      posting.account,
      posting.amount,
    ]);
  }
  return txId;
}

export async function balance(q: Queryable, account: string): Promise<number> {
  const rows = await q.query<{ total: unknown }>(
    `select coalesce(sum(amount), 0) as total from ledger_entries where account = $1`,
    [account],
  );
  return num(rows[0]?.total);
}

export async function assertSpendable(q: Queryable, userId: string, amount: number): Promise<void> {
  const available = await balance(q, accounts.wallet(userId));
  if (available < amount) {
    throw new ApiError(402, `Not enough tokens. You need ${amount - available} more.`, "insufficient_tokens", {
      available,
      required: amount,
    });
  }
}

export async function walletSummary(userId: string): Promise<WalletSummary> {
  const db = await getDb();
  const wallet = accounts.wallet(userId);
  const rows = await db.query<{ kind: string; sign: number; total: unknown }>(
    `select t.kind as kind, case when e.amount > 0 then 1 else -1 end as sign, coalesce(sum(abs(e.amount)),0) as total
     from ledger_entries e join ledger_tx t on t.id = e.tx_id
     where e.account = $1 group by t.kind, sign`,
    [wallet],
  );
  const heldRows = await db.query<{ total: unknown }>(
    `select coalesce(sum(e.amount),0) as total
     from ledger_entries e join tasks t on e.account = 'escrow:' || t.id::text
     where t.requester_id = $1 and t.status in ('open','assigned','delivered','revision','disputed')`,
    [userId],
  );
  const sum = (kinds: string[], sign: number) =>
    rows.filter((r) => kinds.includes(r.kind) && num(r.sign) === sign).reduce((acc, r) => acc + num(r.total), 0);

  const available = await balance(db, wallet);
  return {
    available,
    held: num(heldRows[0]?.total),
    lifetimeEarned: sum(["escrow_release"], 1),
    lifetimeSpent: sum(["escrow_hold"], -1),
    lifetimePurchased: sum(["purchase", "welcome_grant", "admin_grant"], 1),
    lifetimeWithdrawn: sum(["payout_request"], -1),
  };
}

export async function userLedger(userId: string, limit = 60): Promise<LedgerEntry[]> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(
    `select e.id, e.tx_id, e.account, e.amount, e.created_at, t.kind, t.memo
     from ledger_entries e join ledger_tx t on t.id = e.tx_id
     where e.account = $1
        or e.account in (select 'escrow:' || id::text from tasks where requester_id = $2 or assigned_provider_id = $2)
     order by e.id desc limit $3`,
    [accounts.wallet(userId), userId, limit],
  );
  return rows.map((r) => ({
    id: num(r.id),
    txId: String(r.tx_id),
    account: String(r.account),
    amount: num(r.amount),
    createdAt: iso(r.created_at),
    kind: String(r.kind ?? ""),
    memo: String(r.memo ?? ""),
  }));
}

export async function ledgerIntegrity(): Promise<{ balanced: boolean; total: number; accounts: number }> {
  const db = await getDb();
  const rows = await db.query<{ total: unknown; accounts: unknown }>(
    `select coalesce(sum(amount),0) as total, count(distinct account) as accounts from ledger_entries`,
  );
  const total = num(rows[0]?.total);
  return { balanced: total === 0, total, accounts: num(rows[0]?.accounts) };
}