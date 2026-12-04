"use client";

export class ApiClientError extends Error {
  status: number;
  code: string;
  details: unknown;
  constructor(status: number, message: string, code: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function csrfToken(): string {
  if (typeof document === "undefined") return "";
  const match = document.cookie.match(/(?:^|;\s*)tf_csrf=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : "";
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; form?: FormData; signal?: AbortSignal } = {},
): Promise<T> {
  const headers: Record<string, string> = { "x-csrf-token": csrfToken() };
  let payload: BodyInit | undefined;
  if (options.form) {
    payload = options.form;
  } else if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(options.body);
  }
  const res = await fetch(path, {
    method: options.method ?? (payload ? "POST" : "GET"),
    headers,
    body: payload,
    credentials: "same-origin",
    signal: options.signal,
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text.slice(0, 200) };
  }
  if (!res.ok) {
    const record = (data ?? {}) as { error?: string; code?: string; details?: unknown };
    throw new ApiClientError(res.status, record.error ?? `Request failed (${res.status})`, record.code ?? "error", record.details);
  }
  return data as T;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiClientError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong";
}

export function fieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiClientError) || !error.details) return {};
  const details = error.details as { fieldErrors?: Record<string, string[]> };
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(details.fieldErrors ?? {})) {
    if (value?.length) out[key] = value[0];
  }
  return out;
}