import { apiRoute, ok, readJson, setSessionCookies } from "@/lib/http";
import { authenticate, createSession } from "@/lib/auth";
import { loginSchema } from "@/lib/validation";
import { walletSummary } from "@/lib/ledger";
import { getDb } from "@/lib/db";
import { audit } from "@/lib/notify";

export const POST = apiRoute(
  async (req, ctx) => {
    const input = await readJson(req, loginSchema);
    const user = await authenticate(input.email, input.password);
    const session = await createSession(user.id, ctx.ip, req.headers.get("user-agent") ?? "");
    const db = await getDb();
    await audit(db, { userId: user.id, action: "auth.login", entity: "user", entityId: user.id, ip: ctx.ip });
    const wallet = await walletSummary(user.id);
    return setSessionCookies(ok({ user, wallet }), session.token, session.csrf, session.expires);
  },
  { rate: { limit: 20, windowSec: 900 } },
);