import type { TaskStatus } from "@/types";
import { config } from "./config";

export function fmtTokens(value: number): string {
  return new Intl.NumberFormat("en-US").format(Math.round(value));
}

export function fmtUsd(tokens: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    (tokens * config.tokenCents) / 100,
  );
}

export function fmtUsdCents(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

export function timeAgo(iso: string | null): string {
  if (!iso) return "never";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "unknown";
  const seconds = Math.round((Date.now() - then) / 1000);
  if (seconds < 45) return "just now";
  const units: [number, string][] = [
    [60, "second"],
    [60, "minute"],
    [24, "hour"],
    [7, "day"],
    [4.345, "week"],
    [12, "month"],
    [Number.POSITIVE_INFINITY, "year"],
  ];
  let value = seconds;
  let unit = "second";
  for (const [size, name] of units) {
    unit = name;
    if (Math.abs(value) < size) break;
    value /= size;
  }
  const rounded = Math.round(value);
  return `${rounded} ${unit}${rounded === 1 ? "" : "s"} ago`;
}

export function timeUntil(iso: string | null): string {
  if (!iso) return "no deadline";
  const diff = new Date(iso).getTime() - Date.now();
  if (diff <= 0) return "overdue";
  const hours = Math.floor(diff / 3600_000);
  if (hours < 1) return `${Math.max(1, Math.floor(diff / 60_000))}m left`;
  if (hours < 48) return `${hours}h left`;
  return `${Math.floor(hours / 24)}d left`;
}

export function fmtDate(iso: string | null): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export const STATUS_META: Record<TaskStatus, { label: string; className: string }> = {
  open: { label: "Open for bids", className: "bg-mint-glow/12 text-mint-glow border-mint-glow/30" },
  assigned: { label: "In progress", className: "bg-brand-500/15 text-brand-300 border-brand-400/35" },
  delivered: { label: "Awaiting review", className: "bg-gold-glow/12 text-gold-glow border-gold-glow/30" },
  revision: { label: "Revision requested", className: "bg-gold-glow/12 text-gold-glow border-gold-glow/30" },
  completed: { label: "Completed", className: "bg-cyan-glow/12 text-cyan-glow border-cyan-glow/30" },
  disputed: { label: "In dispute", className: "bg-rose-glow/12 text-rose-glow border-rose-glow/30" },
  cancelled: { label: "Cancelled", className: "bg-white/6 text-zinc-400 border-white/12" },
  refunded: { label: "Refunded", className: "bg-white/6 text-zinc-400 border-white/12" },
};

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function ledgerLabel(kind: string): string {
  const labels: Record<string, string> = {
    welcome_grant: "Welcome credits",
    purchase: "Token purchase",
    admin_grant: "Support grant",
    escrow_hold: "Escrow funded",
    escrow_adjust: "Escrow adjusted",
    escrow_release: "Job paid out",
    escrow_refund: "Escrow refunded",
    compute_charge: "AI compute",
    payout_request: "Cash out requested",
    payout_paid: "Cash out settled",
    payout_rejected: "Cash out returned",
  };
  return labels[kind] ?? kind.replace(/_/g, " ");
}