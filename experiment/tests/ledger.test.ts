import { describe, expect, it, beforeAll } from "vitest";
import { freshDatabase, type Fresh } from "./helpers";

let lib: Fresh;

beforeAll(async () => {
  lib = await freshDatabase();
});

describe("vault", () => {
  it("seals and recovers a secret without exposing it", async () => {
    const secret = "sk-ant-super-secret-key-1234567890";
    const sealed = await lib.crypto.sealSecret(secret);
    expect(sealed.ciphertext).not.toContain(secret);
    expect(sealed.last4).toBe("7890");
    expect(sealed.fingerprint).toHaveLength(16);
    const opened = await lib.crypto.openSecret(sealed);
    expect(opened).toBe(secret);
  });

  it("rejects tampered ciphertext", async () => {
    const sealed = await lib.crypto.sealSecret("sk-test-abcdef");
    const bytes = Buffer.from(sealed.ciphertext, "base64");
    bytes[0] = bytes[0] ^ 0xff;
    await expect(
      lib.crypto.openSecret({ ...sealed, ciphertext: bytes.toString("base64") }),
    ).rejects.toThrow();
  });

  it("hashes passwords with scrypt and verifies them", () => {
    const hash = lib.crypto.hashPassword("correct horse battery staple");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(lib.crypto.verifyPassword("correct horse battery staple", hash)).toBe(true);
    expect(lib.crypto.verifyPassword("wrong password", hash)).toBe(false);
  });
});

describe("ledger", () => {
  it("keeps the global ledger balanced across a full job lifecycle", async () => {
    const requester = await lib.auth.registerUser({ email: "buyer@test.dev", password: "password-one", displayName: "Buyer" });
    const provider = await lib.auth.registerUser({ email: "seller@test.dev", password: "password-two", displayName: "Seller" });
    await lib.db.getDb().then((db) =>
      db.tx(async (q) => {
        await lib.payments.grantTokens(q, requester.id, 5000, "admin_grant", "test funding");
      }),
    );

    const task = await lib.tasks.createTask(requester, {
      title: "A test job with enough characters",
      category: "video-prompts",
      brief: "A brief that is definitely longer than thirty characters for validation.",
      deliverables: "One artifact",
      tags: ["test"],
      referenceUrls: [],
      budgetTokens: 1000,
      computeMode: "byok",
      modelPref: "",
      maxRevisions: 2,
    });
    expect(task.escrowTokens).toBe(1000);

    const bid = await lib.tasks.placeBid(provider, task.id, { amountTokens: 800, pitch: "I will deliver this with my own Claude key.", etaHours: 24 });
    await lib.tasks.acceptBid(requester, task.id, bid.id);
    await lib.tasks.submitDelivery(provider, task.id, { summary: "Delivered the artifact", content: "The actual deliverable content goes here.", artifactUrls: [] });
    await lib.tasks.approveDelivery(requester, task.id, { stars: 5, comment: "Great" });

    const buyerWallet = await lib.ledger.walletSummary(requester.id);
    const sellerWallet = await lib.ledger.walletSummary(provider.id);
    expect(buyerWallet.available).toBe(250 + 5000 - 800);
    expect(buyerWallet.held).toBe(0);
    expect(sellerWallet.available).toBe(250 + 800 - 80);
    expect(sellerWallet.lifetimeEarned).toBe(720);

    const integrity = await lib.ledger.ledgerIntegrity();
    expect(integrity.balanced).toBe(true);
    expect(integrity.total).toBe(0);
  });

  it("lists wallet and escrow entries for a user", async () => {
    const user = await lib.auth.registerUser({ email: "ledger-list@test.dev", password: "password-five", displayName: "Lister" });
    const task = await lib.tasks.createTask(user, {
      title: "A task to appear in the ledger",
      category: "other",
      brief: "A brief that is definitely longer than thirty characters for validation.",
      deliverables: "",
      tags: [],
      referenceUrls: [],
      budgetTokens: 100,
      computeMode: "byok",
      modelPref: "",
      maxRevisions: 1,
    });
    const entries = await lib.ledger.userLedger(user.id, 50);
    expect(entries.length).toBeGreaterThanOrEqual(3);
    expect(entries.some((entry) => entry.account === `escrow:${task.id}`)).toBe(true);
    expect(entries.some((entry) => entry.kind === "welcome_grant")).toBe(true);
    const summary = await lib.ledger.walletSummary(user.id);
    expect(summary.held).toBe(100);
    expect(summary.available).toBe(150);
  });

  it("refuses to escrow more than the wallet holds", async () => {
    const user = await lib.auth.registerUser({ email: "poor@test.dev", password: "password-three", displayName: "Poor" });
    await expect(
      lib.tasks.createTask(user, {
        title: "An unaffordable job title here",
        category: "other",
        brief: "A brief that is definitely longer than thirty characters for validation.",
        deliverables: "",
        tags: [],
        referenceUrls: [],
        budgetTokens: 100000,
        computeMode: "byok",
        modelPref: "",
        maxRevisions: 1,
      }),
    ).rejects.toMatchObject({ code: "insufficient_tokens" });
    const integrity = await lib.ledger.ledgerIntegrity();
    expect(integrity.balanced).toBe(true);
  });

  it("returns escrow when a task is cancelled", async () => {
    const user = await lib.auth.registerUser({ email: "cancel@test.dev", password: "password-four", displayName: "Cancel" });
    const before = await lib.ledger.walletSummary(user.id);
    const task = await lib.tasks.createTask(user, {
      title: "A job that will be cancelled",
      category: "other",
      brief: "A brief that is definitely longer than thirty characters for validation.",
      deliverables: "",
      tags: [],
      referenceUrls: [],
      budgetTokens: 100,
      computeMode: "byok",
      modelPref: "",
      maxRevisions: 1,
    });
    await lib.tasks.cancelTask(user, task.id);
    const after = await lib.ledger.walletSummary(user.id);
    expect(after.available).toBe(before.available);
    expect(after.held).toBe(0);
  });
});