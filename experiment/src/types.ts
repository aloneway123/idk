export type Role = "member" | "admin";

export type TaskStatus =
  | "open"
  | "assigned"
  | "delivered"
  | "revision"
  | "completed"
  | "disputed"
  | "cancelled"
  | "refunded";

export type ComputeMode = "byok" | "platform";

export interface User {
  id: string;
  email: string;
  displayName: string;
  handle: string;
  bio: string;
  skills: string[];
  avatarHue: number;
  role: Role;
  status: "active" | "suspended";
  stripeCustomerId: string | null;
  stripeAccountId: string | null;
  createdAt: string;
}

export interface PublicUser {
  id: string;
  displayName: string;
  handle: string;
  bio: string;
  skills: string[];
  avatarHue: number;
  createdAt: string;
  rating: number;
  ratingCount: number;
  completedJobs: number;
}

export interface Task {
  id: string;
  requesterId: string;
  title: string;
  category: string;
  brief: string;
  deliverables: string;
  tags: string[];
  referenceUrls: string[];
  budgetTokens: number;
  computeMode: ComputeMode;
  modelPref: string;
  status: TaskStatus;
  assignedProviderId: string | null;
  acceptedBidId: string | null;
  escrowTokens: number;
  revisionCount: number;
  maxRevisions: number;
  deadlineAt: string | null;
  views: number;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface TaskWithPeople extends Task {
  requester: PublicUser;
  provider: PublicUser | null;
  bidCount: number;
  fileCount: number;
}

export interface Bid {
  id: string;
  taskId: string;
  providerId: string;
  amountTokens: number;
  pitch: string;
  etaHours: number;
  status: "pending" | "accepted" | "rejected" | "withdrawn";
  createdAt: string;
  provider?: PublicUser;
}

export interface Delivery {
  id: string;
  taskId: string;
  providerId: string;
  version: number;
  summary: string;
  content: string;
  artifactUrls: string[];
  usage: Record<string, unknown>;
  createdAt: string;
}

export interface TaskEvent {
  id: string;
  taskId: string;
  actorId: string | null;
  kind: string;
  note: string;
  meta: Record<string, unknown>;
  createdAt: string;
}

export interface Message {
  id: string;
  taskId: string;
  senderId: string;
  body: string;
  createdAt: string;
  sender?: PublicUser;
}

export interface AiConnection {
  id: string;
  userId: string;
  provider: string;
  label: string;
  baseUrl: string;
  keyLast4: string;
  keyFingerprint: string;
  models: string[];
  status: "unverified" | "verified" | "error" | "revoked";
  lastError: string;
  createdAt: string;
  lastUsedAt: string | null;
  verifiedAt: string | null;
}

export interface LedgerEntry {
  id: number;
  txId: string;
  account: string;
  amount: number;
  createdAt: string;
  kind?: string;
  memo?: string;
}

export interface Purchase {
  id: string;
  userId: string;
  tokens: number;
  amountCents: number;
  currency: string;
  provider: string;
  providerRef: string;
  status: "pending" | "paid" | "failed" | "refunded";
  createdAt: string;
  paidAt: string | null;
}

export interface Payout {
  id: string;
  userId: string;
  tokens: number;
  amountCents: number;
  method: "manual" | "stripe_connect";
  destination: string;
  status: "requested" | "processing" | "paid" | "rejected";
  note: string;
  createdAt: string;
  processedAt: string | null;
}

export interface Notification {
  id: string;
  userId: string;
  kind: string;
  title: string;
  body: string;
  link: string;
  readAt: string | null;
  createdAt: string;
}

export interface AiRun {
  id: string;
  taskId: string | null;
  userId: string;
  connectionId: string | null;
  provider: string;
  model: string;
  mode: "byok" | "platform" | "demo";
  promptTokens: number;
  completionTokens: number;
  costTokens: number;
  output: string;
  status: "ok" | "error";
  error: string;
  latencyMs: number;
  createdAt: string;
}

export interface TaskFile {
  id: string;
  ownerId: string;
  taskId: string | null;
  name: string;
  mime: string;
  sizeBytes: number;
  createdAt: string;
}

export interface WalletSummary {
  available: number;
  held: number;
  lifetimeEarned: number;
  lifetimeSpent: number;
  lifetimePurchased: number;
  lifetimeWithdrawn: number;
}