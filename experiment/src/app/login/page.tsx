"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Coins, LogIn } from "lucide-react";
import { Alert, Button, Card, Field, Input } from "@/components/ui";
import { api, errorMessage, fieldErrors } from "@/lib/client";
import { useSession } from "@/components/session";

export default function LoginPage() {
  const router = useRouter();
  const params = useSearchParams();
  const { refresh } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setFields({});
    try {
      await api("/api/auth/login", { method: "POST", body: { email, password } });
      await refresh();
      router.push(params.get("next") || "/dashboard");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
      setFields(fieldErrors(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-10">
      <div className="mb-8 text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-600">
          <Coins className="h-6 w-6 text-white" />
        </span>
        <h1 className="mt-5 text-2xl font-bold text-white">Welcome back</h1>
        <p className="mt-2 text-sm text-zinc-500">Sign in to your wallet, escrow and AI connections.</p>
      </div>

      <Card className="p-6">
        <form onSubmit={submit} className="space-y-4">
          {error ? <Alert>{error}</Alert> : null}
          <Field label="Email" error={fields.email} required>
            <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@studio.com" required />
          </Field>
          <Field label="Password" error={fields.password} required>
            <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" required />
          </Field>
          <Button type="submit" className="w-full" loading={busy}>
            <LogIn className="h-4 w-4" /> Sign in
          </Button>
        </form>
        <div className="tf-divider my-5" />
        <p className="text-center text-sm text-zinc-500">
          New here?{" "}
          <Link href="/signup" className="font-semibold text-brand-300 hover:underline">
            Create an account with 250 free tokens
          </Link>
        </p>
      </Card>

      <p className="mt-6 text-center text-xs text-zinc-600">
        Sessions use HttpOnly cookies. Passwords are hashed with scrypt and never stored in plain text.
      </p>
    </div>
  );
}