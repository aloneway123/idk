import { apiRoute, ok, readJson } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { listConnections } from "@/lib/ai";
import { connectionSchema } from "@/lib/validation";
import { getDb } from "@/lib/db";
import { newId, sealSecret } from "@/lib/crypto";
import { audit } from "@/lib/notify";
import { PROVIDERS } from "@/lib/config";

export const GET = apiRoute(async (_req, ctx) => {
  const user = requireUser(ctx.user);
  const connections = await listConnections(user.id);
  return ok({ connections, providers: PROVIDERS });
}, { auth: true });

export const POST = apiRoute(
  async (req, ctx) => {
    const user = requireUser(ctx.user);
    const input = await readJson(req, connectionSchema);
    const sealed = await sealSecret(input.apiKey.trim());
    const db = await getDb();
    const id = newId();
    const provider = PROVIDERS.find((p) => p.id === input.provider);
    const baseUrl = input.baseUrl || provider?.baseUrl || "";
    if (input.provider === "custom" && !baseUrl) {
      return Response.json({ error: "Custom providers need a base URL", code: "missing_base_url" }, { status: 422 });
    }
    await db.query(
      `insert into ai_connections (id, user_id, provider, label, base_url, key_ciphertext, key_iv, key_tag, key_last4, key_fingerprint, models)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [id, user.id, input.provider, input.label.trim(), baseUrl, sealed.ciphertext, sealed.iv, sealed.tag, sealed.last4, sealed.fingerprint, input.models],
    );
    await audit(db, { userId: user.id, action: "connection.create", entity: "ai_connection", entityId: id, ip: ctx.ip, meta: { provider: input.provider } });
    const connections = await listConnections(user.id);
    return ok({ connections }, 201);
  },
  { auth: true, rate: { limit: 20, windowSec: 3600 } },
);