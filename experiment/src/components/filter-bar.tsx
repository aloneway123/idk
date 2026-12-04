"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Filter, Search, X } from "lucide-react";
import { Button, Input, Select } from "./ui";
import { CATEGORIES } from "@/lib/config";

const STATUSES = [
  { id: "all", label: "Any status" },
  { id: "open", label: "Open for bids" },
  { id: "assigned", label: "In progress" },
  { id: "delivered", label: "Awaiting review" },
  { id: "completed", label: "Completed" },
];

const SORTS = [
  { id: "newest", label: "Newest first" },
  { id: "budget", label: "Highest budget" },
  { id: "ending", label: "Ending soon" },
];

export function FilterBar({ total }: { total: number }) {
  const router = useRouter();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState(params.get("q") ?? "");
  const [category, setCategory] = useState(params.get("category") ?? "all");
  const [status, setStatus] = useState(params.get("status") ?? "all");
  const [mode, setMode] = useState(params.get("mode") ?? "all");
  const [min, setMin] = useState(params.get("min") ?? "");
  const [max, setMax] = useState(params.get("max") ?? "");
  const [sort, setSort] = useState(params.get("sort") ?? "newest");

  const apply = (event?: React.FormEvent) => {
    event?.preventDefault();
    const next = new URLSearchParams();
    if (q.trim()) next.set("q", q.trim());
    if (category !== "all") next.set("category", category);
    if (status !== "all") next.set("status", status);
    if (mode !== "all") next.set("mode", mode);
    if (min) next.set("min", min);
    if (max) next.set("max", max);
    if (sort !== "newest") next.set("sort", sort);
    router.push(`/marketplace${next.toString() ? `?${next}` : ""}`);
  };

  const reset = () => {
    setQ("");
    setCategory("all");
    setStatus("all");
    setMode("all");
    setMin("");
    setMax("");
    setSort("newest");
    router.push("/marketplace");
  };

  const activeCount = [q, category !== "all" ? category : "", status !== "all" ? status : "", mode !== "all" ? mode : "", min, max].filter(Boolean).length;

  return (
    <div className="tf-card p-4">
      <form onSubmit={apply} className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <Input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search briefs, deliverables, tags" className="pl-9" />
        </div>
        <Select value={sort} onChange={(event) => setSort(event.target.value)} className="sm:w-44">
          {SORTS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </Select>
        <Button type="submit">Search</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(!open)}>
          <Filter className="h-4 w-4" />
          Filters{activeCount ? ` (${activeCount})` : ""}
        </Button>
      </form>

      {open ? (
        <div className="mt-4 grid gap-3 border-t border-white/6 pt-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="tf-label">Category</span>
            <Select value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="all">All categories</option>
              {CATEGORIES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="block">
            <span className="tf-label">Status</span>
            <Select value={status} onChange={(event) => setStatus(event.target.value)}>
              {STATUSES.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </Select>
          </label>
          <label className="block">
            <span className="tf-label">Compute</span>
            <Select value={mode} onChange={(event) => setMode(event.target.value)}>
              <option value="all">Any compute mode</option>
              <option value="byok">Provider AI key</option>
              <option value="platform">Platform compute</option>
            </Select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="tf-label">Min tokens</span>
              <Input type="number" min={0} value={min} onChange={(event) => setMin(event.target.value)} placeholder="0" />
            </label>
            <label className="block">
              <span className="tf-label">Max tokens</span>
              <Input type="number" min={0} value={max} onChange={(event) => setMax(event.target.value)} placeholder="any" />
            </label>
          </div>
          <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-4">
            <Button type="button" size="sm" onClick={() => apply()}>
              Apply filters
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={reset}>
              <X className="h-3.5 w-3.5" /> Clear
            </Button>
            <span className="ml-auto text-xs text-zinc-500">{total} matching tasks</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}