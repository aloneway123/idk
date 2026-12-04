import Link from "next/link";
import { ArrowUpRight, Clock, Cpu, MessagesSquare, Paperclip, Users } from "lucide-react";
import { Avatar, Badge, StatusBadge, TokenAmount } from "./ui";
import { categoryName } from "@/lib/config";
import { fmtTokens, timeAgo, timeUntil, truncate } from "@/lib/format";
import type { TaskWithPeople } from "@/types";

export function TaskCard({ task }: { task: TaskWithPeople }) {
  return (
    <Link href={`/tasks/${task.id}`} className="group block">
      <article className="tf-card tf-card-hover flex h-full flex-col p-5">
        <div className="flex items-start justify-between gap-3">
          <Badge className="border-brand-400/25 bg-brand-500/10 text-brand-300">{categoryName(task.category)}</Badge>
          <StatusBadge status={task.status} />
        </div>

        <h3 className="mt-3 text-[1.05rem] font-bold leading-snug text-white transition group-hover:text-brand-300">
          {task.title}
        </h3>
        <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-zinc-400">{truncate(task.brief, 190)}</p>

        {task.tags.length ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {task.tags.slice(0, 4).map((tag) => (
              <span key={tag} className="rounded-md bg-white/5 px-2 py-0.5 text-[0.68rem] font-medium text-zinc-400">
                #{tag}
              </span>
            ))}
          </div>
        ) : null}

        <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/6 pt-4">
          <div>
            <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-zinc-500">Budget</p>
            <TokenAmount tokens={task.budgetTokens} />
          </div>
          <div className="text-right">
            <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-zinc-500">
              {task.computeMode === "platform" ? "Platform compute" : "Provider AI key"}
            </p>
            <p className="mt-0.5 flex items-center justify-end gap-1 text-xs text-zinc-400">
              <Cpu className="h-3.5 w-3.5" />
              {task.modelPref || (task.computeMode === "platform" ? "metered" : "BYOK")}
            </p>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <Avatar name={task.requester.displayName} hue={task.requester.avatarHue} size={26} />
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-zinc-300">{task.requester.displayName}</p>
              <p className="text-[0.65rem] text-zinc-600">{timeAgo(task.createdAt)}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-3 text-[0.7rem] text-zinc-500">
            <span className="flex items-center gap-1" title="Bids">
              <Users className="h-3.5 w-3.5" /> {task.bidCount}
            </span>
            {task.fileCount ? (
              <span className="flex items-center gap-1" title="Attachments">
                <Paperclip className="h-3.5 w-3.5" /> {task.fileCount}
              </span>
            ) : null}
            <span className="flex items-center gap-1" title="Deadline">
              <Clock className="h-3.5 w-3.5" /> {timeUntil(task.deadlineAt)}
            </span>
          </div>
        </div>

        <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-brand-300 opacity-0 transition group-hover:opacity-100">
          Open task <ArrowUpRight className="h-3.5 w-3.5" />
        </span>
      </article>
    </Link>
  );
}

export function TaskRow({ task }: { task: TaskWithPeople }) {
  return (
    <Link
      href={`/tasks/${task.id}`}
      className="flex items-center gap-4 rounded-xl border border-white/6 bg-white/[0.02] px-4 py-3 transition hover:border-brand-400/35 hover:bg-white/[0.05]"
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-zinc-100">{task.title}</p>
        <p className="mt-0.5 flex items-center gap-2 text-[0.7rem] text-zinc-500">
          <span>{categoryName(task.category)}</span>
          <span aria-hidden>-</span>
          <span>{timeAgo(task.createdAt)}</span>
          {task.bidCount ? (
            <>
              <span aria-hidden>-</span>
              <span className="flex items-center gap-1">
                <MessagesSquare className="h-3 w-3" /> {task.bidCount} bids
              </span>
            </>
          ) : null}
        </p>
      </div>
      <StatusBadge status={task.status} />
      <span className="hidden shrink-0 text-sm font-bold tabular-nums text-gold-glow sm:block">{fmtTokens(task.budgetTokens)}</span>
    </Link>
  );
}