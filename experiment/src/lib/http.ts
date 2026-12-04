import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb, num } from "./db";
import type { User } from "@/types";

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, message: string, code = "error", details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const SESSION_COOKIE = "tf_session";
export const CSRF_COOKIE = "tf_csrf";

export interface Ctx {
  params: Record<string, string>;
  user: User | null;
  ip: string;
}

export interface RouteOptions {
  auth?: boolean;
  admin?: boolean;
  rate?: { limit: number; windowSec: number };
}

export function clientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "local";
}

export function ok(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data as object, { status });
}

export async function readJson<S extends z.ZodTypeAny>(req: NextRequest, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ApiError(400, "Request body must be valid JSON", "bad_json");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ApiError(422, "Some fields need attention", "validation", parsed.error.flatten());
  }
  return parsed.data;
}

export async function rateLimit(key: string, limit: number, windowSec: number): Promise<void> {
  const db = await getDb();
  const bucket = Math.floor(Date.now() / (windowSec * 1000)) * windowSec * 1000;
  const rows = await db.query<{ hits: unknown }>(
    `insert into rate_limits (key, window_start, hits) values ($1, $2, 1)
     on conflict (key, window_start) do update set hits = rate_limits.hits + 1
     returning hits`,
    [key, new Date(bucket).toISOString()],
  );
  if (Math.random() < 0.02) {
    await db.query(`delete from rate_limits where window_start < now() - interval '2 days'`);
  }
  if (num(rows[0]?.hits) > limit) {
    throw new ApiError(429, "Too many requests. Slow down and try again shortly.", "rate_limited");
  }
}

type Handler = (req: NextRequest, ctx: Ctx) => Promise<Response>;

interface RouteContext {
  params: Promise<Record<string, string | string[] | undefined>>;
}

export function apiRoute(handler: Handler, options: RouteOptions = {}) {
  return async (req: NextRequest, raw: RouteContext): Promise<Response> => {
    try {
      const ip = clientIp(req);
      const resolved = raw?.params ? await raw.params : {};
      const params: Record<string, string> = {};
      for (const [key, value] of Object.entries(resolved)) {
        params[key] = Array.isArray(value) ? value.join("/") : value ?? "";
      }
      if (options.rate) {
        await rateLimit(`${ip}:${req.nextUrl.pathname}`, options.rate.limit, options.rate.windowSec);
      }

      const { sessionUser, verifyCsrf } = await import("./auth");
      const user = await sessionUser(req);

      const mutating = !["GET", "HEAD", "OPTIONS"].includes(req.method);
      if (mutating && user) {
        const header = req.headers.get("x-csrf-token") ?? "";
        if (!(await verifyCsrf(req, header))) {
          throw new ApiError(403, "Security token mismatch. Refresh the page and retry.", "csrf");
        }
      }

      if (options.auth && !user) {
        throw new ApiError(401, "Sign in to continue", "unauthenticated");
      }
      if (user && user.status === "suspended") {
        throw new ApiError(403, "This account is suspended", "suspended");
      }
      if (options.admin && user?.role !== "admin") {
        throw new ApiError(403, "Admin access required", "forbidden");
      }

      return await handler(req, { params, user, ip });
    } catch (error) {
      if (error instanceof ApiError) {
        return NextResponse.json(
          { error: error.message, code: error.code, details: error.details ?? null },
          { status: error.status },
        );
      }
      const message = error instanceof Error ? error.message : "Unexpected error";
      console.error("[api]", req.method, req.nextUrl.pathname, message);
      return NextResponse.json(
        { error: "Something went wrong on our side. Please retry.", code: "internal" },
        { status: 500 },
      );
    }
  };
}

export function setSessionCookies(res: NextResponse, token: string, csrf: string, expires: Date): NextResponse {
  const secure = process.env.NODE_ENV === "production";
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    expires,
  });
  res.cookies.set(CSRF_COOKIE, csrf, {
    httpOnly: false,
    sameSite: "lax",
    secure,
    path: "/",
    expires,
  });
  return res;
}

export function clearSessionCookies(res: NextResponse): NextResponse {
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  res.cookies.set(CSRF_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}