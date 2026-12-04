import { getDb } from "../src/lib/db";
import { findUserByEmail, registerUser } from "../src/lib/auth";
import { grantTokens } from "../src/lib/payments";
import { acceptBid, approveDelivery, createTask, openDispute, placeBid, requestChanges, submitDelivery } from "../src/lib/tasks";
import { sealSecret, newId } from "../src/lib/crypto";
import { notify } from "../src/lib/notify";
import type { User } from "../src/types";

const PASSWORD = "tokenforge-demo";

interface SeedUser {
  email: string;
  displayName: string;
  handle: string;
  bio: string;
  skills: string[];
  role?: "admin";
  tokens: number;
}

const USERS: SeedUser[] = [
  { email: "admin@tokenforge.dev", displayName: "TokenForge Support", handle: "support", bio: "Marketplace operations and dispute resolution.", skills: ["trust", "operations"], role: "admin", tokens: 100000 },
  { email: "nova@studio.dev", displayName: "Nova Reyes", handle: "novareyes", bio: "Creative director at a small motion studio. I buy prompt systems that ship.", skills: ["direction", "video", "brand"], tokens: 25000 },
  { email: "kai@studio.dev", displayName: "Kai Moreno", handle: "kaimoreno", bio: "Product lead. I need agent workflows and copy pipelines, not vibes.", skills: ["product", "automation"], tokens: 30000 },
  { email: "lyra@studio.dev", displayName: "Lyra Chen", handle: "lyrachen", bio: "Prompt engineer. Claude Opus for structure, Runway and Veo for motion.", skills: ["claude", "video-prompts", "runway"], tokens: 4000 },
  { email: "orion@studio.dev", displayName: "Orion Blake", handle: "orionblake", bio: "World builder and scene artist. Consistent environments across shots.", skills: ["scenes", "midjourney", "lighting"], tokens: 3500 },
  { email: "mira@studio.dev", displayName: "Mira Solis", handle: "mirasolis", bio: "Automation engineer. I design agent chains with strict JSON contracts.", skills: ["workflows", "gpt-4.1", "evaluation"], tokens: 5000 },
  { email: "dev@studio.dev", displayName: "Dev Patel", handle: "devpatel", bio: "Founder building a privacy-first research tool.", skills: ["research", "copy"], tokens: 12000 },
  { email: "sasha@studio.dev", displayName: "Sasha Ivanov", handle: "sashaivanov", bio: "Data lead. Schemas, annotation guides and quality checks.", skills: ["annotation", "datasets", "qa"], tokens: 2500 },
];

async function ensureUser(spec: SeedUser): Promise<User> {
  const existing = await findUserByEmail(spec.email);
  if (existing) return existing;
  const user = await registerUser({ email: spec.email, password: PASSWORD, displayName: spec.displayName, handle: spec.handle });
  const db = await getDb();
  await db.query(`update users set bio = $1, skills = $2, role = $3 where id = $4`, [spec.bio, spec.skills, spec.role ?? "member", user.id]);
  await db.tx(async (q) => {
    await grantTokens(q, user.id, spec.tokens, "admin_grant", "Demo seed balance", "user", user.id);
  });
  return (await findUserByEmail(spec.email))!;
}

async function addConnection(user: User, provider: string, label: string, models: string[]) {
  const db = await getDb();
  const existing = await db.query(`select id from ai_connections where user_id = $1 and label = $2`, [user.id, label]);
  if (existing.length) return;
  const sealed = await sealSecret(`sk-demo-${provider}-${newId().replace(/-/g, "")}`);
  await db.query(
    `insert into ai_connections (id, user_id, provider, label, base_url, key_ciphertext, key_iv, key_tag, key_last4, key_fingerprint, models, status, verified_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'verified',now())`,
    [newId(), user.id, provider, label, "", sealed.ciphertext, sealed.iv, sealed.tag, sealed.last4, sealed.fingerprint, models],
  );
}

const DELIVERY_TEXT = `# Prompt pack: noir product teaser

## Shot 1 - wide establishing
\`\`\`
Slow 24fps dolly-in across a rain-slicked desk at 2am, single practical lamp as key,
35mm anamorphic, T2.8, deep teal shadows with a magenta rim, volumetric haze,
subtle sensor grain, 6s, seamless loop point on the lamp flicker.
\`\`\`

## Shot 2 - medium hero
\`\`\`
Locked-off medium on the matte black lamp, 50mm, shallow depth of field,
soft top light with a hard Fresnel edge, dust motes drifting, 4s,
grade: crushed blacks, cyan highlights, no color cast on the product body.
\`\`\`

## Shot 3 - macro detail
\`\`\`
Probe lens macro travel along the lamp seam, 100mm macro, focus rack from
texture to switch, specular highlight rolling across the anodised edge, 3s.
\`\`\`

## Negative prompt
warped geometry, flickering exposure, text gibberish, extra fingers, plastic sheen,
inconsistent palette, motion blur on the product logo, watermark.

## Edit order
1. Wide 6s (hook) 2. Macro 3s (texture) 3. Medium 4s (hero) 4. Wide 2s reprise (logo).

## Settings notes
Seed 44121 for all shots, CFG 6.5, motion strength 0.42, aspect 2.39:1.
Re-roll only the macro shot if the focus rack lands late.`;

async function main() {
  const db = await getDb();
  const existingTasks = await db.query<{ count: string }>(`select count(*) as count from tasks`);
  const users = new Map<string, User>();
  for (const spec of USERS) {
    users.set(spec.handle, await ensureUser(spec));
  }
  console.log(`Users ready: ${users.size}`);

  await addConnection(users.get("lyrachen")!, "anthropic", "Claude Opus (studio)", ["claude-opus-4-1", "claude-sonnet-4-5"]);
  await addConnection(users.get("orionblake")!, "openai", "GPT-4o (render farm)", ["gpt-4o", "gpt-4o-mini"]);
  await addConnection(users.get("mirasolis")!, "openrouter", "OpenRouter (mixed)", ["anthropic/claude-sonnet-4-5", "openai/gpt-4.1"]);
  await addConnection(users.get("sashaivanov")!, "google", "Gemini Pro (datasets)", ["gemini-2.5-pro"]);

  if (Number(existingTasks[0].count) > 0) {
    console.log("Tasks already exist, skipping task seed.");
    console.log(`Demo login: any seeded email with password "${PASSWORD}" (admin: admin@tokenforge.dev)`);
    return;
  }

  const nova = users.get("novareyes")!;
  const kai = users.get("kaimoreno")!;
  const dev = users.get("devpatel")!;
  const lyra = users.get("lyrachen")!;
  const orion = users.get("orionblake")!;
  const mira = users.get("mirasolis")!;
  const sasha = users.get("sashaivanov")!;

  const t1 = await createTask(nova, {
    title: "Prompt pack for a 15 second noir product teaser",
    category: "video-prompts",
    brief:
      "I need a text-to-video prompt pack for a 15 second teaser of a matte black desk lamp. Audience: design-led founders. Mood: calm, premium, nocturnal. Include camera moves, lens, lighting, grade and motion timing so the clips cut together cleanly. Must work in Runway and Veo.",
    deliverables: "1) Three shot prompts (wide, medium, macro). 2) Negative prompt list. 3) Seed and settings notes. 4) A 15 second edit order with durations.",
    tags: ["noir", "product", "runway", "15s"],
    referenceUrls: ["https://vimeo.com/channels/bestoftheyear"],
    budgetTokens: 800,
    computeMode: "byok",
    modelPref: "claude-opus-4-1",
    deadlineHours: 72,
    maxRevisions: 2,
  });
  await placeBid(lyra, t1.id, { amountTokens: 700, pitch: "I will draft the shot logic in Claude Opus, then validate each prompt against Runway Gen-4 and Veo. You get three shots, negatives, seeds and an edit order with timings.", etaHours: 24 });
  await placeBid(orion, t1.id, { amountTokens: 780, pitch: "Scene-first approach: I build the lighting bible, then derive prompts so the grade stays consistent across all three shots.", etaHours: 48 });

  const t2 = await createTask(nova, {
    title: "Flooded subway greenhouse scene system for a short film",
    category: "scene-creation",
    brief:
      "Build a coherent scene system for a 3 minute animated short set in a flooded subway station turned greenhouse. I need environment description, lighting logic, palette, props and three storyboard beats that a generative video model can render consistently across shots.",
    deliverables: "1) World bible (600 words max). 2) Palette with hex values. 3) Three beat prompts. 4) Continuity rules for recurring props.",
    tags: ["scene", "animation", "worldbuilding"],
    referenceUrls: [],
    budgetTokens: 2500,
    computeMode: "platform",
    modelPref: "gemini-2.5-pro",
    deadlineHours: 168,
    maxRevisions: 3,
  });
  await placeBid(orion, t2.id, { amountTokens: 2200, pitch: "I will build the world bible first, lock the palette, then derive three beats with continuity rules so every render matches.", etaHours: 96 });

  const t3 = await createTask(kai, {
    title: "Reference-to-prompt system for a ceramic product line",
    category: "image-prompts",
    brief:
      "Convert the look of our ceramic product line into a reusable prompt system for stills: material, glaze, studio lighting, backdrop, lens and composition rules. Output must work across at least two image models and keep the glaze colour accurate.",
    deliverables: "1) Master prompt with slot variables. 2) Five filled variations. 3) Model-specific notes. 4) Negative prompts.",
    tags: ["product", "stills", "ceramics"],
    referenceUrls: ["https://www.behance.net/gallery/ceramics"],
    budgetTokens: 1200,
    computeMode: "byok",
    modelPref: "gpt-4o",
    deadlineHours: 48,
    maxRevisions: 2,
  });
  const bid3 = await placeBid(lyra, t3.id, { amountTokens: 1000, pitch: "I will extract a material and lighting grammar from your references, then produce a slot-based master prompt with five variations.", etaHours: 24 });
  await acceptBid(kai, t3.id, bid3.id);

  const t4 = await createTask(kai, {
    title: "Agent workflow: raw product feed to published landing copy",
    category: "product-workflows",
    brief:
      "Design an agent workflow that turns a raw product feed into published landing copy. Steps: ingest, classify, draft, critique, finalize. Specify the prompt for each step, the model tier to use, guardrails and the JSON contract between steps. We run about 4000 items a month.",
    deliverables: "1) Workflow diagram in text. 2) Prompt per step. 3) JSON schemas. 4) Failure and retry policy. 5) Cost estimate per 1000 items.",
    tags: ["agents", "automation", "copy"],
    referenceUrls: [],
    budgetTokens: 3000,
    computeMode: "platform",
    modelPref: "gpt-4.1",
    deadlineHours: 96,
    maxRevisions: 2,
  });
  const bid4 = await placeBid(mira, t4.id, { amountTokens: 2600, pitch: "Five-step chain with strict JSON contracts, a critique gate and a retry policy. I will include a per-1000-item cost model using GPT-4.1 and a mini fallback.", etaHours: 48 });
  await acceptBid(kai, t4.id, bid4.id);
  await submitDelivery(mira, t4.id, {
    summary: "Five-step chain with JSON contracts, critique gate, retry policy and a cost model.",
    content: DELIVERY_TEXT.replace("Prompt pack: noir product teaser", "Product feed to landing copy workflow"),
    artifactUrls: ["https://gist.github.com/example/workflow-schema"],
  });

  const t5 = await createTask(dev, {
    title: "20 campaign angles for a privacy-first notes app",
    category: "creative-ideas",
    brief:
      "Generate 20 campaign angles for a privacy-first note taking app aimed at researchers. Each angle needs a hook, a one line promise and a visual concept. Avoid generic productivity tropes and anything that implies surveillance.",
    deliverables: "1) 20 angles in a table. 2) Top three expanded into a 30 second script. 3) Naming suggestions for the campaign.",
    tags: ["campaign", "privacy", "naming"],
    referenceUrls: [],
    budgetTokens: 600,
    computeMode: "byok",
    modelPref: "claude-sonnet-4-5",
    deadlineHours: 48,
    maxRevisions: 1,
  });
  const bid5 = await placeBid(lyra, t5.id, { amountTokens: 550, pitch: "Twenty distinct angles grounded in researcher workflows, then three scripts and a naming set.", etaHours: 24 });
  await acceptBid(dev, t5.id, bid5.id);
  await submitDelivery(lyra, t5.id, { summary: "20 angles, three scripts and a naming set.", content: DELIVERY_TEXT, artifactUrls: [] });
  await approveDelivery(dev, t5.id, { stars: 5, comment: "Sharp angles, no filler. The scripts were usable on the first pass." });

  const t6 = await createTask(kai, {
    title: "Labeling schema and annotation guide for 500 support transcripts",
    category: "data-annotation",
    brief:
      "Define a labeling schema for 500 messy support transcripts, write the annotation prompt, and produce 10 worked examples with edge cases so a human or model can label consistently. We care about intent, resolution status and sentiment drift.",
    deliverables: "1) Schema with definitions. 2) Annotation prompt. 3) Ten labeled examples. 4) Quality checklist and inter-rater rules.",
    tags: ["annotation", "schema", "qa"],
    referenceUrls: [],
    budgetTokens: 1500,
    computeMode: "byok",
    modelPref: "gemini-2.5-pro",
    deadlineHours: 72,
    maxRevisions: 2,
  });
  const bid6 = await placeBid(sasha, t6.id, { amountTokens: 1300, pitch: "Schema first, then a calibration set of ten examples with edge cases and an inter-rater checklist.", etaHours: 48 });
  await acceptBid(kai, t6.id, bid6.id);
  await submitDelivery(sasha, t6.id, { summary: "Schema, annotation prompt, ten examples and a QA checklist.", content: DELIVERY_TEXT, artifactUrls: [] });
  await approveDelivery(kai, t6.id, { stars: 4, comment: "Solid schema. Needed one nudge on the sentiment drift definition." });

  await createTask(dev, {
    title: "90 second launch script plus three social cutdowns",
    category: "copywriting",
    brief:
      "Write a 90 second launch video script for a hardware product aimed at field researchers, plus 30s, 15s and 6s cutdowns. Tone: direct, warm, zero hype. Include timecodes and on-screen text suggestions.",
    deliverables: "1) 90 second script with timecodes. 2) Three cutdowns. 3) On-screen text suggestions.",
    tags: ["script", "launch", "hardware"],
    referenceUrls: [],
    budgetTokens: 450,
    computeMode: "byok",
    modelPref: "",
    deadlineHours: 36,
    maxRevisions: 1,
  });

  const t8 = await createTask(nova, {
    title: "Compare text-to-video models for architectural visualization",
    category: "research",
    brief:
      "Compare the current text-to-video models for architectural visualization. I need strengths, weaknesses, cost per second and a recommendation for a two person studio, plus a test plan we can run in a day.",
    deliverables: "1) Comparison table. 2) Recommendation with reasoning. 3) One day test plan.",
    tags: ["research", "video", "architecture"],
    referenceUrls: [],
    budgetTokens: 900,
    computeMode: "platform",
    modelPref: "claude-sonnet-4-5",
    deadlineHours: 48,
    maxRevisions: 2,
  });
  const bid8 = await placeBid(mira, t8.id, { amountTokens: 850, pitch: "I will benchmark four models on the same three camera moves and give you a cost per second table.", etaHours: 24 });
  await acceptBid(nova, t8.id, bid8.id);
  await submitDelivery(mira, t8.id, { summary: "Comparison table and recommendation, test plan pending.", content: DELIVERY_TEXT, artifactUrls: [] });
  await requestChanges(nova, t8.id, "The comparison is useful but the one day test plan is missing. Please add it with exact prompts and settings.");

  const t9 = await createTask(dev, {
    title: "Sound direction and lyric sheet for a coastal restoration film",
    category: "audio-music",
    brief:
      "Create sound direction and a lyric sheet for a 60 second brand film about coastal restoration. Need mood, instrumentation, tempo and a vocal approach, plus generation prompts for a music model.",
    deliverables: "1) Sound brief. 2) Lyric sheet. 3) Two alternate instrumentations. 4) Music model prompts.",
    tags: ["audio", "lyrics", "brand"],
    referenceUrls: [],
    budgetTokens: 700,
    computeMode: "byok",
    modelPref: "",
    deadlineHours: 72,
    maxRevisions: 1,
  });
  const bid9 = await placeBid(orion, t9.id, { amountTokens: 650, pitch: "Sound brief with two instrumentation options and a lyric sheet written to the 60 second structure.", etaHours: 48 });
  await acceptBid(dev, t9.id, bid9.id);
  await submitDelivery(orion, t9.id, { summary: "Sound brief and lyric sheet.", content: DELIVERY_TEXT, artifactUrls: [] });
  await openDispute(dev, t9.id, "The lyric sheet does not fit the 60 second structure and the music model prompts are missing.");

  await createTask(nova, {
    title: "Naming and identity angles for a token wallet product",
    category: "creative-ideas",
    brief:
      "We need 30 name candidates for a token wallet aimed at creative studios, with rationale, domain availability notes and three identity directions (typography, palette, motion). Avoid crypto clichés.",
    deliverables: "1) 30 names with rationale. 2) Shortlist of five. 3) Three identity directions.",
    tags: ["naming", "identity", "brand"],
    referenceUrls: [],
    budgetTokens: 350,
    computeMode: "byok",
    modelPref: "",
    deadlineHours: 24,
    maxRevisions: 1,
  });

  const admin = users.get("support")!;
  await notify(db, admin.id, "dispute_admin", "Dispute needs resolution", t9.title, "/admin");

  const counts = await db.query<{ tasks: string; bids: string; deliveries: string; ratings: string }>(
    `select (select count(*) from tasks) as tasks, (select count(*) from bids) as bids,
            (select count(*) from deliveries) as deliveries, (select count(*) from ratings) as ratings`,
  );
  console.log("Seed complete:", counts[0]);
  console.log(`Demo password for every account: ${PASSWORD}`);
  console.log("Admin: admin@tokenforge.dev | Requester: nova@studio.dev | Provider: lyra@studio.dev");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });