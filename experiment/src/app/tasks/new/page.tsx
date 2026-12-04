"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Coins, Cpu, KeyRound, Plus, Rocket, Trash2 } from "lucide-react";
import { Alert, Badge, Button, Card, Empty, Field, Input, Select, Textarea, TokenAmount } from "@/components/ui";
import { useSession } from "@/components/session";
import { api, errorMessage, fieldErrors } from "@/lib/client";
import { CATEGORIES, MODELS, config, usd } from "@/lib/config";
import { fmtTokens } from "@/lib/format";

const TEMPLATES: Record<string, { brief: string; deliverables: string }> = {
  "video-prompts": {
    brief:
      "I need a text-to-video prompt pack for a 15 second product teaser. Audience: design-led founders. Mood: calm, premium, nocturnal. The hero object is a matte black desk lamp. Include camera moves, lens, lighting, grade and motion timing so the clips cut together cleanly.",
    deliverables:
      "1) Three shot prompts (wide, medium, macro) ready to paste. 2) Negative prompt list. 3) Seed and settings notes. 4) A 15 second edit order with durations.",
  },
  "scene-creation": {
    brief:
      "Build a coherent scene system for a short animated film set in a flooded subway station turned greenhouse. Need environment description, lighting logic, palette, props and three storyboard beats that a generative video model can render consistently.",
    deliverables: "1) World bible (600 words max). 2) Palette with hex values. 3) Three beat prompts. 4) Continuity rules for recurring props.",
  },
  "image-prompts": {
    brief:
      "I have reference images of a ceramic product line. Convert the look into a reusable prompt system for stills: material, glaze, studio lighting, backdrop, lens and composition rules. Output must work across at least two image models.",
    deliverables: "1) Master prompt with slot variables. 2) Five filled variations. 3) Model-specific notes. 4) Negative prompts.",
  },
  "product-workflows": {
    brief:
      "Design an agent workflow that turns a raw product feed into published landing copy. Steps: ingest, classify, draft, critique, finalize. Specify the prompt for each step, the model tier to use, guardrails and the JSON contract between steps.",
    deliverables: "1) Workflow diagram in text. 2) Prompt per step. 3) JSON schemas. 4) Failure and retry policy. 5) Cost estimate per 1000 items.",
  },
  "creative-ideas": {
    brief:
      "Generate 20 campaign angles for a privacy-first note taking app aimed at researchers. Each angle needs a hook, a one line promise and a visual concept. Avoid generic productivity tropes.",
    deliverables: "1) 20 angles in a table. 2) Top three expanded into a 30 second script. 3) Naming suggestions for the campaign.",
  },
  "data-annotation": {
    brief:
      "I have 500 messy support transcripts. Define a labeling schema, write the annotation prompt, and produce 10 worked examples with edge cases so a human or model can label consistently.",
    deliverables: "1) Schema with definitions. 2) Annotation prompt. 3) Ten labeled examples. 4) Quality checklist and inter-rater rules.",
  },
  copywriting: {
    brief: "Write a 90 second launch video script for a hardware product, plus three shorter cutdowns for social. Tone: direct, warm, zero hype.",
    deliverables: "1) 90 second script with timecodes. 2) 30s, 15s and 6s cutdowns. 3) On-screen text suggestions.",
  },
  research: {
    brief: "Compare the current text-to-video models for architectural visualization. I need strengths, weaknesses, cost per second and a recommendation for a small studio.",
    deliverables: "1) Comparison table. 2) Recommendation with reasoning. 3) Test plan we can run in a day.",
  },
  "audio-music": {
    brief: "Create sound direction and a lyric sheet for a 60 second brand film about coastal restoration. Need mood, instrumentation, tempo and a vocal approach.",
    deliverables: "1) Sound brief. 2) Lyric sheet. 3) Two alternate instrumentations. 4) Generation prompts for a music model.",
  },
  other: {
    brief: "Describe the creative outcome you need, the audience, the constraints and what done looks like.",
    deliverables: "List the exact artifacts you expect to receive.",
  },
};

const PRESETS = [100, 250, 500, 1000, 2500, 5000];

export default function NewTaskPage() {
  const router = useRouter();
  const { user, wallet, loading, refresh } = useSession();
  const [form, setForm] = useState({
    title: "",
    category: "video-prompts",
    brief: "",
    deliverables: "",
    tags: "",
    budgetTokens: 500,
    computeMode: "byok" as "byok" | "platform",
    modelPref: "",
    deadlineHours: 72,
    maxRevisions: 2,
  });
  const [refs, setRefs] = useState<string[]>([]);
  const [refInput, setRefInput] = useState("");
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const available = wallet?.available ?? 0;
  const insufficient = form.budgetTokens > available;
  const fee = Math.floor((form.budgetTokens * config.platformFeeBps) / 10000);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((prev) => ({ ...prev, [key]: value }));

  const template = useMemo(() => TEMPLATES[form.category] ?? TEMPLATES.other, [form.category]);

  if (loading) {
    return <div className="py-20 text-center text-sm text-zinc-500">Loading your wallet...</div>;
  }

  if (!user) {
    return (
      <Empty
        title="Sign in to post work"
        body="Posting a task locks tokens in escrow, so we need an account and a wallet first."
        action={<Button href="/login?next=/tasks/new">Sign in</Button>}
      />
    );
  }

  const addRef = () => {
    const value = refInput.trim();
    if (!value) return;
    if (refs.length >= 8) return;
    setRefs([...refs, value]);
    setRefInput("");
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setFields({});
    try {
      const { task } = await api<{ task: { id: string } }>("/api/tasks", {
        method: "POST",
        body: {
          title: form.title,
          category: form.category,
          brief: form.brief,
          deliverables: form.deliverables,
          tags: form.tags.split(",").map((tag) => tag.trim()).filter(Boolean).slice(0, 8),
          referenceUrls: refs,
          budgetTokens: Number(form.budgetTokens),
          computeMode: form.computeMode,
          modelPref: form.modelPref,
          deadlineHours: Number(form.deadlineHours),
          maxRevisions: Number(form.maxRevisions),
        },
      });
      await refresh();
      router.push(`/tasks/${task.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setFields(fieldErrors(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-300">Post work</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">Describe the outcome you want</h1>
        <p className="mt-2 max-w-2xl text-sm text-zinc-400">
          Providers bid on funded work. Your budget moves into escrow now and is only released when you approve the delivery.
        </p>
      </div>

      <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-5">
          <Card className="space-y-4 p-6">
            <Field label="Task title" error={fields.title} hint="One line a provider can scan in a second." required>
              <Input value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="Prompt pack for a 15s noir product teaser" maxLength={140} required />
            </Field>

            <div>
              <span className="tf-label">Category</span>
              <div className="flex flex-wrap gap-2">
                {CATEGORIES.map((category) => (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => set("category", category.id)}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      form.category === category.id
                        ? "border-brand-400/50 bg-brand-500/18 text-white"
                        : "border-white/10 bg-white/[0.03] text-zinc-400 hover:border-white/20 hover:text-zinc-200"
                    }`}
                  >
                    {category.name}
                  </button>
                ))}
              </div>
            </div>

            <Field label="Brief" error={fields.brief} hint={`${form.brief.length} / ${config.maxBriefLength} characters. Be specific about audience, mood, constraints.`} required>
              <Textarea rows={9} value={form.brief} onChange={(e) => set("brief", e.target.value)} placeholder={template.brief} maxLength={config.maxBriefLength} required />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => { set("brief", template.brief); set("deliverables", template.deliverables); }}>
                Use {CATEGORIES.find((c) => c.id === form.category)?.name} template
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => { set("brief", ""); set("deliverables", ""); }}>
                Clear
              </Button>
            </div>

            <Field label="Exact deliverables" error={fields.deliverables} hint="Numbered artifacts. This is what you will review against.">
              <Textarea rows={4} value={form.deliverables} onChange={(e) => set("deliverables", e.target.value)} placeholder={template.deliverables} maxLength={4000} />
            </Field>

            <Field label="Tags" error={fields.tags} hint="Comma separated, up to 8.">
              <Input value={form.tags} onChange={(e) => set("tags", e.target.value)} placeholder="noir, product, runway, 15s" />
            </Field>

            <div>
              <span className="tf-label">Reference links</span>
              <div className="flex gap-2">
                <Input value={refInput} onChange={(e) => setRefInput(e.target.value)} placeholder="https://vimeo.com/your-reference" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addRef(); } }} />
                <Button type="button" variant="ghost" onClick={addRef}>
                  <Plus className="h-4 w-4" /> Add
                </Button>
              </div>
              {fields.referenceUrls ? <p className="mt-1 text-xs text-rose-glow">{fields.referenceUrls}</p> : null}
              {refs.length ? (
                <ul className="mt-2 space-y-1.5">
                  {refs.map((ref, index) => (
                    <li key={`${ref}-${index}`} className="flex items-center gap-2 rounded-lg border border-white/8 bg-white/[0.03] px-3 py-1.5">
                      <span className="min-w-0 flex-1 truncate text-xs text-zinc-300">{ref}</span>
                      <button type="button" onClick={() => setRefs(refs.filter((_, i) => i !== index))} className="text-zinc-500 hover:text-rose-glow" aria-label="Remove reference">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="mt-2 text-xs text-zinc-600">You can also attach images, PDFs or text files from the task page after posting.</p>
            </div>
          </Card>

          <Card className="space-y-4 p-6">
            <p className="text-sm font-bold text-white">Compute mode</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => set("computeMode", "byok")}
                className={`rounded-xl border p-4 text-left transition ${form.computeMode === "byok" ? "border-brand-400/50 bg-brand-500/12" : "border-white/10 bg-white/[0.02] hover:border-white/20"}`}
              >
                <KeyRound className="h-5 w-5 text-brand-300" />
                <p className="mt-2 text-sm font-bold text-white">Provider AI key</p>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  The provider runs the job on their own Claude, ChatGPT, Gemini or OpenRouter account. They keep the payout minus the {config.platformFeeBps / 100}% fee.
                </p>
              </button>
              <button
                type="button"
                onClick={() => set("computeMode", "platform")}
                className={`rounded-xl border p-4 text-left transition ${form.computeMode === "platform" ? "border-cyan-glow/50 bg-cyan-glow/10" : "border-white/10 bg-white/[0.02] hover:border-white/20"}`}
              >
                <Cpu className="h-5 w-5 text-cyan-glow" />
                <p className="mt-2 text-sm font-bold text-white">Platform compute</p>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  TokenForge runs the model and meters the cost against escrow with a {config.computeMarginBps / 100}% margin. The provider keeps what remains.
                </p>
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Preferred model">
                <Select value={form.modelPref} onChange={(e) => set("modelPref", e.target.value)}>
                  <option value="">Provider chooses</option>
                  {MODELS.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Deadline">
                <Select value={form.deadlineHours} onChange={(e) => set("deadlineHours", Number(e.target.value))}>
                  <option value={12}>12 hours</option>
                  <option value={24}>24 hours</option>
                  <option value={72}>3 days</option>
                  <option value={168}>1 week</option>
                  <option value={336}>2 weeks</option>
                  <option value={720}>30 days</option>
                </Select>
              </Field>
              <Field label="Revisions included">
                <Select value={form.maxRevisions} onChange={(e) => set("maxRevisions", Number(e.target.value))}>
                  {[0, 1, 2, 3, 5].map((count) => (
                    <option key={count} value={count}>
                      {count}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </Card>
        </div>

        <div className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          <Card className="p-6">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-zinc-400">Budget</p>
            <div className="mt-3 flex items-center gap-2">
              <Coins className="h-5 w-5 text-gold-glow" />
              <Input
                type="number"
                min={config.minTaskTokens}
                max={config.maxTaskTokens}
                value={form.budgetTokens}
                onChange={(e) => set("budgetTokens", Number(e.target.value))}
                className="text-lg font-bold"
              />
            </div>
            <input
              type="range"
              min={config.minTaskTokens}
              max={10000}
              step={25}
              value={Math.min(form.budgetTokens, 10000)}
              onChange={(e) => set("budgetTokens", Number(e.target.value))}
              className="mt-4 w-full accent-brand-500"
              aria-label="Budget slider"
            />
            <div className="mt-3 flex flex-wrap gap-1.5">
              {PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => set("budgetTokens", preset)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    form.budgetTokens === preset ? "border-gold-glow/50 bg-gold-glow/15 text-gold-glow" : "border-white/10 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {fmtTokens(preset)}
                </button>
              ))}
            </div>

            <div className="tf-divider my-5" />
            <dl className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-zinc-400">Escrow now</dt>
                <dd><TokenAmount tokens={form.budgetTokens} size="sm" /></dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-zinc-400">Provider receives</dt>
                <dd className="font-semibold text-mint-glow tabular-nums">{fmtTokens(form.budgetTokens - fee)} tkn</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-zinc-400">Platform fee ({config.platformFeeBps / 100}%)</dt>
                <dd className="text-zinc-400 tabular-nums">{fmtTokens(fee)} tkn</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-zinc-400">Your balance</dt>
                <dd className="font-semibold text-zinc-200 tabular-nums">{fmtTokens(available)} tkn</dd>
              </div>
              <div className="flex items-center justify-between border-t border-white/6 pt-2.5">
                <dt className="text-zinc-400">After escrow</dt>
                <dd className={`font-bold tabular-nums ${insufficient ? "text-rose-glow" : "text-white"}`}>
                  {fmtTokens(available - form.budgetTokens)} tkn
                </dd>
              </div>
            </dl>

            {insufficient ? (
              <div className="mt-4 space-y-3">
                <Alert>You need {fmtTokens(form.budgetTokens - available)} more tokens ({usd(form.budgetTokens - available)}).</Alert>
                <Button type="button" variant="gold" className="w-full" href="/wallet">
                  Buy tokens
                </Button>
              </div>
            ) : null}

            {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}

            <Button type="submit" size="lg" className="mt-5 w-full" loading={busy} disabled={insufficient}>
              <Rocket className="h-4 w-4" /> Fund escrow and post
            </Button>
            <p className="mt-3 text-center text-[0.7rem] leading-relaxed text-zinc-600">
              Unused budget is returned automatically if you accept a lower bid. Cancel any time before a provider is assigned for a full refund.
            </p>
          </Card>

          <Card className="p-5">
            <Badge className="border-mint-glow/25 bg-mint-glow/10 text-mint-glow">Tips that get better bids</Badge>
            <ul className="mt-3 space-y-2 text-xs leading-relaxed text-zinc-400">
              <li>Name the model you want if quality matters, for example Claude Opus for long structured reasoning.</li>
              <li>Attach references rather than describing them from memory.</li>
              <li>State the exact number of artifacts you expect. Vague deliverables cause disputes.</li>
              <li>Set a realistic deadline. Rush jobs attract higher bids.</li>
            </ul>
          </Card>
        </div>
      </form>
    </div>
  );
}