export const config = {
  appName: "TokenForge",
  tagline: "Post creative work. Pay in tokens. Deliver with any AI.",
  tokenCents: 1,
  platformFeeBps: 1000,
  computeMarginBps: 2500,
  minTaskTokens: 25,
  maxTaskTokens: 5_000_000,
  minBidTokens: 10,
  minPayoutTokens: 1000,
  sessionDays: 30,
  maxUploadBytes: 2 * 1024 * 1024,
  maxBriefLength: 20_000,
  pageSize: 12,
  autoReleaseDays: 7,
};

export interface TokenPack {
  id: string;
  name: string;
  tokens: number;
  bonus: number;
  priceCents: number;
  blurb: string;
}

export const TOKEN_PACKS: TokenPack[] = [
  { id: "spark", name: "Spark", tokens: 500, bonus: 0, priceCents: 500, blurb: "One small prompt job" },
  { id: "creator", name: "Creator", tokens: 2500, bonus: 125, priceCents: 2500, blurb: "A week of creative work" },
  { id: "studio", name: "Studio", tokens: 10000, bonus: 1000, priceCents: 10000, blurb: "Scenes, videos, workflows" },
  { id: "scale", name: "Scale", tokens: 50000, bonus: 7500, priceCents: 50000, blurb: "Production pipelines" },
];

export interface Category {
  id: string;
  name: string;
  blurb: string;
  icon: string;
}

export const CATEGORIES: Category[] = [
  { id: "video-prompts", name: "Video prompts", blurb: "Shot lists, camera moves, text-to-video prompts", icon: "Clapperboard" },
  { id: "scene-creation", name: "Scene creation", blurb: "Worlds, environments, storyboard beats", icon: "Mountain" },
  { id: "image-prompts", name: "Image & art direction", blurb: "Reference-to-prompt, style systems", icon: "Image" },
  { id: "product-workflows", name: "Product workflows", blurb: "Agent chains, product copy, automations", icon: "Workflow" },
  { id: "creative-ideas", name: "Creative ideation", blurb: "Concepts, names, campaigns, angles", icon: "Lightbulb" },
  { id: "data-annotation", name: "Data & annotation", blurb: "Labeling, structuring, dataset cleanup", icon: "Database" },
  { id: "copywriting", name: "Copy & scripts", blurb: "Scripts, captions, long-form writing", icon: "PenLine" },
  { id: "research", name: "Research & analysis", blurb: "Briefs, comparisons, synthesis", icon: "Search" },
  { id: "audio-music", name: "Audio & music", blurb: "Lyrics, sound design, voice direction", icon: "AudioLines" },
  { id: "other", name: "Other", blurb: "Anything else creative", icon: "Sparkles" },
];

export interface ModelSpec {
  id: string;
  provider: string;
  name: string;
  inputPerMillion: number;
  outputPerMillion: number;
  context: number;
  tier: "flagship" | "balanced" | "fast";
}

export const MODELS: ModelSpec[] = [
  { id: "claude-opus-4-1", provider: "anthropic", name: "Claude Opus 4.1", inputPerMillion: 15, outputPerMillion: 75, context: 200000, tier: "flagship" },
  { id: "claude-sonnet-4-5", provider: "anthropic", name: "Claude Sonnet 4.5", inputPerMillion: 3, outputPerMillion: 15, context: 200000, tier: "balanced" },
  { id: "claude-3-5-haiku-latest", provider: "anthropic", name: "Claude Haiku 3.5", inputPerMillion: 0.8, outputPerMillion: 4, context: 200000, tier: "fast" },
  { id: "gpt-4o", provider: "openai", name: "GPT-4o", inputPerMillion: 2.5, outputPerMillion: 10, context: 128000, tier: "flagship" },
  { id: "gpt-4.1", provider: "openai", name: "GPT-4.1", inputPerMillion: 2, outputPerMillion: 8, context: 1000000, tier: "balanced" },
  { id: "gpt-4o-mini", provider: "openai", name: "GPT-4o mini", inputPerMillion: 0.15, outputPerMillion: 0.6, context: 128000, tier: "fast" },
  { id: "gemini-2.5-pro", provider: "google", name: "Gemini 2.5 Pro", inputPerMillion: 1.25, outputPerMillion: 10, context: 1000000, tier: "flagship" },
  { id: "gemini-2.5-flash", provider: "google", name: "Gemini 2.5 Flash", inputPerMillion: 0.3, outputPerMillion: 2.5, context: 1000000, tier: "fast" },
];

export interface ProviderSpec {
  id: string;
  name: string;
  baseUrl: string;
  keyPrefix: string;
  keyHint: string;
  docs: string;
}

export const PROVIDERS: ProviderSpec[] = [
  { id: "openai", name: "OpenAI / ChatGPT", baseUrl: "https://api.openai.com/v1", keyPrefix: "sk-", keyHint: "sk-...", docs: "platform.openai.com/api-keys" },
  { id: "anthropic", name: "Anthropic / Claude", baseUrl: "https://api.anthropic.com/v1", keyPrefix: "sk-ant-", keyHint: "sk-ant-...", docs: "console.anthropic.com/settings/keys" },
  { id: "google", name: "Google / Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta", keyPrefix: "AIza", keyHint: "AIza...", docs: "aistudio.google.com/apikey" },
  { id: "openrouter", name: "OpenRouter (any model)", baseUrl: "https://openrouter.ai/api/v1", keyPrefix: "sk-or-", keyHint: "sk-or-...", docs: "openrouter.ai/keys" },
  { id: "custom", name: "Custom / self-hosted", baseUrl: "", keyPrefix: "", keyHint: "any bearer token", docs: "Your own OpenAI-compatible endpoint" },
];

export function modelSpec(id: string): ModelSpec | undefined {
  return MODELS.find((m) => m.id === id);
}

export function categoryName(id: string): string {
  return CATEGORIES.find((c) => c.id === id)?.name ?? "Other";
}

export function providerName(id: string): string {
  return PROVIDERS.find((p) => p.id === id)?.name ?? id;
}

export function tokensToCents(tokens: number): number {
  return Math.round(tokens * config.tokenCents);
}

export function centsToTokens(cents: number): number {
  return Math.round(cents / config.tokenCents);
}

export function usd(tokens: number): string {
  return `$${(tokensToCents(tokens) / 100).toFixed(2)}`;
}

export function platformFee(tokens: number): number {
  return Math.floor((tokens * config.platformFeeBps) / 10000);
}

export function computeCostTokens(inputTokens: number, outputTokens: number, modelId: string): number {
  const spec = modelSpec(modelId);
  const inputRate = spec?.inputPerMillion ?? 3;
  const outputRate = spec?.outputPerMillion ?? 15;
  const usdCost = (inputTokens / 1_000_000) * inputRate + (outputTokens / 1_000_000) * outputRate;
  const cents = usdCost * 100;
  const withMargin = cents * (1 + config.computeMarginBps / 10000);
  return Math.max(1, Math.ceil(withMargin / config.tokenCents));
}

export const flags = {
  get stripe() {
    return Boolean(process.env.STRIPE_SECRET_KEY);
  },
  get stripeWebhook() {
    return Boolean(process.env.STRIPE_WEBHOOK_SECRET);
  },
  get supabase() {
    return Boolean(process.env.DATABASE_URL);
  },
  get platformOpenAI() {
    return Boolean(process.env.PLATFORM_OPENAI_KEY);
  },
  get platformAnthropic() {
    return Boolean(process.env.PLATFORM_ANTHROPIC_KEY);
  },
  get platformGoogle() {
    return Boolean(process.env.PLATFORM_GOOGLE_KEY);
  },
  get appUrl() {
    return process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  },
};