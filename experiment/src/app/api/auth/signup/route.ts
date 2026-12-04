import { apiRoute, ok, readJson, setSessionCookies } from "@/lib/http";
import { createSession, registerUser } from "@/lib/auth";
import { signupSchema } from "@/lib/validation";
import { walletSummary } from "@/lib/ledger";
import { getDb } from "@/lib/db";
import { audit } from "@/lib/notify";

export const POST = apiRoute(
  async (req, ctx) => {
    const input = await readJson(req, signupSchema);
    const user = await registerUser(input);
    const session = await createSession(user.id, ctx.ip, req.headers.get("user-agent") ?? "");
    const db = await getDb();
    await audit(db, { userId: user.id, action: "auth.signup", entity: "user", entityId: user.id, ip: ctx.ip });
    const wallet = await walletSummary(user.id);
    return setSessionCookies(ok({ user, wallet }, 201), session.token, session.csrf, session.expires);
  },
  { rate: { limit: 30, windowSec: 3600 } },
);