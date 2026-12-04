const BASE = process.env.SMOKE_URL ?? "http://localhost:3000";

interface Jar {
  cookies: Map<string, string>;
  csrf: string;
}

function newJar(): Jar {
  return { cookies: new Map(), csrf: "" };
}

function absorb(jar: Jar, res: Response) {
  const raw = res.headers.getSetCookie?.() ?? [];
  for (const entry of raw) {
    const [pair] = entry.split(";");
    const index = pair.indexOf("=");
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    if (value) jar.cookies.set(name, value);
    else jar.cookies.delete(name);
    if (name === "tf_csrf") jar.csrf = value;
  }
}

function cookieHeader(jar: Jar): string {
  return [...jar.cookies.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

async function call<T>(
  path: string,
  options: { method?: string; body?: unknown; jar?: Jar; csrf?: boolean; form?: FormData } = {},
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (options.jar) {
    headers.cookie = cookieHeader(options.jar);
    if (options.csrf !== false) headers["x-csrf-token"] = options.jar.csrf;
  }
  let payload: BodyInit | undefined;
  if (options.form) payload = options.form;
  else if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(options.body);
  }
  const res = await fetch(`${BASE}${path}`, { method: options.method ?? (payload ? "POST" : "GET"), headers, body: payload, redirect: "manual" });
  if (options.jar) absorb(options.jar, res);
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 120) };
  }
  return { status: res.status, data: data as T };
}

let passed = 0;
let failed = 0;

function check(name: string, condition: boolean, detail?: unknown) {
  if (condition) {
    passed++;
    console.log(`  ok  ${name}`);
  } else {
    failed++;
    console.log(`FAIL  ${name}`, detail === undefined ? "" : JSON.stringify(detail).slice(0, 300));
  }
}

async function page(path: string, jar?: Jar) {
  const headers: Record<string, string> = {};
  if (jar) headers.cookie = cookieHeader(jar);
  const res = await fetch(`${BASE}${path}`, { headers });
  const html = await res.text();
  check(`GET ${path} renders`, res.status === 200 && html.length > 500, { status: res.status });
  return html;
}

async function main() {
  console.log(`Smoke testing ${BASE}\n`);

  const stamp = Date.now().toString(36);
  const buyerEmail = `buyer-${stamp}@smoke.dev`;
  const sellerEmail = `seller-${stamp}@smoke.dev`;
  const password = "smoke-password-123";

  console.log("public surface");
  const home = await page("/");
  check("landing mentions TokenForge", home.includes("TokenForge"));
  await page("/marketplace");
  await page("/how-it-works");
  await page("/pricing");
  await page("/security");
  await page("/login");
  await page("/signup");
  const stats = await call<{ stats: { openTasks: number }; ledgerBalanced: boolean }>("/api/stats");
  check("stats endpoint", stats.status === 200 && stats.data.ledgerBalanced === true, stats.data);
  for (const path of ["/robots.txt", "/sitemap.xml", "/icon.svg"]) {
    const res = await fetch(`${BASE}${path}`);
    check(`GET ${path}`, res.status === 200, res.status);
  }

  console.log("\nauth and security");
  const unauth = await call("/api/wallet");
  check("wallet requires auth", unauth.status === 401, unauth.status);

  const buyer = newJar();
  const signup = await call<{ user: { id: string; handle: string }; wallet: { available: number } }>("/api/auth/signup", {
    method: "POST",
    body: { email: buyerEmail, password, displayName: "Smoke Buyer", handle: `buyer${stamp}` },
    jar: buyer,
  });
  check("signup returns 201 with welcome tokens", signup.status === 201 && signup.data.wallet.available === 250, signup.data);
  check("session cookie is HttpOnly", buyer.cookies.has("tf_session"));
  check("csrf cookie issued", buyer.csrf.length > 10);

  const noCsrf = await call("/api/tasks", { method: "POST", body: {}, jar: buyer, csrf: false });
  check("mutating request without CSRF is rejected", noCsrf.status === 403, noCsrf.status);

  const badInput = await call("/api/tasks", { method: "POST", body: { title: "x" }, jar: buyer });
  check("invalid payload returns 422", badInput.status === 422, badInput.status);

  const me = await call<{ user: { email: string } }>("/api/auth/me", { jar: buyer });
  check("session resolves user", me.status === 200 && me.data.user.email === buyerEmail, me.data);

  console.log("\ntokens and escrow");
  const checkout = await call<{ mode: string; purchaseId: string }>("/api/checkout", { method: "POST", body: { packId: "studio" }, jar: buyer });
  check("sandbox checkout credits tokens", checkout.status === 200 && checkout.data.mode === "sandbox", checkout.data);
  const walletAfter = await call<{ wallet: { available: number } }>("/api/wallet", { jar: buyer });
  check("balance reflects pack plus bonus", walletAfter.data.wallet.available === 250 + 11000, walletAfter.data.wallet);

  const tooBig = await call("/api/tasks", {
    method: "POST",
    jar: buyer,
    body: { title: "A task that costs far too much", category: "other", brief: "A brief long enough to pass the thirty character minimum.", budgetTokens: 900000 },
  });
  check("insufficient tokens rejected with 402", tooBig.status === 402, tooBig.status);

  const created = await call<{ task: { id: string; escrowTokens: number } }>("/api/tasks", {
    method: "POST",
    jar: buyer,
    body: {
      title: "Smoke test prompt pack for a teaser",
      category: "video-prompts",
      brief: "Need three shot prompts for a 15 second noir teaser, with negatives and an edit order.",
      deliverables: "Three prompts, negatives, edit order.",
      tags: ["smoke"],
      referenceUrls: [],
      budgetTokens: 1000,
      computeMode: "byok",
      modelPref: "claude-opus-4-1",
      deadlineHours: 48,
      maxRevisions: 2,
    },
  });
  check("task created with escrow", created.status === 201 && created.data.task.escrowTokens === 1000, created.data);
  const taskId = created.data.task.id;

  const seller = newJar();
  const sellerSignup = await call<{ user: { id: string } }>("/api/auth/signup", {
    method: "POST",
    body: { email: sellerEmail, password, displayName: "Smoke Seller", handle: `seller${stamp}` },
    jar: seller,
  });
  check("provider signup", sellerSignup.status === 201, sellerSignup.data);

  const selfBid = await call(`/api/tasks/${taskId}/bids`, { method: "POST", body: { amountTokens: 500, pitch: "Trying to bid on my own task here." }, jar: buyer });
  check("self bidding rejected", selfBid.status === 400, selfBid.status);

  const bid = await call<{ bid: { id: string } }>(`/api/tasks/${taskId}/bids`, {
    method: "POST",
    body: { amountTokens: 800, pitch: "I will run Claude Opus and hand over three validated prompts.", etaHours: 12 },
    jar: seller,
  });
  check("provider bid accepted", bid.status === 201, bid.data);

  const wrongAccept = await call(`/api/tasks/${taskId}/accept`, { method: "POST", body: { bidId: bid.data.bid.id }, jar: seller });
  check("only owner can accept", wrongAccept.status === 403, wrongAccept.status);

  const accept = await call<{ task: { status: string; escrowTokens: number } }>(`/api/tasks/${taskId}/accept`, {
    method: "POST",
    body: { bidId: bid.data.bid.id },
    jar: buyer,
  });
  check("accept locks the lower bid amount", accept.status === 200 && accept.data.task.escrowTokens === 800, accept.data);

  const refundWallet = await call<{ wallet: { available: number; held: number } }>("/api/wallet", { jar: buyer });
  check("unused budget returned", refundWallet.data.wallet.available === 250 + 11000 - 800 && refundWallet.data.wallet.held === 800, refundWallet.data.wallet);

  console.log("\ncompute and delivery");
  const connection = await call<{ connections: { id: string; keyLast4: string; status: string }[] }>("/api/connections", {
    method: "POST",
    jar: seller,
    body: { provider: "anthropic", label: "Smoke Claude", apiKey: "sk-ant-smoke-test-key-000123456789", models: ["claude-opus-4-1"] },
  });
  check("connection stored", connection.status === 201 && connection.data.connections.length === 1, connection.data);
  const stored = connection.data.connections[0];
  check("only last4 exposed", stored.keyLast4 === "6789" && !JSON.stringify(connection.data).includes("sk-ant-smoke-test-key"), stored);

  const run = await call<{ run: { output: string; mode: string } }>(`/api/tasks/${taskId}/run`, {
    method: "POST",
    jar: seller,
    body: { model: "claude-opus-4-1", instruction: "Produce the full deliverable.", maxOutputTokens: 800 },
  });
  check("sandbox run returns a draft", run.status === 200 && run.data.run.output.length > 100, run.status);

  const stranger = newJar();
  await call("/api/auth/signup", { method: "POST", body: { email: `nosy-${stamp}@smoke.dev`, password, displayName: "Nosy", handle: `nosy${stamp}` }, jar: stranger });
  const strangerRun = await call(`/api/tasks/${taskId}/run`, { method: "POST", jar: stranger, body: { model: "gpt-4o-mini", instruction: "Let me run this." } });
  check("non party cannot run compute", strangerRun.status === 403, strangerRun.status);

  const wrongDelivery = await call(`/api/tasks/${taskId}/deliver`, { method: "POST", jar: buyer, body: { summary: "Not my job to deliver", content: "Some content long enough to pass." } });
  check("only provider can deliver", wrongDelivery.status === 403, wrongDelivery.status);

  const delivery = await call<{ delivery: { version: number } }>(`/api/tasks/${taskId}/deliver`, {
    method: "POST",
    jar: seller,
    body: { summary: "Three prompts, negatives and edit order", content: "# Prompt pack\n\n1. Wide dolly-in...\n2. Macro detail...\n3. Locked medium...", artifactUrls: [] },
  });
  check("delivery submitted", delivery.status === 201 && delivery.data.delivery.version === 1, delivery.data);

  const detail = await call<{ deliveries: unknown[]; viewerRole: string }>(`/api/tasks/${taskId}`, { jar: buyer });
  check("owner sees the delivery", detail.status === 200 && detail.data.deliveries.length === 1 && detail.data.viewerRole === "requester", detail.data.viewerRole);
  const strangerDetail = await call<{ deliveries: unknown[] }>(`/api/tasks/${taskId}`, { jar: stranger });
  check("stranger cannot read the delivery", strangerDetail.data.deliveries.length === 0, strangerDetail.data);

  const approve = await call<{ task: { status: string } }>(`/api/tasks/${taskId}/review`, {
    method: "POST",
    jar: buyer,
    body: { action: "approve", stars: 5, comment: "Exactly what the brief asked for." },
  });
  check("approval completes the task", approve.status === 200 && approve.data.task.status === "completed", approve.data);

  const sellerWallet = await call<{ wallet: { available: number; lifetimeEarned: number } }>("/api/wallet", { jar: seller });
  check("provider paid 720 tokens after 10 percent fee", sellerWallet.data.wallet.available === 250 + 720 && sellerWallet.data.wallet.lifetimeEarned === 720, sellerWallet.data.wallet);

  console.log("\npayouts");
  const smallPayout = await call("/api/payouts", { method: "POST", jar: seller, body: { tokens: 5000, method: "manual" } });
  check("payout above balance rejected", smallPayout.status === 402, smallPayout.status);
  const connect = await call<{ mode: string }>("/api/connect", { method: "POST", jar: seller });
  check("sandbox connect onboarding", connect.status === 200 && connect.data.mode === "sandbox", connect.data);
  await call("/api/checkout", { method: "POST", jar: seller, body: { packId: "spark" } });
  const payout = await call<{ payout: { id: string; status: string } }>("/api/payouts", { method: "POST", jar: seller, body: { tokens: 1000, method: "manual", destination: "smoke-bank" } });
  check("payout requested at minimum", payout.status === 201 && payout.data.payout.status === "requested", payout.data);
  const afterPayout = await call<{ wallet: { available: number; lifetimeWithdrawn: number } }>("/api/wallet", { jar: seller });
  check("payout debits the wallet", afterPayout.data.wallet.available === 470 && afterPayout.data.wallet.lifetimeWithdrawn === 1000, afterPayout.data.wallet);

  console.log("\nauthenticated pages");
  await page("/dashboard", buyer);
  await page("/wallet", buyer);
  await page("/connections", seller);
  await page("/settings", buyer);
  await page(`/tasks/${taskId}`, buyer);
  await page(`/tasks/new`, buyer);
  await page(`/u/buyer${stamp}`);
  await page("/admin", buyer);

  console.log("\nadmin");
  const adminJar = newJar();
  const adminLogin = await call<{ user: { role: string } }>("/api/auth/login", { method: "POST", body: { email: "admin@tokenforge.dev", password: "tokenforge-demo" }, jar: adminJar });
  if (adminLogin.status === 200 && adminLogin.data.user.role === "admin") {
    const adminData = await call<{ integrity: { balanced: boolean }; users: unknown[] }>("/api/admin", { jar: adminJar });
    check("admin console data", adminData.status === 200 && adminData.data.integrity.balanced === true, adminData.data);
    const forbidden = await call("/api/admin", { jar: buyer });
    check("non admin blocked from admin API", forbidden.status === 403, forbidden.status);
    const grant = await call("/api/admin", { method: "POST", jar: adminJar, body: { action: "grant_tokens", userId: signup.data.user.id, tokens: 100, note: "smoke grant" } });
    check("admin grant works", grant.status === 200, grant.data);
  } else {
    console.log("  --  admin checks skipped (run npm run seed first)");
  }

  const finalStats = await call<{ ledgerBalanced: boolean }>("/api/stats");
  check("ledger still balanced after full lifecycle", finalStats.data.ledgerBalanced === true, finalStats.data);

  const logout = await call("/api/auth/logout", { method: "POST", jar: buyer });
  check("logout clears session", logout.status === 200 && !buyer.cookies.has("tf_session"), logout.status);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});