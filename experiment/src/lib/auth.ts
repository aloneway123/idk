import type { NextRequest } from "next/server";
import { getDb, iso, num, strArray, type Queryable } from "./db";
import { hashPassword, newId, randomToken, sha256, verifyPassword } from "./crypto";
import { ApiError, SESSION_COOKIE } from "./http";
import { accounts, postTx } from "./ledger";
import { config } from "./config";
import type { User } from "@/types";

export const WELCOME_TOKENS = 250;

export function rowToUser(row: Record<string, unknown>): User {
  return {
    id: String(row.id),
    email: String(row.email),
    displayName: String(row.display_name),
    handle: String(row.handle),
    bio: String(row.bio ?? ""),
    skills: strArray(row.skills),
    avatarHue: num(row.avatar_hue),
    role: row.role === "admin" ? "admin" : "member",
    status: row.status === "suspended" ? "suspended" : "active",
    stripeCustomerId: row.stripe_customer_id ? String(row.stripe_customer_id) : null,
    stripeAccountId: row.stripe_account_id ? String(row.stripe_account_id) : null,
    createdAt: iso(row.created_at),
  };
}

export async function findUserById(id: string): Promise<User | null> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(`select * from users where id = $1`, [id]);
  return rows[0] ? rowToUser(rows[0]) : null;
}

export async function findUserByEmail(email: string): Promise<User | null> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(`select * from users where lower(email) = lower($1)`, [email]);
  return rows[0] ? rowToUser(rows[0]) : null;
}

export interface SessionBundle {
  token: string;
  csrf: string;
  expires: Date;
}

export async function createSession(userId: string, ip: string, userAgent: string): Promise<SessionBundle> {
  const db = await getDb();
  const token = randomToken(32);
  const csrf = randomToken(24);
  const expires = new Date(Date.now() + config.sessionDays * 86400_000);
  await db.query(
    `insert into sessions (id, user_id, token_hash, csrf_token, ip, user_agent, expires_at)
     values ($1,$2,$3,$4,$5,$6,$7)`,
    [newId(), userId, sha256(token), csrf, ip.slice(0, 64), userAgent.slice(0, 255), expires.toISOString()],
  );
  await db.query(`delete from sessions where expires_at < now()`);
  return { token, csrf, expires };
}

export async function userFromToken(token: string | undefined): Promise<User | null> {
  if (!token) return null;
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(
    `select u.* from sessions s join users u on u.id = s.user_id
     where s.token_hash = $1 and s.expires_at > now()`,
    [sha256(token)],
  );
  if (!rows[0]) return null;
  return rowToUser(rows[0]);
}

export async function sessionUser(req: NextRequest): Promise<User | null> {
  return userFromToken(req.cookies.get(SESSION_COOKIE)?.value);
}

export async function currentUser(): Promise<User | null> {
  const { cookies } = await import("next/headers");
  const store = await cookies();
  return userFromToken(store.get(SESSION_COOKIE)?.value);
}

export async function verifyCsrf(req: NextRequest, header: string): Promise<boolean> {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token || !header) return false;
  const db = await getDb();
  const rows = await db.query<{ csrf_token: string }>(
    `select csrf_token from sessions where token_hash = $1 and expires_at > now()`,
    [sha256(token)],
  );
  const expected = rows[0]?.csrf_token;
  if (!expected || expected.length !== header.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ header.charCodeAt(i);
  return diff === 0;
}

export async function destroySession(req: NextRequest): Promise<void> {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return;
  const db = await getDb();
  await db.query(`delete from sessions where token_hash = $1`, [sha256(token)]);
}

export function normalizeHandle(input: string): string {
  return input.trim().toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24);
}

export async function registerUser(input: {
  email: string;
  password: string;
  displayName: string;
  handle?: string;
}): Promise<User> {
  const db = await getDb();
  const email = input.email.trim().toLowerCase();
  const handle = normalizeHandle(input.handle || input.displayName) || `user${Date.now().toString(36)}`;
  const existing = await db.query<{ id: string }>(
    `select id from users where lower(email) = $1 or handle = $2`,
    [email, handle],
  );
  if (existing.length) {
    throw new ApiError(409, "That email or handle is already taken", "conflict");
  }
  const id = newId();
  const hue = Math.floor(Math.random() * 360);
  await db.query(
    `insert into users (id, email, password_hash, display_name, handle, avatar_hue)
     values ($1,$2,$3,$4,$5,$6)`,
    [id, email, hashPassword(input.password), input.displayName.trim().slice(0, 60), handle, hue],
  );
  await postTx(db, {
    kind: "welcome_grant",
    refType: "user",
    refId: id,
    actorId: id,
    memo: "Welcome credits",
    postings: [
      { account: accounts.mint("welcome"), amount: -WELCOME_TOKENS },
      { account: accounts.wallet(id), amount: WELCOME_TOKENS },
    ],
  });
  const user = await findUserById(id);
  if (!user) throw new ApiError(500, "Account creation failed", "internal");
  return user;
}

export async function authenticate(email: string, password: string): Promise<User> {
  const db = await getDb();
  const rows = await db.query<Record<string, unknown>>(`select * from users where lower(email) = lower($1)`, [
    email.trim(),
  ]);
  const row = rows[0];
  const stored = row ? String(row.password_hash) : "scrypt$00$00";
  const valid = verifyPassword(password, stored);
  if (!row || !valid) {
    throw new ApiError(401, "Email or password is incorrect", "bad_credentials");
  }
  const user = rowToUser(row);
  if (user.status === "suspended") throw new ApiError(403, "This account is suspended", "suspended");
  await db.query(`update users set last_seen_at = now() where id = $1`, [user.id]);
  return user;
}

export async function changePassword(q: Queryable, userId: string, current: string, next: string): Promise<void> {
  const rows = await q.query<{ password_hash: string }>(`select password_hash from users where id = $1`, [userId]);
  if (!rows[0] || !verifyPassword(current, rows[0].password_hash)) {
    throw new ApiError(401, "Current password is incorrect", "bad_credentials");
  }
  await q.query(`update users set password_hash = $1 where id = $2`, [hashPassword(next), userId]);
  await q.query(`delete from sessions where user_id = $1`, [userId]);
}

export function requireUser(user: User | null): User {
  if (!user) throw new ApiError(401, "Sign in to continue", "unauthenticated");
  return user;
}