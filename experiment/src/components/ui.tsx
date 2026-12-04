"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Loader2, X, Check, Copy } from "lucide-react";
import { STATUS_META, fmtTokens, fmtUsd, initials } from "@/lib/format";
import type { TaskStatus } from "@/types";

type ButtonVariant = "primary" | "ghost" | "outline" | "danger" | "gold";
type ButtonSize = "sm" | "md" | "lg";

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-brand-500 text-white hover:bg-brand-400 shadow-[0_10px_30px_-12px_rgba(109,92,255,0.9)] border border-brand-400/40",
  ghost: "bg-white/5 text-zinc-200 hover:bg-white/10 border border-white/10",
  outline: "bg-transparent text-zinc-200 hover:bg-white/5 border border-white/15",
  danger: "bg-rose-glow/15 text-rose-glow hover:bg-rose-glow/25 border border-rose-glow/30",
  gold: "bg-gold-glow/15 text-gold-glow hover:bg-gold-glow/25 border border-gold-glow/30",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-xs gap-1.5",
  md: "h-10 px-4 text-sm gap-2",
  lg: "h-12 px-6 text-[0.95rem] gap-2",
};

export function Button({
  children,
  variant = "primary",
  size = "md",
  loading = false,
  className = "",
  href,
  ...rest
}: {
  children: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  href?: string;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const classes = `inline-flex items-center justify-center rounded-xl font-semibold transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98] ${VARIANTS[variant]} ${SIZES[size]} ${className}`;
  if (href) {
    return (
      <Link href={href} className={classes}>
        {children}
      </Link>
    );
  }
  return (
    <button className={classes} disabled={loading || rest.disabled} {...rest}>
      {loading ? <Loader2 className="h-4 w-4 tf-spin" /> : null}
      {children}
    </button>
  );
}

export function Card({ children, className = "", hover = false }: { children: ReactNode; className?: string; hover?: boolean }) {
  return <div className={`tf-card ${hover ? "tf-card-hover" : ""} ${className}`}>{children}</div>;
}

export function Badge({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`tf-chip ${className}`}>{children}</span>;
}

export function StatusBadge({ status }: { status: TaskStatus }) {
  const meta = STATUS_META[status] ?? STATUS_META.open;
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[0.7rem] font-semibold ${meta.className}`}>
      {meta.label}
    </span>
  );
}

export function TokenAmount({
  tokens,
  size = "md",
  showUsd = true,
  className = "",
}: {
  tokens: number;
  size?: "sm" | "md" | "lg";
  showUsd?: boolean;
  className?: string;
}) {
  const sizes = { sm: "text-sm", md: "text-base", lg: "text-2xl" };
  return (
    <span className={`inline-flex items-baseline gap-1.5 ${className}`}>
      <span className={`font-bold text-gold-glow tabular-nums ${sizes[size]}`}>{fmtTokens(tokens)}</span>
      <span className="text-[0.7em] uppercase tracking-wider text-gold-glow/70">tkn</span>
      {showUsd ? <span className="text-xs text-zinc-500 tabular-nums">({fmtUsd(tokens)})</span> : null}
    </span>
  );
}

export function Avatar({ name, hue = 220, size = 36 }: { name: string; hue?: number; size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.36,
        background: `linear-gradient(135deg, hsl(${hue} 75% 55%), hsl(${(hue + 48) % 360} 75% 42%))`,
        boxShadow: `0 6px 18px -8px hsl(${hue} 80% 50% / 0.9)`,
      }}
      aria-hidden
    >
      {initials(name) || "?"}
    </span>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  required = false,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  required?: boolean;
}) {
  return (
    <label className="block">
      <span className="tf-label">
        {label}
        {required ? <span className="text-brand-300"> *</span> : null}
      </span>
      {children}
      {error ? (
        <span className="mt-1 block text-xs text-rose-glow">{error}</span>
      ) : hint ? (
        <span className="mt-1 block text-xs text-zinc-500">{hint}</span>
      ) : null}
    </label>
  );
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`tf-input ${props.className ?? ""}`} />;
}

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`tf-input resize-y leading-relaxed ${props.className ?? ""}`} />;
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} className={`tf-input appearance-none pr-8 ${props.className ?? ""}`}>
      {props.children}
    </select>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return <Loader2 className={`h-5 w-5 tf-spin text-brand-300 ${className}`} />;
}

export function Alert({ kind = "error", children }: { kind?: "error" | "success" | "info"; children: ReactNode }) {
  const styles = {
    error: "border-rose-glow/30 bg-rose-glow/10 text-rose-200",
    success: "border-mint-glow/30 bg-mint-glow/10 text-emerald-200",
    info: "border-brand-400/30 bg-brand-500/10 text-brand-200",
  };
  return <div className={`rounded-xl border px-3.5 py-2.5 text-sm ${styles[kind]}`}>{children}</div>;
}

export function Empty({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/12 bg-white/[0.02] px-6 py-12 text-center">
      <p className="text-base font-semibold text-zinc-200">{title}</p>
      {body ? <p className="max-w-md text-sm text-zinc-500">{body}</p> : null}
      {action}
    </div>
  );
}

export function Stat({ label, value, sub, accent = "brand" }: { label: string; value: ReactNode; sub?: string; accent?: "brand" | "gold" | "mint" | "cyan" }) {
  const colors = { brand: "text-brand-300", gold: "text-gold-glow", mint: "text-mint-glow", cyan: "text-cyan-glow" };
  return (
    <Card className="p-4">
      <p className="text-[0.7rem] font-semibold uppercase tracking-wider text-zinc-500">{label}</p>
      <p className={`mt-1.5 text-2xl font-bold tabular-nums ${colors[accent]}`}>{value}</p>
      {sub ? <p className="mt-0.5 text-xs text-zinc-500">{sub}</p> : null}
    </Card>
  );
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handler);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-6" onClick={onClose}>
      <div
        className="tf-card tf-rise max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-b-none p-5 sm:rounded-2xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h3 className="text-lg font-bold text-white">{title}</h3>
          <button onClick={onClose} className="rounded-lg p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Tabs({ tabs, active, onChange }: { tabs: { id: string; label: string; count?: number }[]; active: string; onChange: (id: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5 rounded-xl border border-white/8 bg-white/[0.03] p-1">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onChange(tab.id)}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            active === tab.id ? "bg-brand-500 text-white shadow-[0_6px_20px_-10px_rgba(109,92,255,1)]" : "text-zinc-400 hover:bg-white/6 hover:text-zinc-200"
          }`}
        >
          {tab.label}
          {tab.count !== undefined ? <span className="ml-1.5 opacity-70">{tab.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`tf-shimmer rounded-xl ${className}`} />;
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-mint-glow" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? "Copied" : label}
    </Button>
  );
}

export function SectionHeading({ eyebrow, title, body, center = false }: { eyebrow?: string; title: string; body?: string; center?: boolean }) {
  return (
    <div className={`max-w-2xl ${center ? "mx-auto text-center" : ""}`}>
      {eyebrow ? <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-brand-300">{eyebrow}</p> : null}
      <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">{title}</h2>
      {body ? <p className="mt-3 text-[0.95rem] leading-relaxed text-zinc-400">{body}</p> : null}
    </div>
  );
}

export function Progress({ value, max = 100 }: { value: number; max?: number }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/8">
      <div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-cyan-glow transition-all duration-500" style={{ width: `${pct}%` }} />
    </div>
  );
}