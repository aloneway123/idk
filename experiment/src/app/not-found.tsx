import Link from "next/link";
import { Compass, Home, Store } from "lucide-react";
import { Button, Card } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="tf-grid-bg relative flex min-h-[60vh] flex-col items-center justify-center px-2 py-16 text-center">
      <span className="tf-float grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 shadow-[0_18px_50px_-20px_rgba(109,92,255,0.9)]">
        <Compass className="h-8 w-8 text-white" aria-hidden />
      </span>
      <p className="tf-gradient-text mt-6 text-6xl font-bold tracking-tight sm:text-7xl">404</p>
      <h1 className="mt-3 text-xl font-bold text-white sm:text-2xl">This page never made it out of escrow.</h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-zinc-400">
        The link may be old, the task may have been cancelled, or the profile handle may not exist. Nothing was
        charged, and your tokens are exactly where you left them.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        <Button href="/marketplace">
          <Store className="h-4 w-4" />
          Browse the marketplace
        </Button>
        <Button variant="ghost" href="/">
          <Home className="h-4 w-4" />
          Back home
        </Button>
      </div>
      <Card className="mt-8 px-5 py-3.5">
        <p className="text-xs text-zinc-500">
          Looking for something specific? Try{" "}
          <Link href="/how-it-works" className="font-semibold text-brand-300 hover:underline">
            how it works
          </Link>
          ,{" "}
          <Link href="/pricing" className="font-semibold text-brand-300 hover:underline">
            pricing
          </Link>{" "}
          or the{" "}
          <Link href="/security" className="font-semibold text-brand-300 hover:underline">
            security model
          </Link>
          .
        </p>
      </Card>
    </div>
  );
}