import { getDb, iso, num, strArray, type Queryable } from "./db";
import { newId, openSecret } from "./crypto";
import { ApiError } from "./http";
import { accounts, postTx } from "./ledger";
import { audit, notify } from "./notify";
import { computeCostTokens, flags, MODELS, modelSpec, PROVIDERS } from "./config";
import type { AiConnection, AiRun, Task, User } from "@/types";

export function rowToConnection(row: Record<string, unknown>): AiConnection {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    provider: String(row.provider),
    label: String(row.label),
    baseUrl: String(row.base_url ?? ""),
    keyLast4: String(row.key_last4),
    keyFingerprint: String(row.key_fingerprint),
    models: strArray(row.models),
    status: String(row.status) as AiConnection["status"],
    lastError: String(row.last_error ?? ""),
    createdAt: iso(row.created_at),
    lastUsedAt: row.last_used_at ? iso(row.last_used_at) : null,
    verifiedAt: row.verified_at ? iso(row.verified_at) : null,
  };
}

export async function listConnections(userId: string): Promise<AiConnection[]> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(
    `select * from ai_connections where user_id = $1 order by created_at desc`,
    [userId],
  );
  return rows.map(rowToConnection);
}

export async function getConnection(userId: string, id: string): Promise<{ connection: AiConnection; secret: string } | null> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(
    `select * from ai_connections where id = $1 and user_id = $2`,
    [id, userId],
  );
  if (!rows[0]) return null;
  const connection = rowToConnection(rows[0]);
  const secret = await openSecret({
    ciphertext: String(rows[0].key_ciphertext),
    iv: String(rows[0].key_iv),
    tag: String(rows[0].key_tag),
  });
  return { connection, secret };
}

export async function removeConnection(userId: string, id: string): Promise<void> {
  const db = await getDb();
  const result = await db.query(`delete from ai_connections where id = $1 and user_id = $2 returning id`, [id, userId]);
  if (!result.length) throw new ApiError(404, "Connection not found", "not_found");
}

export interface CompletionRequest {
  provider: string;
  model: string;
  apiKey: string;
  baseUrl?: string;
  system: string;
  prompt: string;
  maxOutputTokens: number;
}

export interface CompletionResult {
  text: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

async function callOpenAICompatible(req: CompletionRequest, baseUrl: string, extraHeaders: Record<string, string> = {}): Promise<CompletionResult> {
  const started = Date.now();
  const res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${req.apiKey}`,
      ...extraHeaders,
    },
    body: JSON.stringify({
      model: req.model,
      max_tokens: req.maxOutputTokens,
      messages: [
        { role: "system", content: req.system },
        { role: "user", content: req.prompt },
      ],
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new ApiError(502, `Provider rejected the request (${res.status}): ${body.slice(0, 300)}`, "provider_error");
  }
  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const text = data.choices?.[0]?.message?.content ?? "";
  if (!text) throw new ApiError(502, "Provider returned an empty completion", "provider_empty");
  return {
    text,
    promptTokens: data.usage?.prompt_tokens ?? estimateTokens(req.prompt + req.system),
    completionTokens: data.usage?.completion_tokens ?? estimateTokens(text),
    latencyMs: Date.now() - started,
  };
}

async function callAnthropic(req: CompletionRequest): Promise<CompletionResult> {
  const started = Date.now();
  const base = (req.baseUrl || "https://api.anthropic.com/v1").replace(/\/$/, "");
  const res = await fetch(`${base}/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": req.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: req.model,
      max_tokens: req.maxOutputTokens,
      system: req.system,
      messages: [{ role: "user", content: req.prompt }],
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new ApiError(502, `Anthropic rejected the request (${res.status}): ${body.slice(0, 300)}`, "provider_error");
  }
  const data = (await res.json()) as {
    content?: { type: string; text?: string }[];
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  const text = (data.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
  if (!text) throw new ApiError(502, "Anthropic returned an empty completion", "provider_empty");
  return {
    text,
    promptTokens: data.usage?.input_tokens ?? estimateTokens(req.prompt + req.system),
    completionTokens: data.usage?.output_tokens ?? estimateTokens(text),
    latencyMs: Date.now() - started,
  };
}

async function callGoogle(req: CompletionRequest): Promise<CompletionResult> {
  const started = Date.now();
  const base = (req.baseUrl || "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, "");
  const res = await fetch(`${base}/models/${encodeURIComponent(req.model)}:generateContent?key=${encodeURIComponent(req.apiKey)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: req.system }] },
      contents: [{ role: "user", parts: [{ text: req.prompt }] }],
      generationConfig: { maxOutputTokens: req.maxOutputTokens },
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new ApiError(502, `Gemini rejected the request (${res.status}): ${body.slice(0, 300)}`, "provider_error");
  }
  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  };
  const text = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("\n");
  if (!text) throw new ApiError(502, "Gemini returned an empty completion", "provider_empty");
  return {
    text,
    promptTokens: data.usageMetadata?.promptTokenCount ?? estimateTokens(req.prompt + req.system),
    completionTokens: data.usageMetadata?.candidatesTokenCount ?? estimateTokens(text),
    latencyMs: Date.now() - started,
  };
}

export function demoCompletion(req: CompletionRequest): CompletionResult {
  const started = Date.now();
  const spec = modelSpec(req.model);
  const label = spec?.name ?? req.model;
  const focus = req.prompt.slice(0, 400).replace(/\s+/g, " ").trim();
  const text = [
    `# Deliverable draft (${label}, sandbox mode)`,
    "",
    "No live provider key is configured for this run, so TokenForge produced a structured draft you can ship or refine.",
    "",
    "## Understanding of the brief",
    focus ? `> ${focus}` : "> Brief received.",
    "",
    "## Proposed output",
    "1. **Concept** - a single clear creative direction with a stated audience and tone.",
    "2. **Prompt pack** - three ready-to-paste prompts (wide, medium, close) with camera, lighting, lens and motion notes.",
    "3. **Negative prompt** - artifacts to avoid: warped hands, text gibberish, flicker, inconsistent palette.",
    "4. **Variation matrix** - swap subject, era, palette and lens to explore the space without losing coherence.",
    "5. **Handoff notes** - seed strategy, aspect ratio, duration and the exact settings used.",
    "",
    "## Example prompt",
    "```",
    "Cinematic slow dolly-in on a rain-slicked neon alley at dusk, 35mm anamorphic,",
    "shallow depth of field, volumetric haze, teal and magenta grade, 24fps, 6s, seamless loop.",
    "```",
    "",
    "Connect a real OpenAI, Claude, Gemini or OpenRouter key in Connections to generate live output instead of this draft.",
  ].join("\n");
  return {
    text,
    promptTokens: estimateTokens(req.prompt + req.system),
    completionTokens: estimateTokens(text),
    latencyMs: Date.now() - started + 120,
  };
}

export async function complete(req: CompletionRequest): Promise<{ result: CompletionResult; mode: "byok" | "platform" | "demo" }> {
  if (!req.apiKey) {
    return { result: demoCompletion(req), mode: "demo" };
  }
  const provider = PROVIDERS.find((p) => p.id === req.provider);
  const base = req.baseUrl || provider?.baseUrl || "";
  if (req.provider === "anthropic") return { result: await callAnthropic(req), mode: "byok" };
  if (req.provider === "google") return { result: await callGoogle(req), mode: "byok" };
  if (!base) throw new ApiError(400, "Custom providers need a base URL", "missing_base_url");
  const headers: Record<string, string> = req.provider === "openrouter" ? { "HTTP-Referer": flags.appUrl, "X-Title": "TokenForge" } : {};
  return { result: await callOpenAICompatible(req, base, headers), mode: "byok" };
}

export function buildSystemPrompt(task: Task | null): string {
  const base = [
    "You are a senior creative technologist delivering paid work on TokenForge.",
    "Return production-ready output: concrete, structured, immediately usable.",
    "Prefer numbered sections, copy-pasteable prompts and explicit settings over vague advice.",
    "Never mention that you are an AI model or apologise. Deliver the work.",
  ];
  if (task) {
    base.push(`Task category: ${task.category}.`, `Deliverables requested: ${task.deliverables || "see brief"}.`);
  }
  return base.join("\n");
}

export function buildTaskPrompt(task: Task, instruction: string): string {
  const refs = task.referenceUrls.length ? `\nReferences:\n${task.referenceUrls.map((r) => `- ${r}`).join("\n")}` : "";
  return `# Task: ${task.title}\n\n## Brief\n${task.brief}\n\n## Deliverables\n${task.deliverables || "As described in the brief."}${refs}\n\n## Instruction for this run\n${instruction}`;
}

export interface RunOutcome {
  run: AiRun;
  chargedTokens: number;
}

export async function runForTask(
  user: User,
  task: Task,
  input: { model: string; connectionId?: string; instruction: string; maxOutputTokens: number },
): Promise<RunOutcome> {
  const db = await getDb();
  const isProvider = task.assignedProviderId === user.id;
  const isRequester = task.requesterId === user.id;
  if (!isProvider && !isRequester) throw new ApiError(403, "Only the task parties can run compute", "forbidden");

  let apiKey = "";
  let provider = modelSpec(input.model)?.provider ?? "openai";
  let baseUrl = "";
  let connectionId: string | null = null;
  let mode: "byok" | "platform" | "demo" = "demo";

  if (input.connectionId) {
    const found = await getConnection(user.id, input.connectionId);
    if (!found) throw new ApiError(404, "AI connection not found", "not_found");
    if (found.connection.status === "revoked") throw new ApiError(409, "That connection was revoked", "revoked");
    apiKey = found.secret;
    provider = found.connection.provider;
    baseUrl = found.connection.baseUrl;
    connectionId = found.connection.id;
    mode = "byok";
  } else if (task.computeMode === "platform") {
    const platformKeys: Record<string, string | undefined> = {
      openai: process.env.PLATFORM_OPENAI_KEY,
      anthropic: process.env.PLATFORM_ANTHROPIC_KEY,
      google: process.env.PLATFORM_GOOGLE_KEY,
    };
    apiKey = platformKeys[provider] ?? "";
    mode = apiKey ? "platform" : "demo";
  }

  const request: CompletionRequest = {
    provider,
    model: input.model,
    apiKey,
    baseUrl,
    system: buildSystemPrompt(task),
    prompt: buildTaskPrompt(task, input.instruction),
    maxOutputTokens: input.maxOutputTokens,
  };

  const runId = newId();
  let charged = 0;
  try {
    const { result, mode: actualMode } = await complete(request);
    if (actualMode === "platform") {
      charged = computeCostTokens(result.promptTokens, result.completionTokens, input.model);
      const escrowBalance = await db.query<{ total: unknown }>(
        `select coalesce(sum(amount),0) as total from ledger_entries where account = $1`,
        [accounts.escrow(task.id)],
      );
      if (num(escrowBalance[0]?.total) < charged) {
        throw new ApiError(402, `Escrow cannot cover ${charged} tokens of compute`, "insufficient_escrow");
      }
      await db.tx(async (q) => {
        await postTx(q, {
          kind: "compute_charge",
          refType: "task",
          refId: task.id,
          actorId: user.id,
          memo: `${input.model} compute (${result.promptTokens}+${result.completionTokens} model tokens)`,
          postings: [
            { account: accounts.escrow(task.id), amount: -charged },
            { account: accounts.compute(), amount: charged },
          ],
        });
        await q.query(`update tasks set escrow_tokens = escrow_tokens - $1, updated_at = now() where id = $2`, [charged, task.id]);
      });
    }
    await db.query(
      `insert into ai_runs (id, task_id, user_id, connection_id, provider, model, mode,
        prompt_tokens, completion_tokens, cost_tokens, output, status, latency_ms)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'ok',$12)`,
      [runId, task.id, user.id, connectionId, provider, input.model, actualMode, result.promptTokens, result.completionTokens, charged, result.text, result.latencyMs],
    );
    if (connectionId) {
      await db.query(`update ai_connections set last_used_at = now(), status = 'verified', verified_at = now(), last_error = '' where id = $1`, [connectionId]);
    }
    const run = await getRun(runId);
    return { run: run!, chargedTokens: charged };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Run failed";
    await db.query(
      `insert into ai_runs (id, task_id, user_id, connection_id, provider, model, mode, output, status, error)
       values ($1,$2,$3,$4,$5,$6,$7,'','error',$8)`,
      [runId, task.id, user.id, connectionId, provider, input.model, mode, message.slice(0, 500)],
    );
    if (connectionId) {
      await db.query(`update ai_connections set status = 'error', last_error = $1 where id = $2`, [message.slice(0, 300), connectionId]);
    }
    if (error instanceof ApiError) throw error;
    throw new ApiError(502, message.slice(0, 300), "run_failed");
  }
}

export async function getRun(id: string): Promise<AiRun | null> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(`select * from ai_runs where id = $1`, [id]);
  if (!rows[0]) return null;
  const r = rows[0];
  return {
    id: String(r.id),
    taskId: r.task_id ? String(r.task_id) : null,
    userId: String(r.user_id),
    connectionId: r.connection_id ? String(r.connection_id) : null,
    provider: String(r.provider),
    model: String(r.model),
    mode: String(r.mode) as AiRun["mode"],
    promptTokens: num(r.prompt_tokens),
    completionTokens: num(r.completion_tokens),
    costTokens: num(r.cost_tokens),
    output: String(r.output ?? ""),
    status: r.status === "error" ? "error" : "ok",
    error: String(r.error ?? ""),
    latencyMs: num(r.latency_ms),
    createdAt: iso(r.created_at),
  };
}

export async function runsForTask(taskId: string, userId: string): Promise<AiRun[]> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(
    `select * from ai_runs where task_id = $1 and user_id = $2 order by created_at desc limit 20`,
    [taskId, userId],
  );
  return rows.map((r) => ({
    id: String(r.id),
    taskId: r.task_id ? String(r.task_id) : null,
    userId: String(r.user_id),
    connectionId: r.connection_id ? String(r.connection_id) : null,
    provider: String(r.provider),
    model: String(r.model),
    mode: String(r.mode) as AiRun["mode"],
    promptTokens: num(r.prompt_tokens),
    completionTokens: num(r.completion_tokens),
    costTokens: num(r.cost_tokens),
    output: String(r.output ?? ""),
    status: r.status === "error" ? "error" : "ok",
    error: String(r.error ?? ""),
    latencyMs: num(r.latency_ms),
    createdAt: iso(r.created_at),
  }));
}

export async function verifyConnection(userId: string, connectionId: string): Promise<{ ok: boolean; message: string }> {
  const found = await getConnection(userId, connectionId);
  if (!found) throw new ApiError(404, "Connection not found", "not_found");
  const db = await getDb();
  const model = found.connection.models[0] ?? MODELS.find((m) => m.provider === found.connection.provider)?.id ?? "gpt-4o-mini";
  try {
    await complete({
      provider: found.connection.provider,
      model,
      apiKey: found.secret,
      baseUrl: found.connection.baseUrl,
      system: "Reply with the single word: ready",
      prompt: "Connection check.",
      maxOutputTokens: 16,
    });
    await db.query(`update ai_connections set status = 'verified', verified_at = now(), last_error = '' where id = $1`, [connectionId]);
    await audit(db, { userId, action: "connection.verify", entity: "ai_connection", entityId: connectionId });
    return { ok: true, message: "Key accepted by the provider" };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Verification failed";
    await db.query(`update ai_connections set status = 'error', last_error = $1 where id = $2`, [message.slice(0, 300), connectionId]);
    return { ok: false, message: message.slice(0, 200) };
  }
}

export async function chargePlatformCompute(q: Queryable, taskId: string, tokens: number, memo: string): Promise<void> {
  await postTx(q, {
    kind: "compute_charge",
    refType: "task",
    refId: taskId,
    memo,
    postings: [
      { account: accounts.escrow(taskId), amount: -tokens },
      { account: accounts.compute(), amount: tokens },
    ],
  });
}

export async function notifyRunFailure(userId: string, taskId: string, message: string): Promise<void> {
  const db = await getDb();
  await notify(db, userId, "run_error", "AI run failed", message.slice(0, 200), `/tasks/${taskId}`);
}