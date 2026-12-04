"use client";

import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, Eye, EyeOff, Fingerprint, KeyRound, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { Alert, Badge, Button, Card, Empty, Field, Input, Modal, Select, Skeleton } from "@/components/ui";
import { useSession } from "@/components/session";
import { api, errorMessage, fieldErrors } from "@/lib/client";
import { timeAgo } from "@/lib/format";
import { MODELS, PROVIDERS, config, providerName } from "@/lib/config";
import type { AiConnection } from "@/types";

const CONNECTION_META: Record<AiConnection["status"], { label: string; className: string }> = {
  verified: { label: "Verified", className: "bg-mint-glow/12 text-mint-glow border-mint-glow/30" },
  unverified: { label: "Unverified", className: "bg-gold-glow/12 text-gold-glow border-gold-glow/30" },
  error: { label: "Error", className: "bg-rose-glow/12 text-rose-glow border-rose-glow/30" },
  revoked: { label: "Revoked", className: "bg-white/6 text-zinc-400 border-white/12" },
};

function ConnectionBadge({ status }: { status: AiConnection["status"] }) {
  const meta = CONNECTION_META[status];
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[0.7rem] font-semibold ${meta.className}`}>
      {meta.label}
    </span>
  );
}

function maskedKey(connection: AiConnection): string {
  const prefix = PROVIDERS.find((p) => p.id === connection.provider)?.keyPrefix;
  return `${prefix || "key"}...${connection.keyLast4}`;
}

interface VerifyResult {
  ok: boolean;
  message: string;
}

export default function ConnectionsPage() {
  const { user, loading: sessionLoading } = useSession();
  const [connections, setConnections] = useState<AiConnection[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [provider, setProvider] = useState("openai");
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [baseUrl, setBaseUrl] = useState(PROVIDERS[0].baseUrl);
  const [models, setModels] = useState<string[]>([]);
  const [customModel, setCustomModel] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [formSuccess, setFormSuccess] = useState("");
  const [verifyingId, setVerifyingId] = useState("");
  const [verifyResults, setVerifyResults] = useState<Record<string, VerifyResult>>({});
  const [removeTarget, setRemoveTarget] = useState<AiConnection | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState("");

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const result = await api<{ connections: AiConnection[] }>("/api/connections");
      setConnections(result.connections);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  if (sessionLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-28 w-full" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-44" />
          <Skeleton className="h-44" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <Empty
        title="Sign in to connect your AI accounts"
        body="Bring your own OpenAI, Claude, Gemini or OpenRouter key and deliver jobs billed to your own account."
        action={<Button href="/login">Sign in</Button>}
      />
    );
  }

  if (loadError && !connections) {
    return (
      <div className="space-y-4">
        <Alert kind="error">{loadError}</Alert>
        <Button variant="ghost" onClick={() => void load()}>Try again</Button>
      </div>
    );
  }

  const providerSpec = PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0];
  const showBaseUrl = provider === "custom" || provider === "openrouter";
  const catalogModels = MODELS.filter((m) => m.provider === provider);

  function changeProvider(next: string) {
    setProvider(next);
    setModels([]);
    setCustomModel("");
    const spec = PROVIDERS.find((p) => p.id === next);
    setBaseUrl(spec?.baseUrl ?? "");
  }

  function toggleModel(id: string) {
    setModels((current) => (current.includes(id) ? current.filter((m) => m !== id) : [...current, id]));
  }

  function addCustomModel() {
    const id = customModel.trim();
    if (!id || models.includes(id) || models.length >= 20) return;
    setModels((current) => [...current, id]);
    setCustomModel("");
  }

  async function submit() {
    setSaving(true);
    setFormError("");
    setFields({});
    setFormSuccess("");
    try {
      const result = await api<{ connections: AiConnection[] }>("/api/connections", {
        method: "POST",
        body: {
          provider,
          label: label.trim(),
          apiKey,
          baseUrl: showBaseUrl ? baseUrl.trim() : "",
          models,
        },
      });
      setConnections(result.connections);
      setApiKey("");
      setShowKey(false);
      setLabel("");
      setModels([]);
      setCustomModel("");
      setFormSuccess("Connection saved. Run Verify to confirm the key works before accepting jobs.");
    } catch (e) {
      setFormError(errorMessage(e));
      setFields(fieldErrors(e));
    } finally {
      setSaving(false);
    }
  }

  async function verify(connection: AiConnection) {
    setVerifyingId(connection.id);
    setVerifyResults((current) => {
      const next = { ...current };
      delete next[connection.id];
      return next;
    });
    try {
      const result = await api<VerifyResult>(`/api/connections/${connection.id}/verify`, { method: "POST" });
      setVerifyResults((current) => ({ ...current, [connection.id]: result }));
      await load();
    } catch (e) {
      setVerifyResults((current) => ({ ...current, [connection.id]: { ok: false, message: errorMessage(e) } }));
    } finally {
      setVerifyingId("");
    }
  }

  async function remove() {
    if (!removeTarget) return;
    setRemoving(true);
    setRemoveError("");
    try {
      await api<{ ok: true }>(`/api/connections/${removeTarget.id}`, { method: "DELETE" });
      setRemoveTarget(null);
      await load();
    } catch (e) {
      setRemoveError(errorMessage(e));
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <p className="mb-1 text-xs font-bold uppercase tracking-[0.18em] text-brand-300">Bring your own key</p>
        <h1 className="text-3xl font-bold tracking-tight text-white">AI connections</h1>
        <p className="mt-1 max-w-2xl text-sm text-zinc-400">
          Attach your own AI accounts to deliver jobs. Compute runs on your key and is billed to your provider account, not TokenForge.
        </p>
      </div>

      <Card className="border-mint-glow/20 p-5 sm:p-6">
        <div className="flex items-start gap-4">
          <span className="rounded-xl border border-mint-glow/30 bg-mint-glow/10 p-2.5">
            <ShieldCheck className="h-5 w-5 text-mint-glow" />
          </span>
          <div className="space-y-2">
            <h2 className="text-base font-bold text-white">How your keys are protected</h2>
            <ul className="grid gap-2 text-sm leading-relaxed text-zinc-400 sm:grid-cols-3">
              <li className="rounded-xl border border-white/8 bg-white/[0.02] p-3">
                Keys are sealed server side with AES-256-GCM encryption before they touch the database.
              </li>
              <li className="rounded-xl border border-white/8 bg-white/[0.02] p-3">
                Full keys are never returned to the browser. You only ever see the last 4 characters and a fingerprint.
              </li>
              <li className="rounded-xl border border-white/8 bg-white/[0.02] p-3">
                Runs are billed to your own provider account. Revoke a key at the provider any time and remove it here.
              </li>
            </ul>
          </div>
        </div>
      </Card>

      <section className="space-y-4">
        <h2 className="text-xl font-bold text-white">Your connections</h2>
        {!connections ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-44" />
            <Skeleton className="h-44" />
          </div>
        ) : connections.length === 0 ? (
          <Empty
            title="No AI accounts connected"
            body="Add your first key below. Verified connections let you run compute directly from a job page."
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {connections.map((connection) => {
              const result = verifyResults[connection.id];
              return (
                <Card key={connection.id} className="p-5" hover>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-white">{providerName(connection.provider)}</p>
                      <p className="mt-0.5 text-sm text-zinc-400">{connection.label}</p>
                    </div>
                    <ConnectionBadge status={connection.status} />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/8 bg-ink-900/70 px-2 py-1 font-mono text-zinc-300">
                      <KeyRound className="h-3.5 w-3.5 text-brand-300" /> {maskedKey(connection)}
                    </span>
                    <span className="inline-flex items-center gap-1.5" title={connection.keyFingerprint}>
                      <Fingerprint className="h-3.5 w-3.5" /> {connection.keyFingerprint.slice(0, 12)}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {connection.models.length ? (
                      connection.models.map((model) => <Badge key={model}>{model}</Badge>)
                    ) : (
                      <Badge>Any model</Badge>
                    )}
                  </div>
                  {connection.status === "error" && connection.lastError ? (
                    <p className="mt-3 text-xs text-rose-glow">{connection.lastError}</p>
                  ) : null}
                  <p className="mt-3 text-xs text-zinc-500">
                    Added {timeAgo(connection.createdAt)} · Last used {timeAgo(connection.lastUsedAt)}
                  </p>
                  {result ? (
                    <div className="mt-3">
                      <Alert kind={result.ok ? "success" : "error"}>{result.message}</Alert>
                    </div>
                  ) : null}
                  <div className="tf-divider mt-4" />
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={verifyingId === connection.id}
                      onClick={() => void verify(connection)}
                    >
                      <BadgeCheck className="h-3.5 w-3.5" /> Verify
                    </Button>
                    <Button variant="danger" size="sm" onClick={() => { setRemoveError(""); setRemoveTarget(connection); }}>
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Plus className="h-5 w-5 text-brand-300" />
          <h2 className="text-xl font-bold text-white">Add a connection</h2>
        </div>
        <Card className="p-5 sm:p-6">
          <div className="space-y-4">
            {formSuccess ? <Alert kind="success">{formSuccess}</Alert> : null}
            {formError ? <Alert kind="error">{formError}</Alert> : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Provider" required error={fields.provider}>
                <Select value={provider} onChange={(e) => changeProvider(e.target.value)}>
                  {PROVIDERS.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Label" required error={fields.label} hint="A name you will recognise, like Studio Claude key.">
                <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder="Studio Claude key" />
              </Field>
            </div>
            <Field label="API key" required error={fields.apiKey} hint={`Format: ${providerSpec.keyHint}. Create one at ${providerSpec.docs}. The full key is never shown again after saving.`}>
              <div className="relative">
                <Input
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  maxLength={400}
                  autoComplete="off"
                  placeholder={providerSpec.keyHint}
                  className="pr-11 font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? "Hide API key" : "Show API key"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                >
                  {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>
            {showBaseUrl ? (
              <Field
                label="Base URL"
                required={provider === "custom"}
                error={fields.baseUrl}
                hint={provider === "custom" ? "Your OpenAI-compatible endpoint, for example https://ai.yourstudio.com/v1." : "Change only if you proxy OpenRouter."}
              >
                <Input
                  type="url"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  maxLength={300}
                  placeholder="https://api.yourhost.com/v1"
                />
              </Field>
            ) : null}
            <div>
              <span className="tf-label">Allowed models</span>
              {fields.models ? <p className="mb-2 text-xs text-rose-glow">{fields.models}</p> : null}
              {catalogModels.length ? (
                <div className="flex flex-wrap gap-2">
                  {catalogModels.map((model) => {
                    const active = models.includes(model.id);
                    return (
                      <button
                        key={model.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleModel(model.id)}
                        className={`tf-chip transition ${active ? "border-brand-400/60 bg-brand-500/20 text-brand-200" : "hover:bg-white/8"}`}
                      >
                        {model.name}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm text-zinc-500">
                  This provider has no preset catalog. Add the exact model ids you want to allow below.
                </p>
              )}
              {models.filter((m) => !catalogModels.some((c) => c.id === m)).length ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {models
                    .filter((m) => !catalogModels.some((c) => c.id === m))
                    .map((m) => (
                      <span key={m} className="tf-chip border-brand-400/60 bg-brand-500/20 text-brand-200">
                        {m}
                        <button type="button" aria-label={`Remove model ${m}`} onClick={() => toggleModel(m)} className="text-zinc-400 hover:text-white">
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                </div>
              ) : null}
              <div className="mt-3 flex gap-2">
                <label className="sr-only" htmlFor="custom-model">Custom model id</label>
                <Input
                  id="custom-model"
                  value={customModel}
                  onChange={(e) => setCustomModel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustomModel();
                    }
                  }}
                  maxLength={80}
                  placeholder="Add a model id, for example anthropic/claude-sonnet-4.5"
                  className="font-mono"
                />
                <Button variant="ghost" onClick={addCustomModel} disabled={!customModel.trim() || models.length >= 20}>
                  Add
                </Button>
              </div>
              <p className="mt-2 text-xs text-zinc-500">Leave empty to allow any model on this key. Up to 20 models.</p>
            </div>
            <div className="flex items-center gap-3">
              <Button loading={saving} disabled={!label.trim() || !apiKey.trim()} onClick={() => void submit()}>
                <KeyRound className="h-4 w-4" /> Save connection
              </Button>
              <span className="text-xs text-zinc-500">Sealed with AES-256-GCM on the server.</span>
            </div>
          </div>
        </Card>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-bold text-white">Model catalog</h2>
        <p className="max-w-2xl text-sm text-zinc-400">
          Reference prices from the providers, per 1M tokens. TokenForge meters compute in tokens at $0.01 each and adds a {config.computeMarginBps / 100}% compute margin on platform runs.
        </p>
        <Card className="p-2 sm:p-3">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/8 text-[0.7rem] uppercase tracking-wider text-zinc-500">
                  <th className="px-3 py-2.5 font-semibold">Model</th>
                  <th className="px-3 py-2.5 font-semibold">Provider</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Context</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Input / 1M</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Output / 1M</th>
                </tr>
              </thead>
              <tbody>
                {MODELS.map((model) => (
                  <tr key={model.id} className="border-b border-white/5 last:border-0 hover:bg-white/[0.02]">
                    <td className="px-3 py-2.5">
                      <span className="font-medium text-zinc-200">{model.name}</span>
                      <span className="ml-2 text-xs text-zinc-600">{model.tier}</span>
                    </td>
                    <td className="px-3 py-2.5 text-zinc-400">{providerName(model.provider)}</td>
                    <td className="px-3 py-2.5 text-right text-zinc-300 tabular-nums">{model.context.toLocaleString("en-US")}</td>
                    <td className="px-3 py-2.5 text-right text-cyan-glow tabular-nums">${model.inputPerMillion.toFixed(2)}</td>
                    <td className="px-3 py-2.5 text-right text-gold-glow tabular-nums">${model.outputPerMillion.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </section>

      <Modal open={Boolean(removeTarget)} onClose={() => setRemoveTarget(null)} title="Remove this connection?">
        {removeTarget ? (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-zinc-400">
              {providerName(removeTarget.provider)} ({removeTarget.label}, {maskedKey(removeTarget)}) will be deleted from TokenForge.
              Jobs that rely on this key will fall back to platform compute or stop running. This does not revoke the key at the provider.
            </p>
            {removeError ? <Alert kind="error">{removeError}</Alert> : null}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setRemoveTarget(null)}>Keep it</Button>
              <Button variant="danger" loading={removing} onClick={() => void remove()}>
                <Trash2 className="h-4 w-4" /> Remove connection
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}