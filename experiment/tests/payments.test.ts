import { describe, expect, it, beforeAll } from "vitest";
import { freshDatabase, type Fresh } from "./helpers";
import { TOKEN_PACKS, computeCostTokens, platformFee, tokensToCents } from "@/lib/config";
import { signupSchema, taskCreateSchema, bidSchema, connectionSchema } from "@/lib/validation";

let lib: Fresh;

beforeAll(async () => {
  lib = await freshDatabase();
});

describe("token economics", () => {
  it("maps tokens to cents and takes a 10 percent fee", () => {
    expect(tokensToCents(1000)).toBe(1000);
    expect(platformFee(1000)).toBe(100);
    expect(platformFee(99)).toBe(9);
    expect(platformFee(0)).toBe(0);
  });

  it("meters compute cost with a margin", () => {
    const cheap = computeCostTokens(1000, 1000, "gpt-4o-mini");
    const flagship = computeCostTokens(1000, 1000, "claude-opus-4-1");
    expect(flagship).toBeGreaterThan(cheap);
    expect(cheap).toBeGreaterThanOrEqual(1);
  });

  it("prices packs consistently", () => {
    for (const pack of TOKEN_PACKS) {
      expect(pack.tokens + pack.bonus).toBeGreaterThan(0);
      expect(pack.priceCents).toBeGreaterThan(0);
    }
  });
});

describe("sandbox payments", () => {
  it("credits a pack instantly when Stripe is not configured", async () => {
    const user = await lib.auth.registerUser({ email: "buyer@pay.dev", password: "password-long-enough", displayName: "Buyer" });
    const before = await lib.ledger.walletSummary(user.id);
    const result = await lib.payments.startCheckout(user, "studio");
    expect(result.mode).toBe("sandbox");
    const after = await lib.ledger.walletSummary(user.id);
    const pack = TOKEN_PACKS.find((p) => p.id === "studio")!;
    expect(after.available - before.available).toBe(pack.tokens + pack.bonus);
    expect((await lib.ledger.ledgerIntegrity()).balanced).toBe(true);
  });

  it("is idempotent when a purchase is fulfilled twice", async () => {
    const user = await lib.auth.registerUser({ email: "idem@pay.dev", password: "password-long-enough", displayName: "Idem" });
    const result = await lib.payments.startCheckout(user, "spark");
    const before = await lib.ledger.walletSummary(user.id);
    await lib.payments.fulfillPurchase(result.purchaseId, "sandbox_repeat");
    const after = await lib.ledger.walletSummary(user.id);
    expect(after.available).toBe(before.available);
  });

  it("moves tokens through a payout and back when rejected", async () => {
    const user = await lib.auth.registerUser({ email: "cashout@pay.dev", password: "password-long-enough", displayName: "Cashout" });
    const db = await lib.db.getDb();
    await db.tx(async (q) => {
      await lib.payments.grantTokens(q, user.id, 5000, "admin_grant", "test funding");
    });
    const payout = await lib.payments.requestPayout(user, { tokens: 2000, method: "manual", destination: "bank" });
    expect(payout.status).toBe("requested");
    const held = await lib.ledger.walletSummary(user.id);
    expect(held.available).toBe(250 + 5000 - 2000);

    await lib.payments.settlePayout(payout.id, "rejected", "Bank details invalid");
    const returned = await lib.ledger.walletSummary(user.id);
    expect(returned.available).toBe(250 + 5000);
    expect((await lib.ledger.ledgerIntegrity()).balanced).toBe(true);
  });

  it("settles a payout and removes the tokens from circulation", async () => {
    const user = await lib.auth.registerUser({ email: "paid@pay.dev", password: "password-long-enough", displayName: "Paid" });
    const db = await lib.db.getDb();
    await db.tx(async (q) => {
      await lib.payments.grantTokens(q, user.id, 4000, "admin_grant", "test funding");
    });
    const payout = await lib.payments.requestPayout(user, { tokens: 1500, method: "manual", destination: "bank" });
    const settled = await lib.payments.settlePayout(payout.id, "paid", "Sent");
    expect(settled.status).toBe("paid");
    const summary = await lib.ledger.walletSummary(user.id);
    expect(summary.available).toBe(250 + 4000 - 1500);
    expect(summary.lifetimeWithdrawn).toBe(1500);
    await expect(lib.payments.settlePayout(payout.id, "paid", "again")).rejects.toMatchObject({ code: "settled" });
    expect((await lib.ledger.ledgerIntegrity()).balanced).toBe(true);
  });

  it("refuses payouts below the minimum and above the balance", async () => {
    const user = await lib.auth.registerUser({ email: "small@pay.dev", password: "password-long-enough", displayName: "Small" });
    await expect(lib.payments.requestPayout(user, { tokens: 1000, method: "manual", destination: "" })).rejects.toMatchObject({ code: "insufficient_tokens" });
  });
});

describe("validation", () => {
  it("rejects weak signups", () => {
    expect(signupSchema.safeParse({ email: "nope", password: "short", displayName: "A" }).success).toBe(false);
    expect(signupSchema.safeParse({ email: "a@b.co", password: "long-enough-password", displayName: "Valid Name" }).success).toBe(true);
  });

  it("rejects thin briefs and tiny budgets", () => {
    const base = { title: "A sufficiently long title", category: "other", brief: "too short", budgetTokens: 5 };
    expect(taskCreateSchema.safeParse(base).success).toBe(false);
    expect(
      taskCreateSchema.safeParse({ ...base, brief: "A brief that is long enough to pass the thirty character minimum.", budgetTokens: 100 }).success,
    ).toBe(true);
  });

  it("rejects unknown categories and providers", () => {
    expect(
      taskCreateSchema.safeParse({ title: "A sufficiently long title", category: "nope", brief: "A brief that is long enough to pass validation.", budgetTokens: 100 }).success,
    ).toBe(false);
    expect(connectionSchema.safeParse({ provider: "nope", label: "My key", apiKey: "sk-1234567890abcdef" }).success).toBe(false);
    expect(connectionSchema.safeParse({ provider: "anthropic", label: "My key", apiKey: "sk-ant-1234567890abcdef" }).success).toBe(true);
  });

  it("requires a real pitch on bids", () => {
    expect(bidSchema.safeParse({ amountTokens: 100, pitch: "short" }).success).toBe(false);
    expect(bidSchema.safeParse({ amountTokens: 100, pitch: "A pitch with enough detail to pass." }).success).toBe(true);
  });
});

describe("ai engine", () => {
  it("produces a structured sandbox draft without a key", async () => {
    const { result, mode } = await lib.ai.complete({
      provider: "anthropic",
      model: "claude-opus-4-1",
      apiKey: "",
      system: "You are helpful.",
      prompt: "Write three shot prompts for a noir teaser.",
      maxOutputTokens: 500,
    });
    expect(mode).toBe("demo");
    expect(result.text).toContain("Deliverable draft");
    expect(result.promptTokens).toBeGreaterThan(0);
    expect(result.completionTokens).toBeGreaterThan(0);
  });
});