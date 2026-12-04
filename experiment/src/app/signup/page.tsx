"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Sparkles, UserPlus } from "lucide-react";
import { Alert, Button, Card, Field, Input } from "@/components/ui";
import { api, errorMessage, fieldErrors } from "@/lib/client";
import { useSession } from "@/components/session";

export default function SignupPage() {
  const router = useRouter();
  const { refresh } = useSession();
  const [form, setForm] = useState({ displayName: "", email: "", password: "", handle: "" });
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setFields({});
    try {
      await api("/api/auth/signup", {
        method: "POST",
        body: { displayName: form.displayName, email: form.email, password: form.password, handle: form.handle || undefined },
      });
      await refresh();
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
      setFields(fieldErrors(err));
    } finally {
      setBusy(false);
    }
  };

  const strength = Math.min(4, Math.floor(form.password.length / 4));

  return (
    <div className="mx-auto max-w-md py-10">
      <div className="mb-8 text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-600">
          <Sparkles className="h-6 w-6 text-white" />
        </span>
        <h1 className="mt-5 text-2xl font-bold text-white">Create your account</h1>
        <p className="mt-2 text-sm text-zinc-500">250 welcome tokens land in your wallet instantly.</p>
      </div>

      <Card className="p-6">
        <form onSubmit={submit} className="space-y-4">
          {error ? <Alert>{error}</Alert> : null}
          <Field label="Display name" error={fields.displayName} required>
            <Input value={form.displayName} onChange={set("displayName")} placeholder="Nova Reyes" autoComplete="name" required />
          </Field>
          <Field label="Handle" hint="Your public profile URL. Letters, numbers and underscores." error={fields.handle}>
            <Input value={form.handle} onChange={set("handle")} placeholder="novareyes" />
          </Field>
          <Field label="Email" error={fields.email} required>
            <Input type="email" value={form.email} onChange={set("email")} placeholder="you@studio.com" autoComplete="email" required />
          </Field>
          <Field label="Password" hint="At least 10 characters." error={fields.password} required>
            <Input type="password" value={form.password} onChange={set("password")} placeholder="Choose a strong password" autoComplete="new-password" required />
          </Field>
          {form.password ? (
            <div className="flex gap-1.5">
              {[0, 1, 2, 3].map((index) => (
                <span
                  key={index}
                  className={`h-1 flex-1 rounded-full ${index < strength ? "bg-mint-glow" : "bg-white/10"}`}
                />
              ))}
            </div>
          ) : null}
          <Button type="submit" className="w-full" loading={busy}>
            <UserPlus className="h-4 w-4" /> Create account
          </Button>
        </form>
        <div className="tf-divider my-5" />
        <p className="text-center text-sm text-zinc-500">
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-brand-300 hover:underline">
            Sign in
          </Link>
        </p>
      </Card>

      <p className="mt-6 text-center text-xs leading-relaxed text-zinc-600">
        By creating an account you agree to deliver work you have the rights to share, and to keep your API keys private.
        TokenForge escrows payments and never stores keys in plain text.
      </p>
    </div>
  );
}