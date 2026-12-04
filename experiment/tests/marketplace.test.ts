import { describe, expect, it, beforeAll } from "vitest";
import { freshDatabase, type Fresh } from "./helpers";
import type { User } from "@/types";

let lib: Fresh;
let requester: User;
let provider: User;
let stranger: User;

const brief = "A brief that is definitely longer than thirty characters for validation.";

async function fundedUser(email: string, name: string, tokens: number) {
  const user = await lib.auth.registerUser({ email, password: "password-long-enough", displayName: name });
  const db = await lib.db.getDb();
  await db.tx(async (q) => {
    await lib.payments.grantTokens(q, user.id, tokens, "admin_grant", "test funding");
  });
  return user;
}

async function newTask(owner: User, budget = 1000) {
  return lib.tasks.createTask(owner, {
    title: "A marketplace rule test task",
    category: "scene-creation",
    brief,
    deliverables: "One artifact",
    tags: [],
    referenceUrls: [],
    budgetTokens: budget,
    computeMode: "byok",
    modelPref: "",
    maxRevisions: 1,
  });
}

beforeAll(async () => {
  lib = await freshDatabase();
  requester = await fundedUser("owner@rules.dev", "Owner", 20000);
  provider = await fundedUser("worker@rules.dev", "Worker", 1000);
  stranger = await fundedUser("other@rules.dev", "Other", 1000);
});

describe("marketplace rules", () => {
  it("prevents bidding on your own task and over budget", async () => {
    const task = await newTask(requester, 500);
    await expect(lib.tasks.placeBid(requester, task.id, { amountTokens: 100, pitch: "My own bid attempt here.", etaHours: 5 })).rejects.toMatchObject({ code: "self_bid" });
    await expect(lib.tasks.placeBid(provider, task.id, { amountTokens: 900, pitch: "An over budget bid attempt.", etaHours: 5 })).rejects.toMatchObject({ code: "over_budget" });
  });

  it("returns the unused budget when a lower bid is accepted", async () => {
    const task = await newTask(requester, 1000);
    const before = await lib.ledger.walletSummary(requester.id);
    const bid = await lib.tasks.placeBid(provider, task.id, { amountTokens: 600, pitch: "A lower bid that saves budget.", etaHours: 12 });
    const assigned = await lib.tasks.acceptBid(requester, task.id, bid.id);
    expect(assigned.escrowTokens).toBe(600);
    expect(assigned.budgetTokens).toBe(600);
    const after = await lib.ledger.walletSummary(requester.id);
    expect(after.available).toBe(before.available + 400);
    expect(after.held).toBe(before.held - 400);
  });

  it("only lets the owner accept a bid", async () => {
    const task = await newTask(requester, 400);
    const bid = await lib.tasks.placeBid(provider, task.id, { amountTokens: 300, pitch: "A perfectly reasonable pitch.", etaHours: 12 });
    await expect(lib.tasks.acceptBid(stranger, task.id, bid.id)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("only lets the assigned provider deliver", async () => {
    const task = await newTask(requester, 400);
    const bid = await lib.tasks.placeBid(provider, task.id, { amountTokens: 300, pitch: "A perfectly reasonable pitch.", etaHours: 12 });
    await lib.tasks.acceptBid(requester, task.id, bid.id);
    await expect(
      lib.tasks.submitDelivery(stranger, task.id, { summary: "Not my job", content: "Some content that is long enough.", artifactUrls: [] }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("enforces the revision limit", async () => {
    const task = await newTask(requester, 400);
    const bid = await lib.tasks.placeBid(provider, task.id, { amountTokens: 300, pitch: "A perfectly reasonable pitch.", etaHours: 12 });
    await lib.tasks.acceptBid(requester, task.id, bid.id);
    await lib.tasks.submitDelivery(provider, task.id, { summary: "First delivery", content: "Some content that is long enough.", artifactUrls: [] });
    await lib.tasks.requestChanges(requester, task.id, "Please tighten the second section.");
    await lib.tasks.submitDelivery(provider, task.id, { summary: "Second delivery", content: "Revised content that is long enough.", artifactUrls: [] });
    await expect(lib.tasks.requestChanges(requester, task.id, "Another round please.")).rejects.toMatchObject({ code: "revision_limit" });
  });

  it("freezes escrow on dispute and resolves it for the requester", async () => {
    const task = await newTask(requester, 500);
    const bid = await lib.tasks.placeBid(provider, task.id, { amountTokens: 500, pitch: "A perfectly reasonable pitch.", etaHours: 12 });
    await lib.tasks.acceptBid(requester, task.id, bid.id);
    await lib.tasks.submitDelivery(provider, task.id, { summary: "Weak delivery", content: "Some content that is long enough.", artifactUrls: [] });
    const disputed = await lib.tasks.openDispute(provider, task.id, "The brief changed after acceptance.");
    expect(disputed.status).toBe("disputed");

    const admin = await lib.auth.registerUser({ email: "admin@rules.dev", password: "password-long-enough", displayName: "Admin" });
    const db = await lib.db.getDb();
    await db.query(`update users set role = 'admin' where id = $1`, [admin.id]);
    const adminUser = (await lib.auth.findUserById(admin.id))!;

    const before = await lib.ledger.walletSummary(requester.id);
    const resolved = await lib.tasks.resolveDispute(adminUser, task.id, "resolved_requester", "Delivery did not match the brief.");
    expect(resolved.status).toBe("refunded");
    const after = await lib.ledger.walletSummary(requester.id);
    expect(after.available).toBe(before.available + 500);
    expect((await lib.ledger.ledgerIntegrity()).balanced).toBe(true);
  });

  it("splits escrow on a split resolution and keeps the ledger balanced", async () => {
    const task = await newTask(requester, 1000);
    const bid = await lib.tasks.placeBid(provider, task.id, { amountTokens: 1000, pitch: "A perfectly reasonable pitch.", etaHours: 12 });
    await lib.tasks.acceptBid(requester, task.id, bid.id);
    await lib.tasks.submitDelivery(provider, task.id, { summary: "Partial delivery", content: "Some content that is long enough.", artifactUrls: [] });
    await lib.tasks.openDispute(requester, task.id, "Half the artifacts are missing.");
    const adminUser = (await lib.auth.findUserByEmail("admin@rules.dev"))!;
    const providerBefore = await lib.ledger.walletSummary(provider.id);
    await lib.tasks.resolveDispute(adminUser, task.id, "split", "Both parties share responsibility.");
    const providerAfter = await lib.ledger.walletSummary(provider.id);
    expect(providerAfter.available - providerBefore.available).toBe(450);
    expect((await lib.ledger.ledgerIntegrity()).balanced).toBe(true);
  });

  it("hides deliveries and other bids from visitors", async () => {
    const task = await newTask(requester, 400);
    await lib.tasks.placeBid(provider, task.id, { amountTokens: 300, pitch: "A perfectly reasonable pitch.", etaHours: 12 });
    const visitorView = await lib.tasks.taskDetail(task.id, null);
    expect(visitorView?.deliveries).toHaveLength(0);
    expect(visitorView?.bids).toHaveLength(0);
    expect(visitorView?.viewerRole).toBe("visitor");
    const ownerView = await lib.tasks.taskDetail(task.id, requester);
    expect(ownerView?.bids).toHaveLength(1);
    expect(ownerView?.viewerRole).toBe("requester");
  });
});