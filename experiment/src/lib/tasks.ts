import { getDb, iso, isoOrNull, json, num, strArray, type Queryable } from "./db";
import { newId } from "./crypto";
import { ApiError } from "./http";
import { accounts, assertSpendable, postTx } from "./ledger";
import { audit, notify } from "./notify";
import { publicUser, publicUsers } from "./users";
import { findUserById } from "./auth";
import { runsForTask } from "./ai";
import { config, platformFee } from "./config";
import type {
  Bid,
  Delivery,
  Message,
  PublicUser,
  Task,
  TaskEvent,
  TaskFile,
  TaskStatus,
  TaskWithPeople,
  User,
} from "@/types";

export function rowToTask(row: Record<string, unknown>): Task {
  return {
    id: String(row.id),
    requesterId: String(row.requester_id),
    title: String(row.title),
    category: String(row.category),
    brief: String(row.brief),
    deliverables: String(row.deliverables ?? ""),
    tags: strArray(row.tags),
    referenceUrls: strArray(row.reference_urls),
    budgetTokens: num(row.budget_tokens),
    computeMode: row.compute_mode === "platform" ? "platform" : "byok",
    modelPref: String(row.model_pref ?? ""),
    status: String(row.status) as TaskStatus,
    assignedProviderId: row.assigned_provider_id ? String(row.assigned_provider_id) : null,
    acceptedBidId: row.accepted_bid_id ? String(row.accepted_bid_id) : null,
    escrowTokens: num(row.escrow_tokens),
    revisionCount: num(row.revision_count),
    maxRevisions: num(row.max_revisions),
    deadlineAt: isoOrNull(row.deadline_at),
    views: num(row.views),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    completedAt: isoOrNull(row.completed_at),
  };
}

export function rowToBid(row: Record<string, unknown>): Bid {
  return {
    id: String(row.id),
    taskId: String(row.task_id),
    providerId: String(row.provider_id),
    amountTokens: num(row.amount_tokens),
    pitch: String(row.pitch),
    etaHours: num(row.eta_hours),
    status: String(row.status) as Bid["status"],
    createdAt: iso(row.created_at),
  };
}

export function rowToDelivery(row: Record<string, unknown>): Delivery {
  return {
    id: String(row.id),
    taskId: String(row.task_id),
    providerId: String(row.provider_id),
    version: num(row.version),
    summary: String(row.summary ?? ""),
    content: String(row.content),
    artifactUrls: strArray(row.artifact_urls),
    usage: json<Record<string, unknown>>(row.usage, {}),
    createdAt: iso(row.created_at),
  };
}

async function addEvent(
  q: Queryable,
  taskId: string,
  actorId: string | null,
  kind: string,
  note = "",
  meta: Record<string, unknown> = {},
): Promise<void> {
  await q.query(
    `insert into task_events (id, task_id, actor_id, kind, note, meta) values ($1,$2,$3,$4,$5,$6)`,
    [newId(), taskId, actorId, kind, note.slice(0, 2000), JSON.stringify(meta)],
  );
}

async function lockTask(q: Queryable, taskId: string): Promise<Task> {
  const rows = await q.query<Record<string, unknown>>(`select * from tasks where id = $1 for update`, [taskId]);
  if (!rows[0]) throw new ApiError(404, "That task no longer exists", "not_found");
  return rowToTask(rows[0]);
}

export interface CreateTaskInput {
  title: string;
  category: string;
  brief: string;
  deliverables: string;
  tags: string[];
  referenceUrls: string[];
  budgetTokens: number;
  computeMode: "byok" | "platform";
  modelPref: string;
  deadlineHours?: number;
  maxRevisions: number;
}

export async function createTask(user: User, input: CreateTaskInput, ip = ""): Promise<Task> {
  const db = await getDb();
  return db.tx(async (q) => {
    await assertSpendable(q, user.id, input.budgetTokens);
    const id = newId();
    const deadline = input.deadlineHours ? new Date(Date.now() + input.deadlineHours * 3600_000).toISOString() : null;
    await q.query(
      `insert into tasks (id, requester_id, title, category, brief, deliverables, tags, reference_urls,
        budget_tokens, compute_mode, model_pref, max_revisions, deadline_at, escrow_tokens)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [
        id,
        user.id,
        input.title.trim(),
        input.category,
        input.brief.trim(),
        input.deliverables.trim(),
        input.tags,
        input.referenceUrls,
        input.budgetTokens,
        input.computeMode,
        input.modelPref,
        input.maxRevisions,
        deadline,
        input.budgetTokens,
      ],
    );
    await postTx(q, {
      kind: "escrow_hold",
      refType: "task",
      refId: id,
      actorId: user.id,
      memo: `Escrow for "${input.title.trim().slice(0, 60)}"`,
      postings: [
        { account: accounts.wallet(user.id), amount: -input.budgetTokens },
        { account: accounts.escrow(id), amount: input.budgetTokens },
      ],
    });
    await addEvent(q, id, user.id, "created", "", { budget: input.budgetTokens, mode: input.computeMode });
    await audit(q, { userId: user.id, action: "task.create", entity: "task", entityId: id, ip });
    return (await lockTask(q, id));
  });
}

export async function updateTask(
  user: User,
  taskId: string,
  patch: { title?: string; brief?: string; deliverables?: string; tags?: string[]; referenceUrls?: string[]; budgetTokens?: number; deadlineHours?: number },
): Promise<Task> {
  const db = await getDb();
  return db.tx(async (q) => {
    const task = await lockTask(q, taskId);
    if (task.requesterId !== user.id) throw new ApiError(403, "Only the task owner can edit", "forbidden");
    if (task.status !== "open") throw new ApiError(409, "Work has started, so the brief is locked", "locked");

    const sets: string[] = ["updated_at = now()"];
    const params: unknown[] = [];
    const add = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };
    if (patch.title !== undefined) add("title", patch.title.trim());
    if (patch.brief !== undefined) add("brief", patch.brief.trim());
    if (patch.deliverables !== undefined) add("deliverables", patch.deliverables.trim());
    if (patch.tags !== undefined) add("tags", patch.tags);
    if (patch.referenceUrls !== undefined) add("reference_urls", patch.referenceUrls);
    if (patch.deadlineHours !== undefined) {
      add("deadline_at", new Date(Date.now() + patch.deadlineHours * 3600_000).toISOString());
    }
    if (patch.budgetTokens !== undefined && patch.budgetTokens !== task.budgetTokens) {
      const delta = patch.budgetTokens - task.escrowTokens;
      if (delta > 0) await assertSpendable(q, user.id, delta);
      await postTx(q, {
        kind: "escrow_adjust",
        refType: "task",
        refId: taskId,
        actorId: user.id,
        memo: "Budget updated while task was open",
        postings: [
          { account: accounts.wallet(user.id), amount: -delta },
          { account: accounts.escrow(taskId), amount: delta },
        ],
      });
      add("budget_tokens", patch.budgetTokens);
      add("escrow_tokens", patch.budgetTokens);
    }
    params.push(taskId);
    await q.query(`update tasks set ${sets.join(", ")} where id = $${params.length}`, params);
    await addEvent(q, taskId, user.id, "updated");
    return lockTask(q, taskId);
  });
}

export interface TaskQuery {
  q?: string;
  category?: string;
  status?: string;
  mode?: string;
  min?: number;
  max?: number;
  sort: "newest" | "budget" | "ending";
  page: number;
  mine?: "requester" | "provider" | "all";
  viewerId?: string;
}

export async function listTasks(query: TaskQuery): Promise<{ tasks: TaskWithPeople[]; total: number; pages: number }> {
  const db = await getDb();
  const where: string[] = [];
  const params: unknown[] = [];
  const push = (clause: string, value: unknown) => {
    params.push(value);
    where.push(clause.replace("?", `$${params.length}`));
  };

  if (query.mine && query.viewerId) {
    if (query.mine === "requester") push("t.requester_id = ?", query.viewerId);
    else if (query.mine === "provider") push("t.assigned_provider_id = ?", query.viewerId);
    else {
      params.push(query.viewerId, query.viewerId);
      where.push(`(t.requester_id = $${params.length - 1} or t.assigned_provider_id = $${params.length})`);
    }
  } else {
    where.push("t.status in ('open','assigned','delivered','revision','completed')");
  }
  if (query.status && query.status !== "all") push("t.status = ?", query.status);
  if (query.category && query.category !== "all") push("t.category = ?", query.category);
  if (query.mode && query.mode !== "all") push("t.compute_mode = ?", query.mode);
  if (query.min) push("t.budget_tokens >= ?", query.min);
  if (query.max) push("t.budget_tokens <= ?", query.max);
  if (query.q) {
    params.push(`%${query.q.toLowerCase()}%`);
    const idx = params.length;
    where.push(`(lower(t.title) like $${idx} or lower(t.brief) like $${idx} or lower(t.deliverables) like $${idx})`);
  }
  const whereSql = where.length ? `where ${where.join(" and ")}` : "";
  const order =
    query.sort === "budget"
      ? "order by t.budget_tokens desc, t.created_at desc"
      : query.sort === "ending"
        ? "order by t.deadline_at asc nulls last, t.created_at desc"
        : "order by t.created_at desc";

  const countRows = await db.query<{ count: unknown }>(`select count(*) as count from tasks t ${whereSql}`, params);
  const total = num(countRows[0]?.count);
  const pages = Math.max(1, Math.ceil(total / config.pageSize));
  const page = Math.min(query.page, pages);
  params.push(config.pageSize, (page - 1) * config.pageSize);
  const rows = await db.query<Record<string, unknown>>(
    `select t.*,
      (select count(*) from bids b where b.task_id = t.id and b.status <> 'withdrawn') as bid_count,
      (select count(*) from files f where f.task_id = t.id) as file_count
     from tasks t ${whereSql} ${order} limit $${params.length - 1} offset $${params.length}`,
    params,
  );
  const tasks = rows.map((r) => ({
    ...rowToTask(r),
    bidCount: num(r.bid_count),
    fileCount: num(r.file_count),
  }));
  const people = await publicUsers(tasks.flatMap((t) => [t.requesterId, t.assignedProviderId ?? ""]));
  const hydrated = tasks.map((t) => ({
    ...t,
    requester: people.get(t.requesterId) ?? fallbackPerson(t.requesterId),
    provider: t.assignedProviderId ? people.get(t.assignedProviderId) ?? null : null,
  }));
  return { tasks: hydrated, total, pages };
}

function fallbackPerson(id: string): PublicUser {
  return {
    id,
    displayName: "Unknown",
    handle: "unknown",
    bio: "",
    skills: [],
    avatarHue: 200,
    createdAt: new Date().toISOString(),
    rating: 0,
    ratingCount: 0,
    completedJobs: 0,
  };
}

export async function getTaskRow(taskId: string): Promise<Task | null> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(`select * from tasks where id = $1`, [taskId]);
  return rows[0] ? rowToTask(rows[0]) : null;
}

export async function bidsForTask(taskId: string): Promise<Bid[]> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(
    `select * from bids where task_id = $1 order by created_at desc`,
    [taskId],
  );
  const bids = rows.map(rowToBid);
  const people = await publicUsers(bids.map((b) => b.providerId));
  return bids.map((b) => ({ ...b, provider: people.get(b.providerId) }));
}

export async function deliveriesForTask(taskId: string): Promise<Delivery[]> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(
    `select * from deliveries where task_id = $1 order by version desc`,
    [taskId],
  );
  return rows.map(rowToDelivery);
}

export async function eventsForTask(taskId: string): Promise<TaskEvent[]> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(
    `select * from task_events where task_id = $1 order by created_at asc`,
    [taskId],
  );
  return rows.map((r) => ({
    id: String(r.id),
    taskId: String(r.task_id),
    actorId: r.actor_id ? String(r.actor_id) : null,
    kind: String(r.kind),
    note: String(r.note ?? ""),
    meta: json<Record<string, unknown>>(r.meta, {}),
    createdAt: iso(r.created_at),
  }));
}

export async function messagesForTask(taskId: string): Promise<Message[]> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(
    `select * from messages where task_id = $1 order by created_at asc`,
    [taskId],
  );
  const messages = rows.map((r) => ({
    id: String(r.id),
    taskId: String(r.task_id),
    senderId: String(r.sender_id),
    body: String(r.body),
    createdAt: iso(r.created_at),
  }));
  const people = await publicUsers(messages.map((m) => m.senderId));
  return messages.map((m) => ({ ...m, sender: people.get(m.senderId) }));
}

export async function filesForTask(taskId: string): Promise<TaskFile[]> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(
    `select id, owner_id, task_id, name, mime, size_bytes, created_at from files where task_id = $1 order by created_at`,
    [taskId],
  );
  return rows.map((r) => ({
    id: String(r.id),
    ownerId: String(r.owner_id),
    taskId: r.task_id ? String(r.task_id) : null,
    name: String(r.name),
    mime: String(r.mime),
    sizeBytes: num(r.size_bytes),
    createdAt: iso(r.created_at),
  }));
}

export async function placeBid(user: User, taskId: string, input: { amountTokens: number; pitch: string; etaHours: number }): Promise<Bid> {
  const db = await getDb();
  return db.tx(async (q) => {
    const task = await lockTask(q, taskId);
    if (task.status !== "open") throw new ApiError(409, "This task is no longer accepting bids", "closed");
    if (task.requesterId === user.id) throw new ApiError(400, "You cannot bid on your own task", "self_bid");
    if (input.amountTokens > task.budgetTokens) {
      throw new ApiError(400, `Bid cannot exceed the budget of ${task.budgetTokens} tokens`, "over_budget");
    }
    const id = newId();
    await q.query(
      `insert into bids (id, task_id, provider_id, amount_tokens, pitch, eta_hours)
       values ($1,$2,$3,$4,$5,$6)
       on conflict (task_id, provider_id) do update
         set amount_tokens = excluded.amount_tokens, pitch = excluded.pitch,
             eta_hours = excluded.eta_hours, status = 'pending', created_at = now()`,
      [id, taskId, user.id, input.amountTokens, input.pitch.trim(), input.etaHours],
    );
    const rows = await q.query<Record<string, unknown>>(`select * from bids where task_id = $1 and provider_id = $2`, [taskId, user.id]);
    await addEvent(q, taskId, user.id, "bid", `${input.amountTokens} tokens`, { bidId: String(rows[0].id) });
    await notify(q, task.requesterId, "bid", "New bid on your task", `${user.displayName} offered ${input.amountTokens} tokens`, `/tasks/${taskId}`);
    return rowToBid(rows[0]);
  });
}

export async function withdrawBid(user: User, taskId: string, bidId: string): Promise<void> {
  const db = await getDb();
  await db.tx(async (q) => {
    const rows = await q.query<Record<string, unknown>>(`select * from bids where id = $1 and task_id = $2`, [bidId, taskId]);
    if (!rows[0]) throw new ApiError(404, "Bid not found", "not_found");
    const bid = rowToBid(rows[0]);
    if (bid.providerId !== user.id) throw new ApiError(403, "Not your bid", "forbidden");
    if (bid.status === "accepted") throw new ApiError(409, "Accepted bids cannot be withdrawn", "locked");
    await q.query(`update bids set status = 'withdrawn' where id = $1`, [bidId]);
    await addEvent(q, taskId, user.id, "bid_withdrawn");
  });
}

export async function acceptBid(user: User, taskId: string, bidId: string): Promise<Task> {
  const db = await getDb();
  return db.tx(async (q) => {
    const task = await lockTask(q, taskId);
    if (task.requesterId !== user.id) throw new ApiError(403, "Only the task owner can accept a bid", "forbidden");
    if (task.status !== "open") throw new ApiError(409, "This task already has a provider", "closed");
    const rows = await q.query<Record<string, unknown>>(`select * from bids where id = $1 and task_id = $2`, [bidId, taskId]);
    if (!rows[0]) throw new ApiError(404, "Bid not found", "not_found");
    const bid = rowToBid(rows[0]);
    if (bid.status !== "pending") throw new ApiError(409, "That bid is no longer available", "closed");

    const refund = task.budgetTokens - bid.amountTokens;
    if (refund > 0) {
      await postTx(q, {
        kind: "escrow_adjust",
        refType: "task",
        refId: taskId,
        actorId: user.id,
        memo: "Unused budget returned after accepting a lower bid",
        postings: [
          { account: accounts.escrow(taskId), amount: -refund },
          { account: accounts.wallet(user.id), amount: refund },
        ],
      });
    }
    await q.query(
      `update tasks set status = 'assigned', assigned_provider_id = $1, accepted_bid_id = $2,
        escrow_tokens = $3, budget_tokens = $3, updated_at = now() where id = $4`,
      [bid.providerId, bidId, bid.amountTokens, taskId],
    );
    await q.query(`update bids set status = 'accepted' where id = $1`, [bidId]);
    await q.query(`update bids set status = 'rejected' where task_id = $1 and id <> $2 and status = 'pending'`, [taskId, bidId]);
    await addEvent(q, taskId, user.id, "assigned", `${bid.amountTokens} tokens locked in escrow`, { providerId: bid.providerId });
    await notify(q, bid.providerId, "assigned", "You got the job", `Start work on "${task.title}"`, `/tasks/${taskId}`);
    const others = await q.query<{ provider_id: string }>(`select provider_id from bids where task_id = $1 and id <> $2`, [taskId, bidId]);
    for (const other of others) {
      await notify(q, other.provider_id, "bid_closed", "Another provider was chosen", task.title, `/tasks/${taskId}`);
    }
    return lockTask(q, taskId);
  });
}

export async function submitDelivery(
  user: User,
  taskId: string,
  input: { summary: string; content: string; artifactUrls: string[]; usage?: Record<string, unknown> },
): Promise<Delivery> {
  const db = await getDb();
  return db.tx(async (q) => {
    const task = await lockTask(q, taskId);
    if (task.assignedProviderId !== user.id) throw new ApiError(403, "Only the assigned provider can deliver", "forbidden");
    if (!["assigned", "revision"].includes(task.status)) {
      throw new ApiError(409, "This task is not waiting for a delivery", "closed");
    }
    const versionRows = await q.query<{ v: unknown }>(`select coalesce(max(version),0) as v from deliveries where task_id = $1`, [taskId]);
    const version = num(versionRows[0]?.v) + 1;
    const id = newId();
    await q.query(
      `insert into deliveries (id, task_id, provider_id, version, summary, content, artifact_urls, usage)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, taskId, user.id, version, input.summary.trim(), input.content, input.artifactUrls, JSON.stringify(input.usage ?? {})],
    );
    await q.query(`update tasks set status = 'delivered', updated_at = now() where id = $1`, [taskId]);
    await addEvent(q, taskId, user.id, "delivered", input.summary.trim(), { version });
    await notify(q, task.requesterId, "delivered", "Delivery ready for review", `Version ${version} of "${task.title}"`, `/tasks/${taskId}`);
    const rows = await q.query<Record<string, unknown>>(`select * from deliveries where id = $1`, [id]);
    return rowToDelivery(rows[0]);
  });
}

async function releaseEscrow(
  q: Queryable,
  task: Task,
  providerAmount: number,
  requesterAmount: number,
  feeAmount: number,
  kind: string,
  memo: string,
): Promise<void> {
  const postings = [{ account: accounts.escrow(task.id), amount: -(providerAmount + requesterAmount + feeAmount) }];
  if (providerAmount > 0) postings.push({ account: accounts.wallet(task.assignedProviderId ?? task.requesterId), amount: providerAmount });
  if (requesterAmount > 0) postings.push({ account: accounts.wallet(task.requesterId), amount: requesterAmount });
  if (feeAmount > 0) postings.push({ account: accounts.fees(), amount: feeAmount });
  await postTx(q, { kind, refType: "task", refId: task.id, actorId: task.requesterId, memo, postings });
}

export async function approveDelivery(
  user: User,
  taskId: string,
  opts: { stars?: number; comment?: string; note?: string; automatic?: boolean } = {},
): Promise<Task> {
  const db = await getDb();
  return db.tx(async (q) => {
    const task = await lockTask(q, taskId);
    if (!opts.automatic && task.requesterId !== user.id) {
      throw new ApiError(403, "Only the task owner can approve", "forbidden");
    }
    if (task.status !== "delivered") throw new ApiError(409, "There is no delivery waiting for approval", "closed");
    const amount = task.escrowTokens;
    const fee = platformFee(amount);
    const payout = amount - fee;
    await releaseEscrow(q, task, payout, 0, fee, "escrow_release", `Completed "${task.title.slice(0, 60)}"`);
    await q.query(
      `update tasks set status = 'completed', escrow_tokens = 0, completed_at = now(), updated_at = now() where id = $1`,
      [taskId],
    );
    if (task.assignedProviderId) {
      await notify(q, task.assignedProviderId, "paid", "Tokens released", `${payout} tokens landed in your wallet`, `/wallet`);
      if (opts.stars) {
        await q.query(
          `insert into ratings (id, task_id, rater_id, ratee_id, stars, comment) values ($1,$2,$3,$4,$5,$6)
           on conflict (task_id, rater_id) do update set stars = excluded.stars, comment = excluded.comment`,
          [newId(), taskId, task.requesterId, task.assignedProviderId, opts.stars, opts.comment ?? ""],
        );
      }
    }
    await addEvent(q, taskId, opts.automatic ? null : user.id, "completed", opts.note ?? (opts.automatic ? "Auto-released after review window" : ""), {
      released: payout,
      fee,
    });
    await audit(q, { userId: user.id, action: "task.approve", entity: "task", entityId: taskId });
    return lockTask(q, taskId);
  });
}

export async function requestChanges(user: User, taskId: string, note: string): Promise<Task> {
  const db = await getDb();
  return db.tx(async (q) => {
    const task = await lockTask(q, taskId);
    if (task.requesterId !== user.id) throw new ApiError(403, "Only the task owner can request changes", "forbidden");
    if (task.status !== "delivered") throw new ApiError(409, "There is no delivery to revise", "closed");
    if (task.revisionCount >= task.maxRevisions) {
      throw new ApiError(409, "Revision limit reached. Approve or open a dispute.", "revision_limit");
    }
    await q.query(
      `update tasks set status = 'revision', revision_count = revision_count + 1, updated_at = now() where id = $1`,
      [taskId],
    );
    await addEvent(q, taskId, user.id, "revision_requested", note);
    if (task.assignedProviderId) {
      await notify(q, task.assignedProviderId, "revision", "Changes requested", note.slice(0, 200), `/tasks/${taskId}`);
    }
    return lockTask(q, taskId);
  });
}

export async function openDispute(user: User, taskId: string, reason: string): Promise<Task> {
  const db = await getDb();
  return db.tx(async (q) => {
    const task = await lockTask(q, taskId);
    const isParty = task.requesterId === user.id || task.assignedProviderId === user.id;
    if (!isParty) throw new ApiError(403, "Only the two parties can dispute", "forbidden");
    if (!["assigned", "delivered", "revision"].includes(task.status)) {
      throw new ApiError(409, "This task cannot be disputed", "closed");
    }
    await q.query(`insert into disputes (id, task_id, opened_by, reason) values ($1,$2,$3,$4)`, [newId(), taskId, user.id, reason]);
    await q.query(`update tasks set status = 'disputed', updated_at = now() where id = $1`, [taskId]);
    await addEvent(q, taskId, user.id, "disputed", reason);
    const other = task.requesterId === user.id ? task.assignedProviderId : task.requesterId;
    if (other) await notify(q, other, "dispute", "A dispute was opened", reason.slice(0, 200), `/tasks/${taskId}`);
    const admins = await q.query<{ id: string }>(`select id from users where role = 'admin'`);
    for (const admin of admins) {
      await notify(q, admin.id, "dispute_admin", "Dispute needs resolution", task.title, `/admin`);
    }
    return lockTask(q, taskId);
  });
}

export async function cancelTask(user: User, taskId: string): Promise<Task> {
  const db = await getDb();
  return db.tx(async (q) => {
    const task = await lockTask(q, taskId);
    if (task.requesterId !== user.id) throw new ApiError(403, "Only the task owner can cancel", "forbidden");
    if (task.status !== "open") throw new ApiError(409, "Assigned work must go through a dispute", "closed");
    await releaseEscrow(q, task, 0, task.escrowTokens, 0, "escrow_refund", "Task cancelled, escrow returned");
    await q.query(`update tasks set status = 'cancelled', escrow_tokens = 0, updated_at = now() where id = $1`, [taskId]);
    await addEvent(q, taskId, user.id, "cancelled");
    return lockTask(q, taskId);
  });
}

export async function resolveDispute(
  admin: User,
  taskId: string,
  resolution: "resolved_provider" | "resolved_requester" | "split",
  note: string,
): Promise<Task> {
  const db = await getDb();
  return db.tx(async (q) => {
    const task = await lockTask(q, taskId);
    if (task.status !== "disputed") throw new ApiError(409, "This task is not in dispute", "closed");
    const amount = task.escrowTokens;
    const fee = platformFee(amount);
    if (resolution === "resolved_provider") {
      await releaseEscrow(q, task, amount - fee, 0, fee, "escrow_release", `Dispute resolved for provider: ${note.slice(0, 80)}`);
    } else if (resolution === "resolved_requester") {
      await releaseEscrow(q, task, 0, amount, 0, "escrow_refund", `Dispute resolved for requester: ${note.slice(0, 80)}`);
    } else {
      const half = Math.floor(amount / 2);
      const providerShare = half - platformFee(half);
      const feeShare = half - providerShare;
      const requesterShare = amount - half;
      await releaseEscrow(q, task, providerShare, requesterShare, feeShare, "escrow_release", `Dispute split: ${note.slice(0, 80)}`);
    }
    await q.query(
      `update tasks set status = $1, escrow_tokens = 0, completed_at = now(), updated_at = now() where id = $2`,
      [resolution === "resolved_requester" ? "refunded" : "completed", taskId],
    );
    await q.query(
      `update disputes set status = $1, resolution_note = $2, resolved_by = $3, resolved_at = now()
       where task_id = $4 and status = 'open'`,
      [resolution, note, admin.id, taskId],
    );
    await addEvent(q, taskId, admin.id, "dispute_resolved", note, { resolution });
    await notify(q, task.requesterId, "dispute_resolved", "Dispute resolved", note.slice(0, 200), `/tasks/${taskId}`);
    if (task.assignedProviderId) {
      await notify(q, task.assignedProviderId, "dispute_resolved", "Dispute resolved", note.slice(0, 200), `/tasks/${taskId}`);
    }
    await audit(q, { userId: admin.id, action: "dispute.resolve", entity: "task", entityId: taskId, meta: { resolution } });
    return lockTask(q, taskId);
  });
}

export async function addMessage(user: User, taskId: string, body: string): Promise<Message> {
  const db = await getDb();
  return db.tx(async (q) => {
    const task = await lockTask(q, taskId);
    const isParty = task.requesterId === user.id || task.assignedProviderId === user.id;
    if (!isParty && task.status === "open") {
      throw new ApiError(403, "Only the task owner and bidders can discuss this task", "forbidden");
    }
    if (!isParty) {
      const bid = await q.query<{ id: string }>(`select id from bids where task_id = $1 and provider_id = $2`, [taskId, user.id]);
      if (!bid.length) throw new ApiError(403, "Place a bid to join the conversation", "forbidden");
    }
    const id = newId();
    await q.query(`insert into messages (id, task_id, sender_id, body) values ($1,$2,$3,$4)`, [id, taskId, user.id, body.trim()]);
    const other = task.requesterId === user.id ? task.assignedProviderId : task.requesterId;
    if (other) await notify(q, other, "message", `New message on "${task.title.slice(0, 40)}"`, body.slice(0, 160), `/tasks/${taskId}`);
    const sender = await publicUser(user.id);
    return { id, taskId, senderId: user.id, body: body.trim(), createdAt: new Date().toISOString(), sender: sender ?? undefined };
  });
}

export async function autoReleaseStale(): Promise<number> {
  const db = await getDb();
  const rows = await db.query<{ id: string; requester_id: string }>(
    `select id, requester_id from tasks
     where status = 'delivered' and updated_at < now() - ($1::text || ' days')::interval`,
    [String(config.autoReleaseDays)],
  );
  let released = 0;
  for (const row of rows) {
    const owner = await findUserById(row.requester_id);
    if (!owner) continue;
    await approveDelivery(owner, row.id, { automatic: true });
    released++;
  }
  return released;
}

export interface TaskDetail {
  task: TaskWithPeople;
  bids: Bid[];
  deliveries: Delivery[];
  messages: Message[];
  files: TaskFile[];
  events: TaskEvent[];
  runs: import("@/types").AiRun[];
  dispute: { id: string; reason: string; status: string; resolutionNote: string; createdAt: string } | null;
  viewerRole: "requester" | "provider" | "admin" | "visitor";
}

export async function taskDetail(taskId: string, viewer: User | null): Promise<TaskDetail | null> {
  const task = await getTaskRow(taskId);
  if (!task) return null;
  const db = await getDb();
  const isRequester = viewer?.id === task.requesterId;
  const isProvider = viewer?.id === task.assignedProviderId;
  const isAdmin = viewer?.role === "admin";
  const isParty = Boolean(isRequester || isProvider || isAdmin);

  const allBids = await bidsForTask(task.id);
  const bids = isRequester || isAdmin ? allBids : allBids.filter((bid) => bid.providerId === viewer?.id);
  const deliveries = isParty ? await deliveriesForTask(task.id) : [];
  const messages = isParty ? await messagesForTask(task.id) : [];
  const files = await filesForTask(task.id);
  const events = await eventsForTask(task.id);
  const runs = viewer && isParty ? await runsForTask(task.id, viewer.id) : [];
  const requester = await publicUser(task.requesterId);
  const provider = task.assignedProviderId ? await publicUser(task.assignedProviderId) : null;
  const disputeRows = await db.query<Record<string, unknown>>(
    `select id, reason, status, resolution_note, created_at from disputes where task_id = $1 order by created_at desc limit 1`,
    [task.id],
  );
  const disputeRow = disputeRows[0];

  return {
    task: {
      ...task,
      requester: requester ?? fallbackPerson(task.requesterId),
      provider,
      bidCount: allBids.filter((bid) => bid.status !== "withdrawn").length,
      fileCount: files.length,
    },
    bids,
    deliveries,
    messages,
    files,
    events,
    runs,
    dispute: disputeRow
      ? {
          id: String(disputeRow.id),
          reason: String(disputeRow.reason),
          status: String(disputeRow.status),
          resolutionNote: String(disputeRow.resolution_note ?? ""),
          createdAt: iso(disputeRow.created_at),
        }
      : null,
    viewerRole: isRequester ? "requester" : isProvider ? "provider" : isAdmin ? "admin" : "visitor",
  };
}

export async function marketplaceStats(): Promise<{
  openTasks: number;
  completedTasks: number;
  tokensEscrowed: number;
  tokensPaidOut: number;
  providers: number;
  requesters: number;
  fees: number;
}> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(
    `select
      (select count(*) from tasks where status = 'open') as open_tasks,
      (select count(*) from tasks where status = 'completed') as completed_tasks,
      (select coalesce(sum(escrow_tokens),0) from tasks where status in ('open','assigned','delivered','revision','disputed')) as escrowed,
      (select coalesce(sum(amount),0) from ledger_entries where account = 'platform:fees') as fees,
      (select count(distinct assigned_provider_id) from tasks where assigned_provider_id is not null) as providers,
      (select count(distinct requester_id) from tasks) as requesters,
      (select coalesce(sum(e.amount),0) from ledger_entries e join ledger_tx t on t.id = e.tx_id
        where t.kind = 'escrow_release' and e.account like 'wallet:%') as paid_out`,
  );
  const r = rows[0] ?? {};
  return {
    openTasks: num(r.open_tasks),
    completedTasks: num(r.completed_tasks),
    tokensEscrowed: num(r.escrowed),
    tokensPaidOut: num(r.paid_out),
    providers: num(r.providers),
    requesters: num(r.requesters),
    fees: num(r.fees),
  };
}