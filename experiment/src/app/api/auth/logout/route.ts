import { apiRoute, clearSessionCookies, ok } from "@/lib/http";
import { destroySession } from "@/lib/auth";

export const POST = apiRoute(async (req) => {
  await destroySession(req);
  return clearSessionCookies(ok({ ok: true }));
});