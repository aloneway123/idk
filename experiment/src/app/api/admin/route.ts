import { apiRoute, ApiError, ok, readJson } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { getDb, iso, num } from "@/lib/db";
import { ledgerIntegrity } from "@/lib/ledger";
import { grantTokens, settlePayout } from "@/lib/payments";
import { marketplaceStats, resolveDispute } from "@/lib/tasks";
import { audit, notify } from "@/lib/notify";
import { adminActionSchema } from "@/lib/validation";

export const GET = apiRoute(async (_req, ctx) => {
  requireUser(ctx.user);
  const db = await getDb();
  const [stats, integrity] = await Promise.all([marketplaceStats(), ledgerIntegrity()]);
  const disputes = await db.query<Record<string, unknown>>(
    `select d.id, d.reason, d.created_at, d.status, t.id as task_id, t.title, t.escrow_tokens,
            ru.display_name as requester, pu.display_name as provider
     from disputes d join tasks t on t.id = d.task_id
     join users ru on ru.id = t.requester_id
     left join users pu on pu.id = t.assigned_provider_id
     where d.status = 'open' order by d.created_at desc limit 50`,
  );
  const payouts = await db.query<Record<string, unknown>>(
    `select p.*, u.display_name, u.handle from payouts p join users u on u.id = p.user_id
     where p.status in ('requested','processing') order by p.created_at desc limit 50`,
  );
  const users = await db.query<Record<string, unknown>>(
    `select id, email, display_name, handle, role, status, created_at from users order by created_at desc limit 50`,
  );
  const logs = await db.query<Record<string, unknown>>(
    `select a.id, a.action, a.entity, a.entity_id, a.ip, a.created_at, u.handle
     from audit_log a left join users u on u.id = a.user_id order by a.id desc limit 60`,
  );
  const runs = await db.query<Record<string, unknown>>(
    `select mode, status, count(*) as count, coalesce(sum(cost_tokens),0) as cost from ai_runs group by mode, status`,
  );
  return ok({
    stats,
    integrity,
    disputes: disputes.map((d) => ({
      id: String(d.id),
      taskId: String(d.task_id),
      title: String(d.title),
      reason: String(d.reason),
      escrowTokens: num(d.escrow_tokens),
      requester: String(d.requester),
      provider: d.provider ? String(d.provider) : null,
      createdAt: iso(d.created_at),
    })),
    payouts: payouts.map((p) => ({
      id: String(p.id),
      displayName: String(p.display_name),
      handle: String(p.handle),
      tokens: num(p.tokens),
      amountCents: num(p.amount_cents),
      method: String(p.method),
      destination: String(p.destination ?? ""),
      status: String(p.status),
      createdAt: iso(p.created_at),
    })),
    users: users.map((u) => ({
      id: String(u.id),
      email: String(u.email),
      displayName: String(u.display_name),
      handle: String(u.handle),
      role: String(u.role),
      status: String(u.status),
      createdAt: iso(u.created_at),
    })),
    logs: logs.map((l) => ({
      id: num(l.id),
      action: String(l.action),
      entity: String(l.entity),
      entityId: String(l.entity_id),
      ip: String(l.ip),
      handle: l.handle ? String(l.handle) : null,
      createdAt: iso(l.created_at),
    })),
    runs: runs.map((r) => ({ mode: String(r.mode), status: String(r.status), count: num(r.count), cost: num(r.cost) })),
  });
}, { admin: true });

export const POST = apiRoute(
  async (req, ctx) => {
    const admin = requireUser(ctx.user);
    const input = await readJson(req, adminActionSchema);
    const db = await getDb();

    if (input.action === "suspend" || input.action === "reinstate") {
      if (!input.userId) throw new ApiError(422, "userId is required", "validation");
      if (input.userId === admin.id) throw new ApiError(400, "You cannot suspend yourself", "self_action");
      const status = input.action === "suspend" ? "suspended" : "active";
      await db.query(`update users set status = $1 where id = $2`, [status, input.userId]);
      if (status === "suspended") await db.query(`delete from sessions where user_id = $1`, [input.userId]);
      await audit(db, { userId: admin.id, action: `admin.${input.action}`, entity: "user", entityId: input.userId, ip: ctx.ip });
      return ok({ ok: true });
    }

    if (input.action === "grant_tokens") {
      if (!input.userId || !input.tokens) throw new ApiError(422, "userId and tokens are required", "validation");
      await db.tx(async (q) => {
        await grantTokens(q, input.userId!, input.tokens!, "admin_grant", input.note || "Admin grant", "user", input.userId!);
        await notify(q, input.userId!, "tokens", "Tokens granted", `${input.tokens} tokens added by support`, "/wallet");
      });
      await audit(db, { userId: admin.id, action: "admin.grant", entity: "user", entityId: input.userId, ip: ctx.ip, meta: { tokens: input.tokens } });
      return ok({ ok: true });
    }

    if (input.action === "resolve_dispute") {
      if (!input.taskId || !input.resolution) throw new ApiError(422, "taskId and resolution are required", "validation");
      const task = await resolveDispute(admin, input.taskId, input.resolution, input.note || "Resolved by support");
      return ok({ task });
    }

    if (input.action === "mark_payout") {
      if (!input.payoutId || !input.payoutStatus) throw new ApiError(422, "payoutId and payoutStatus are required", "validation");
      const payout = await settlePayout(input.payoutId, input.payoutStatus, input.note || `Marked ${input.payoutStatus} by support`);
      await audit(db, { userId: admin.id, action: "admin.payout", entity: "payout", entityId: input.payoutId, ip: ctx.ip, meta: { status: input.payoutStatus } });
      return ok({ payout });
    }

    throw new ApiError(400, "Unknown admin action", "bad_action");
  },
  { admin: true, rate: { limit: 120, windowSec: 600 } },
);