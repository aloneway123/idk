import { z } from "zod";
import { CATEGORIES, config, MODELS, PROVIDERS, TOKEN_PACKS } from "./config";

const categoryIds = CATEGORIES.map((c) => c.id) as [string, ...string[]];
const providerIds = PROVIDERS.map((p) => p.id) as [string, ...string[]];

export const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters")
  .max(200, "Password is too long");

export const signupSchema = z.object({
  email: z.string().email("Enter a valid email").max(200),
  password: passwordSchema,
  displayName: z.string().min(2, "Tell us your name").max(60),
  handle: z.string().max(24).optional(),
});

export const loginSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(1).max(200),
});

export const taskCreateSchema = z.object({
  title: z.string().min(8, "Give the task a clear title").max(140),
  category: z.enum(categoryIds),
  brief: z.string().min(30, "Describe the work in at least 30 characters").max(config.maxBriefLength),
  deliverables: z.string().max(4000).optional().default(""),
  tags: z.array(z.string().min(1).max(24)).max(8).optional().default([]),
  referenceUrls: z.array(z.string().url("References must be valid URLs").max(500)).max(8).optional().default([]),
  budgetTokens: z.number().int().min(config.minTaskTokens).max(config.maxTaskTokens),
  computeMode: z.enum(["byok", "platform"]).optional().default("byok"),
  modelPref: z.string().max(80).optional().default(""),
  deadlineHours: z.number().int().min(1).max(24 * 90).optional(),
  maxRevisions: z.number().int().min(0).max(5).optional().default(2),
});

export const taskUpdateSchema = z.object({
  title: z.string().min(8).max(140).optional(),
  brief: z.string().min(30).max(config.maxBriefLength).optional(),
  deliverables: z.string().max(4000).optional(),
  tags: z.array(z.string().min(1).max(24)).max(8).optional(),
  referenceUrls: z.array(z.string().url().max(500)).max(8).optional(),
  budgetTokens: z.number().int().min(config.minTaskTokens).max(config.maxTaskTokens).optional(),
  deadlineHours: z.number().int().min(1).max(24 * 90).optional(),
});

export const bidSchema = z.object({
  amountTokens: z.number().int().min(config.minBidTokens).max(config.maxTaskTokens),
  pitch: z.string().min(20, "Explain your approach in at least 20 characters").max(4000),
  etaHours: z.number().int().min(1).max(24 * 60).optional().default(24),
});

export const deliverSchema = z.object({
  summary: z.string().min(10, "Summarise what you delivered").max(2000),
  content: z.string().min(20, "Include the actual deliverable").max(60_000),
  artifactUrls: z.array(z.string().url().max(500)).max(10).optional().default([]),
});

export const reviewSchema = z.object({
  action: z.enum(["approve", "request_changes", "dispute"]),
  note: z.string().max(4000).optional().default(""),
  stars: z.number().int().min(1).max(5).optional(),
  comment: z.string().max(2000).optional().default(""),
});

export const messageSchema = z.object({
  body: z.string().min(1).max(4000),
});

export const connectionSchema = z.object({
  provider: z.enum(providerIds),
  label: z.string().min(2).max(60),
  apiKey: z.string().min(12, "Paste a real API key").max(400),
  baseUrl: z.string().url().max(300).optional().or(z.literal("")).default(""),
  models: z.array(z.string().min(1).max(80)).max(20).optional().default([]),
});

export const runSchema = z.object({
  model: z.string().min(2).max(80),
  connectionId: z.string().uuid().optional(),
  instruction: z.string().min(4).max(8000),
  maxOutputTokens: z.number().int().min(64).max(8000).optional().default(1500),
});

export const checkoutSchema = z.object({
  packId: z.enum(TOKEN_PACKS.map((p) => p.id) as [string, ...string[]]),
});

export const payoutSchema = z.object({
  tokens: z.number().int().min(config.minPayoutTokens).max(config.maxTaskTokens),
  destination: z.string().max(200).optional().default(""),
  method: z.enum(["manual", "stripe_connect"]).optional().default("manual"),
});

export const profileSchema = z.object({
  displayName: z.string().min(2).max(60).optional(),
  bio: z.string().max(1000).optional(),
  skills: z.array(z.string().min(1).max(30)).max(12).optional(),
});

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: passwordSchema,
});

export const disputeResolveSchema = z.object({
  resolution: z.enum(["resolved_provider", "resolved_requester", "split"]),
  note: z.string().min(5).max(4000),
});

export const adminActionSchema = z.object({
  action: z.enum(["suspend", "reinstate", "grant_tokens", "resolve_dispute", "mark_payout"]),
  userId: z.string().uuid().optional(),
  taskId: z.string().uuid().optional(),
  payoutId: z.string().uuid().optional(),
  tokens: z.number().int().min(1).max(config.maxTaskTokens).optional(),
  resolution: z.enum(["resolved_provider", "resolved_requester", "split"]).optional(),
  note: z.string().max(4000).optional().default(""),
  payoutStatus: z.enum(["processing", "paid", "rejected"]).optional(),
});

export const taskQuerySchema = z.object({
  q: z.string().max(120).optional(),
  category: z.string().max(40).optional(),
  status: z.string().max(40).optional(),
  mode: z.string().max(20).optional(),
  min: z.coerce.number().int().min(0).optional(),
  max: z.coerce.number().int().min(0).optional(),
  sort: z.enum(["newest", "budget", "ending"]).optional().default("newest"),
  page: z.coerce.number().int().min(1).max(500).optional().default(1),
  mine: z.enum(["requester", "provider", "all"]).optional(),
});

export const modelIds = MODELS.map((m) => m.id);