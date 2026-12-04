import type Stripe from "stripe";
import { getDb, iso, num, type Queryable } from "./db";
import { newId } from "./crypto";
import { ApiError } from "./http";
import { accounts, assertSpendable, postTx } from "./ledger";
import { audit, notify } from "./notify";
import { config, flags, TOKEN_PACKS, tokensToCents } from "./config";
import type { Payout, Purchase, User } from "@/types";

let client: Stripe | null = null;

export async function stripeClient(): Promise<Stripe | null> {
  if (!flags.stripe) return null;
  if (client) return client;
  const StripeCtor = (await import("stripe")).default;
  client = new StripeCtor(process.env.STRIPE_SECRET_KEY as string);
  return client;
}

export function rowToPurchase(row: Record<string, unknown>): Purchase {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    tokens: num(row.tokens),
    amountCents: num(row.amount_cents),
    currency: String(row.currency),
    provider: String(row.provider),
    providerRef: String(row.provider_ref ?? ""),
    status: String(row.status) as Purchase["status"],
    createdAt: iso(row.created_at),
    paidAt: row.paid_at ? iso(row.paid_at) : null,
  };
}

export function rowToPayout(row: Record<string, unknown>): Payout {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    tokens: num(row.tokens),
    amountCents: num(row.amount_cents),
    method: row.method === "stripe_connect" ? "stripe_connect" : "manual",
    destination: String(row.destination ?? ""),
    status: String(row.status) as Payout["status"],
    note: String(row.note ?? ""),
    createdAt: iso(row.created_at),
    processedAt: row.processed_at ? iso(row.processed_at) : null,
  };
}

export async function grantTokens(
  q: Queryable,
  userId: string,
  tokens: number,
  kind: string,
  memo: string,
  refType = "",
  refId = "",
): Promise<void> {
  await postTx(q, {
    kind,
    refType,
    refId,
    actorId: userId,
    memo,
    postings: [
      { account: accounts.mint(kind), amount: -tokens },
      { account: accounts.wallet(userId), amount: tokens },
    ],
  });
}

export async function fulfillPurchase(purchaseId: string, providerRef: string): Promise<Purchase> {
  const db = await getDb();
  return db.tx(async (q) => {
    const rows = await q.query<Record<string, unknown>>(`select * from purchases where id = $1 for update`, [purchaseId]);
    if (!rows[0]) throw new ApiError(404, "Purchase not found", "not_found");
    const purchase = rowToPurchase(rows[0]);
    if (purchase.status === "paid") return purchase;
    await q.query(
      `update purchases set status = 'paid', provider_ref = $1, paid_at = now() where id = $2`,
      [providerRef, purchaseId],
    );
    await grantTokens(q, purchase.userId, purchase.tokens, "purchase", `Token pack purchase`, "purchase", purchaseId);
    await notify(q, purchase.userId, "tokens", "Tokens added", `${purchase.tokens} tokens are in your wallet`, "/wallet");
    await audit(q, { userId: purchase.userId, action: "purchase.fulfill", entity: "purchase", entityId: purchaseId, meta: { tokens: purchase.tokens } });
    const updated = await q.query<Record<string, unknown>>(`select * from purchases where id = $1`, [purchaseId]);
    return rowToPurchase(updated[0]);
  });
}

export interface CheckoutResult {
  url: string;
  purchaseId: string;
  mode: "stripe" | "sandbox";
}

export async function startCheckout(user: User, packId: string): Promise<CheckoutResult> {
  const pack = TOKEN_PACKS.find((p) => p.id === packId);
  if (!pack) throw new ApiError(404, "Unknown token pack", "not_found");
  const db = await getDb();
  const purchaseId = newId();
  const totalTokens = pack.tokens + pack.bonus;
  const stripe = await stripeClient();

  await db.query(
    `insert into purchases (id, user_id, tokens, amount_cents, currency, provider, status)
     values ($1,$2,$3,$4,'usd',$5,'pending')`,
    [purchaseId, user.id, totalTokens, pack.priceCents, stripe ? "stripe" : "demo"],
  );

  if (!stripe) {
    await fulfillPurchase(purchaseId, `sandbox_${purchaseId}`);
    return { url: `/wallet?purchased=${purchaseId}`, purchaseId, mode: "sandbox" };
  }

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer_email: user.email,
    client_reference_id: purchaseId,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: pack.priceCents,
          product_data: {
            name: `${config.appName} ${pack.name} pack`,
            description: `${totalTokens.toLocaleString()} tokens${pack.bonus ? ` (includes ${pack.bonus} bonus)` : ""}`,
          },
        },
      },
    ],
    metadata: { purchaseId, userId: user.id, tokens: String(totalTokens) },
    success_url: `${flags.appUrl}/wallet?purchased=${purchaseId}`,
    cancel_url: `${flags.appUrl}/wallet?cancelled=1`,
  });
  await db.query(`update purchases set provider_ref = $1 where id = $2`, [session.id, purchaseId]);
  return { url: session.url ?? `/wallet`, purchaseId, mode: "stripe" };
}

export async function handleStripeWebhook(rawBody: string, signature: string): Promise<{ received: boolean; type: string }> {
  const stripe = await stripeClient();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret) throw new ApiError(400, "Stripe webhooks are not configured", "not_configured");
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, secret);
  } catch {
    throw new ApiError(400, "Invalid webhook signature", "bad_signature");
  }
  const db = await getDb();
  const seen = await db.query(`select id from webhook_events where id = $1`, [event.id]);
  if (seen.length) return { received: true, type: event.type };

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const session = event.data.object as Stripe.Checkout.Session;
    const purchaseId = session.metadata?.purchaseId ?? session.client_reference_id ?? "";
    if (purchaseId) await fulfillPurchase(purchaseId, session.id);
  }
  if (event.type === "checkout.session.async_payment_failed" || event.type === "checkout.session.expired") {
    const session = event.data.object as Stripe.Checkout.Session;
    const purchaseId = session.metadata?.purchaseId ?? session.client_reference_id ?? "";
    if (purchaseId) {
      await db.query(`update purchases set status = 'failed' where id = $1 and status = 'pending'`, [purchaseId]);
    }
  }
  await db.query(`insert into webhook_events (id, type, payload) values ($1,$2,$3) on conflict (id) do nothing`, [
    event.id,
    event.type,
    JSON.stringify({ object: "redacted" }),
  ]);
  return { received: true, type: event.type };
}

export async function startConnectOnboarding(user: User): Promise<{ url: string; mode: "stripe" | "sandbox" }> {
  const stripe = await stripeClient();
  const db = await getDb();
  if (!stripe) {
    await db.query(`update users set stripe_account_id = $1 where id = $2`, [`sandbox_acct_${user.id.slice(0, 8)}`, user.id]);
    return { url: "/wallet?connected=sandbox", mode: "sandbox" };
  }
  let accountId = user.stripeAccountId;
  if (!accountId) {
    const account = await stripe.accounts.create({
      type: "express",
      email: user.email,
      capabilities: { transfers: { requested: true } },
      business_profile: { name: user.displayName, product_description: "Creative AI services on TokenForge" },
    });
    accountId = account.id;
    await db.query(`update users set stripe_account_id = $1 where id = $2`, [accountId, user.id]);
  }
  const link = await stripe.accountLinks.create({
    account: accountId,
    type: "account_onboarding",
    refresh_url: `${flags.appUrl}/wallet?connect=refresh`,
    return_url: `${flags.appUrl}/wallet?connected=1`,
  });
  return { url: link.url, mode: "stripe" };
}

export async function requestPayout(
  user: User,
  input: { tokens: number; method: "manual" | "stripe_connect"; destination: string },
): Promise<Payout> {
  const db = await getDb();
  const payoutId = newId();
  const cents = tokensToCents(input.tokens);
  const stripe = await stripeClient();

  if (input.method === "stripe_connect" && !user.stripeAccountId) {
    throw new ApiError(400, "Connect a payout account first", "no_payout_account");
  }

  await db.tx(async (q) => {
    await assertSpendable(q, user.id, input.tokens);
    await q.query(
      `insert into payouts (id, user_id, tokens, amount_cents, method, destination, status)
       values ($1,$2,$3,$4,$5,$6,'requested')`,
      [payoutId, user.id, input.tokens, cents, input.method, input.destination || user.stripeAccountId || ""],
    );
    await postTx(q, {
      kind: "payout_request",
      refType: "payout",
      refId: payoutId,
      actorId: user.id,
      memo: `Cash out ${input.tokens} tokens`,
      postings: [
        { account: accounts.wallet(user.id), amount: -input.tokens },
        { account: accounts.payoutClearing(), amount: input.tokens },
      ],
    });
    await notify(q, user.id, "payout", "Payout requested", `${input.tokens} tokens queued for cash out`, "/wallet");
    const admins = await q.query<{ id: string }>(`select id from users where role = 'admin'`);
    for (const admin of admins) {
      await notify(q, admin.id, "payout_admin", "Payout awaiting settlement", `${user.displayName} - ${input.tokens} tokens`, "/admin");
    }
  });

  if (input.method === "stripe_connect" && stripe && user.stripeAccountId) {
    try {
      const transfer = await stripe.transfers.create({
        amount: cents,
        currency: "usd",
        destination: user.stripeAccountId,
        metadata: { payoutId, userId: user.id },
      });
      await settlePayout(payoutId, "paid", `Stripe transfer ${transfer.id}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Transfer failed";
      await db.query(`update payouts set note = $1 where id = $2`, [message.slice(0, 300), payoutId]);
    }
  }

  const rows = await db.query<Record<string, unknown>>(`select * from payouts where id = $1`, [payoutId]);
  return rowToPayout(rows[0]);
}

export async function settlePayout(payoutId: string, status: "processing" | "paid" | "rejected", note: string): Promise<Payout> {
  const db = await getDb();
  return db.tx(async (q) => {
    const rows = await q.query<Record<string, unknown>>(`select * from payouts where id = $1 for update`, [payoutId]);
    if (!rows[0]) throw new ApiError(404, "Payout not found", "not_found");
    const payout = rowToPayout(rows[0]);
    if (payout.status === "paid" || payout.status === "rejected") {
      throw new ApiError(409, "That payout is already settled", "settled");
    }
    if (status === "paid") {
      await postTx(q, {
        kind: "payout_paid",
        refType: "payout",
        refId: payoutId,
        memo: note || "Payout settled",
        postings: [
          { account: accounts.payoutClearing(), amount: -payout.tokens },
          { account: "cash:out", amount: payout.tokens },
        ],
      });
    } else if (status === "rejected") {
      await postTx(q, {
        kind: "payout_rejected",
        refType: "payout",
        refId: payoutId,
        memo: note || "Payout rejected, tokens returned",
        postings: [
          { account: accounts.payoutClearing(), amount: -payout.tokens },
          { account: accounts.wallet(payout.userId), amount: payout.tokens },
        ],
      });
    }
    await q.query(
      `update payouts set status = $1, note = $2, processed_at = case when $1 = 'processing' then null else now() end where id = $3`,
      [status, note.slice(0, 300), payoutId],
    );
    await notify(q, payout.userId, "payout", `Payout ${status}`, note.slice(0, 200), "/wallet");
    const updated = await q.query<Record<string, unknown>>(`select * from payouts where id = $1`, [payoutId]);
    return rowToPayout(updated[0]);
  });
}

export async function listPurchases(userId: string, limit = 20): Promise<Purchase[]> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(
    `select * from purchases where user_id = $1 order by created_at desc limit $2`,
    [userId, limit],
  );
  return rows.map(rowToPurchase);
}

export async function listPayouts(userId: string, limit = 20): Promise<Payout[]> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(
    `select * from payouts where user_id = $1 order by created_at desc limit $2`,
    [userId, limit],
  );
  return rows.map(rowToPayout);
}