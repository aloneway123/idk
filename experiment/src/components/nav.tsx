"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Bell, Coins, LayoutDashboard, LogOut, Menu, Plug, Plus, Settings, Shield, Store, User as UserIcon, X } from "lucide-react";
import { useSession } from "./session";
import { Avatar, Button } from "./ui";
import { api } from "@/lib/client";
import { fmtTokens, timeAgo } from "@/lib/format";
import type { Notification } from "@/types";

const LINKS = [
  { href: "/marketplace", label: "Marketplace", icon: Store },
  { href: "/tasks/new", label: "Post work", icon: Plus },
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/connections", label: "AI accounts", icon: Plug },
];

export function Nav() {
  const { user, wallet, unread, refresh, signOut } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMobileOpen(false);
    setMenuOpen(false);
    setBellOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
        setBellOpen(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const openBell = async () => {
    const next = !bellOpen;
    setBellOpen(next);
    setMenuOpen(false);
    if (next) {
      try {
        const data = await api<{ notifications: Notification[] }>("/api/notifications");
        setNotifications(data.notifications);
      } catch {
        setNotifications([]);
      }
    }
  };

  const markAllRead = async () => {
    await api("/api/notifications", { method: "POST", body: { all: true } });
    setNotifications((items) => items.map((item) => ({ ...item, readAt: new Date().toISOString() })));
    await refresh();
  };

  return (
    <header className="sticky top-0 z-40 border-b border-white/8 bg-ink-950/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 font-bold tracking-tight text-white">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-600 shadow-[0_8px_24px_-10px_rgba(109,92,255,1)]">
            <Coins className="h-5 w-5 text-white" />
          </span>
          <span className="text-[1.05rem]">
            Token<span className="tf-gradient-text">Forge</span>
          </span>
        </Link>

        <nav className="ml-6 hidden items-center gap-1 lg:flex">
          {LINKS.map((link) => {
            const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active ? "bg-white/8 text-white" : "text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2" ref={menuRef}>
          {user ? (
            <>
              <Link
                href="/wallet"
                className="hidden items-center gap-1.5 rounded-xl border border-gold-glow/25 bg-gold-glow/10 px-3 py-1.5 text-sm font-bold text-gold-glow transition hover:bg-gold-glow/18 sm:flex"
                title="Token balance"
              >
                <Coins className="h-4 w-4" />
                <span className="tabular-nums">{fmtTokens(wallet?.available ?? 0)}</span>
              </Link>

              <div className="relative">
                <button
                  onClick={openBell}
                  className="relative rounded-xl border border-white/10 bg-white/5 p-2 text-zinc-300 transition hover:bg-white/10"
                  aria-label="Notifications"
                >
                  <Bell className="h-4 w-4" />
                  {unread > 0 ? (
                    <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-rose-glow px-1 text-[0.6rem] font-bold text-white">
                      {unread > 9 ? "9+" : unread}
                    </span>
                  ) : null}
                </button>
                {bellOpen ? (
                  <div className="tf-card absolute right-0 top-12 z-50 max-h-96 w-80 overflow-y-auto p-2">
                    <div className="flex items-center justify-between px-2 py-1.5">
                      <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">Notifications</span>
                      {unread > 0 ? (
                        <button onClick={markAllRead} className="text-xs font-semibold text-brand-300 hover:underline">
                          Mark all read
                        </button>
                      ) : null}
                    </div>
                    {notifications.length === 0 ? (
                      <p className="px-2 py-6 text-center text-sm text-zinc-500">Nothing yet.</p>
                    ) : (
                      notifications.map((item) => (
                        <Link
                          key={item.id}
                          href={item.link || "/dashboard"}
                          className={`block rounded-lg px-2.5 py-2 transition hover:bg-white/6 ${item.readAt ? "opacity-60" : ""}`}
                        >
                          <p className="text-sm font-semibold text-zinc-100">{item.title}</p>
                          {item.body ? <p className="mt-0.5 line-clamp-2 text-xs text-zinc-400">{item.body}</p> : null}
                          <p className="mt-1 text-[0.65rem] uppercase tracking-wide text-zinc-600">{timeAgo(item.createdAt)}</p>
                        </Link>
                      ))
                    )}
                  </div>
                ) : null}
              </div>

              <div className="relative">
                <button
                  onClick={() => {
                    setMenuOpen(!menuOpen);
                    setBellOpen(false);
                  }}
                  className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 py-1 pl-1 pr-2.5 transition hover:bg-white/10"
                  aria-label="Account menu"
                >
                  <Avatar name={user.displayName} hue={user.avatarHue} size={28} />
                  <span className="hidden text-sm font-semibold text-zinc-200 sm:block">{user.displayName.split(" ")[0]}</span>
                </button>
                {menuOpen ? (
                  <div className="tf-card absolute right-0 top-12 z-50 w-56 p-1.5">
                    <div className="px-2.5 py-2">
                      <p className="truncate text-sm font-semibold text-white">{user.displayName}</p>
                      <p className="truncate text-xs text-zinc-500">@{user.handle}</p>
                    </div>
                    <div className="tf-divider my-1" />
                    <MenuLink href={`/u/${user.handle}`} icon={UserIcon} label="Public profile" />
                    <MenuLink href="/wallet" icon={Coins} label="Wallet & payouts" />
                    <MenuLink href="/settings" icon={Settings} label="Settings" />
                    {user.role === "admin" ? <MenuLink href="/admin" icon={Shield} label="Admin console" /> : null}
                    <div className="tf-divider my-1" />
                    <button
                      onClick={() => void signOut()}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-zinc-300 transition hover:bg-white/6 hover:text-white"
                    >
                      <LogOut className="h-4 w-4" /> Sign out
                    </button>
                  </div>
                ) : null}
              </div>
            </>
          ) : (
            <>
              <Button variant="ghost" size="sm" href="/login" className="hidden sm:inline-flex">
                Sign in
              </Button>
              <Button size="sm" href="/signup">
                Get started
              </Button>
            </>
          )}

          <button
            onClick={() => setMobileOpen(!mobileOpen)}
            className="rounded-xl border border-white/10 bg-white/5 p-2 text-zinc-300 lg:hidden"
            aria-label="Menu"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {mobileOpen ? (
        <div className="border-t border-white/8 bg-ink-900/95 px-4 py-3 lg:hidden">
          <div className="grid gap-1">
            {LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-zinc-300 hover:bg-white/6"
              >
                <link.icon className="h-4 w-4 text-brand-300" />
                {link.label}
              </Link>
            ))}
            {!user ? (
              <Link href="/login" className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-zinc-300 hover:bg-white/6">
                <UserIcon className="h-4 w-4 text-brand-300" /> Sign in
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}
    </header>
  );
}

function MenuLink({ href, icon: Icon, label }: { href: string; icon: typeof Coins; label: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-zinc-300 transition hover:bg-white/6 hover:text-white">
      <Icon className="h-4 w-4" /> {label}
    </Link>
  );
}