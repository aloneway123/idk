"use client";

import { useEffect } from "react";
import { Home, RefreshCw, Store, TriangleAlert } from "lucide-react";
import { Button, Card } from "@/components/ui";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-2 py-16 text-center">
      <span className="grid h-16 w-16 place-items-center rounded-2xl border border-rose-glow/30 bg-rose-glow/12">
        <TriangleAlert className="h-8 w-8 text-rose-glow" aria-hidden />
      </span>
      <h1 className="mt-6 text-2xl font-bold tracking-tight text-white sm:text-3xl">Something broke on our side.</h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-zinc-400">
        The page hit an unexpected error while rendering. Your wallet, escrow and sessions are untouched: the ledger
        only commits balanced transactions, so a failed render never moves tokens.
      </p>
      {error.digest ? (
        <p className="mt-3 font-mono text-xs text-zinc-600">Error reference: {error.digest}</p>
      ) : null}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        <Button onClick={() => reset()}>
          <RefreshCw className="h-4 w-4" />
          Try again
        </Button>
        <Button variant="ghost" href="/marketplace">
          <Store className="h-4 w-4" />
          Marketplace
        </Button>
        <Button variant="outline" href="/">
          <Home className="h-4 w-4" />
          Home
        </Button>
      </div>
      <Card className="mt-8 max-w-md px-5 py-3.5">
        <p className="text-xs leading-relaxed text-zinc-500">
          If this keeps happening, retry in a moment or sign out and back in to refresh your session. Persistent
          errors can be reported to security@tokenforge.example with the reference above.
        </p>
      </Card>
    </div>
  );
}