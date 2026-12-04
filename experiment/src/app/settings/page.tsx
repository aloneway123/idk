"use client";

import { useEffect, useState } from "react";
import { ExternalLink, KeyRound, LifeBuoy, ShieldAlert, UserRound } from "lucide-react";
import { Alert, Avatar, Badge, Button, Card, Empty, Field, Input, Skeleton, Textarea } from "@/components/ui";
import { useSession } from "@/components/session";
import { api, errorMessage, fieldErrors } from "@/lib/client";
import { fmtDate } from "@/lib/format";

export default function SettingsPage() {
  const { user, loading, refresh } = useSession();
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [skillsText, setSkillsText] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [profileFields, setProfileFields] = useState<Record<string, string>>({});
  const [profileSuccess, setProfileSuccess] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [passwordFields, setPasswordFields] = useState<Record<string, string>>({});
  const [passwordSuccess, setPasswordSuccess] = useState("");

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.displayName);
    setBio(user.bio);
    setSkillsText(user.skills.join(", "));
  }, [user?.id]);

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-72 w-full" />
        <Skeleton className="h-56 w-full" />
      </div>
    );
  }

  if (!user) {
    return (
      <Empty
        title="Sign in to manage your settings"
        body="Profile, password and account details live behind your TokenForge login."
        action={<Button href="/login">Sign in</Button>}
      />
    );
  }

  const skills = Array.from(
    new Set(
      skillsText
        .split(",")
        .map((skill) => skill.trim())
        .filter(Boolean),
    ),
  );

  async function saveProfile() {
    setProfileBusy(true);
    setProfileError("");
    setProfileFields({});
    setProfileSuccess("");
    if (skills.length > 12) {
      setProfileFields({ skills: "List at most 12 skills" });
      setProfileBusy(false);
      return;
    }
    if (skills.some((skill) => skill.length > 30)) {
      setProfileFields({ skills: "Each skill must be 30 characters or fewer" });
      setProfileBusy(false);
      return;
    }
    try {
      await api("/api/profile", {
        method: "PATCH",
        body: { displayName: displayName.trim(), bio: bio.trim(), skills },
      });
      setProfileSuccess("Profile saved. Your public page now shows the updated details.");
      await refresh();
    } catch (e) {
      setProfileError(errorMessage(e));
      setProfileFields(fieldErrors(e));
    } finally {
      setProfileBusy(false);
    }
  }

  async function changePassword() {
    setPasswordBusy(true);
    setPasswordError("");
    setPasswordFields({});
    setPasswordSuccess("");
    const local: Record<string, string> = {};
    if (!currentPassword) local.currentPassword = "Enter your current password";
    if (newPassword.length < 10) local.newPassword = "Use at least 10 characters";
    if (newPassword !== confirmPassword) local.confirmPassword = "Passwords do not match";
    if (Object.keys(local).length) {
      setPasswordFields(local);
      setPasswordBusy(false);
      return;
    }
    try {
      const result = await api<{ ok: true; message: string }>("/api/profile", {
        method: "POST",
        body: { currentPassword, newPassword },
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordSuccess(`${result.message} All sessions were signed out for security. Redirecting you to sign in.`);
      setTimeout(() => {
        window.location.href = "/login";
      }, 2500);
    } catch (e) {
      setPasswordError(errorMessage(e));
      setPasswordFields(fieldErrors(e));
    } finally {
      setPasswordBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <p className="mb-1 text-xs font-bold uppercase tracking-[0.18em] text-brand-300">Settings</p>
        <h1 className="text-3xl font-bold tracking-tight text-white">Your account</h1>
        <p className="mt-1 text-sm text-zinc-400">Control how clients see you, keep your login secure and review account details.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          <Card className="p-5 sm:p-6">
            <div className="flex items-center gap-2">
              <UserRound className="h-5 w-5 text-brand-300" />
              <h2 className="text-lg font-bold text-white">Public profile</h2>
            </div>
            <p className="mt-1 text-sm text-zinc-500">Shown on your public page and next to every bid you place.</p>
            <div className="mt-5 space-y-4">
              {profileSuccess ? <Alert kind="success">{profileSuccess}</Alert> : null}
              {profileError ? <Alert kind="error">{profileError}</Alert> : null}
              <div className="flex items-center gap-4 rounded-xl border border-white/8 bg-white/[0.02] p-4">
                <Avatar name={displayName || user.displayName} hue={user.avatarHue} size={56} />
                <div>
                  <p className="text-sm font-semibold text-white">{displayName || user.displayName}</p>
                  <p className="text-xs text-zinc-500">@{user.handle}</p>
                </div>
              </div>
              <Field label="Display name" required error={profileFields.displayName} hint="2 to 60 characters. Your studio or personal name.">
                <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={60} placeholder="Nova Scene Studio" />
              </Field>
              <Field label="Bio" error={profileFields.bio} hint="Up to 1000 characters. Tell clients what you deliver and the tools you run.">
                <Textarea rows={4} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={1000} placeholder="Cinematic video prompts and scene design. I run Claude and Gemini on my own keys for fast turnaround." />
              </Field>
              <Field label="Skills" error={profileFields.skills} hint={`Comma separated, up to 12 skills. Currently ${skills.length} of 12.`}>
                <Input value={skillsText} onChange={(e) => setSkillsText(e.target.value)} placeholder="video prompts, storyboarding, copywriting" />
              </Field>
              {skills.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {skills.map((skill) => (
                    <Badge key={skill}>{skill}</Badge>
                  ))}
                </div>
              ) : null}
              <Button loading={profileBusy} onClick={() => void saveProfile()}>Save profile</Button>
            </div>
          </Card>

          <Card className="p-5 sm:p-6">
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-cyan-glow" />
              <h2 className="text-lg font-bold text-white">Change password</h2>
            </div>
            <p className="mt-1 text-sm text-zinc-500">Changing your password signs out every session, including this one.</p>
            <div className="mt-5 space-y-4">
              {passwordSuccess ? <Alert kind="success">{passwordSuccess}</Alert> : null}
              {passwordError ? <Alert kind="error">{passwordError}</Alert> : null}
              <Field label="Current password" required error={passwordFields.currentPassword}>
                <Input type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} maxLength={200} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="New password" required error={passwordFields.newPassword} hint="At least 10 characters.">
                  <Input type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} maxLength={200} />
                </Field>
                <Field label="Confirm new password" required error={passwordFields.confirmPassword}>
                  <Input type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} maxLength={200} />
                </Field>
              </div>
              <Button variant="ghost" loading={passwordBusy} disabled={Boolean(passwordSuccess)} onClick={() => void changePassword()}>
                Update password
              </Button>
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="p-5 sm:p-6">
            <h2 className="text-lg font-bold text-white">Account details</h2>
            <div className="mt-4 space-y-4">
              <Field label="Email" hint="Contact support to change the email on your account.">
                <Input value={user.email} readOnly disabled aria-readonly="true" />
              </Field>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl border border-white/8 bg-white/[0.02] p-3">
                  <p className="text-[0.7rem] font-semibold uppercase tracking-wider text-zinc-500">Handle</p>
                  <p className="mt-1 font-semibold text-zinc-200">@{user.handle}</p>
                </div>
                <div className="rounded-xl border border-white/8 bg-white/[0.02] p-3">
                  <p className="text-[0.7rem] font-semibold uppercase tracking-wider text-zinc-500">Member since</p>
                  <p className="mt-1 font-semibold text-zinc-200 tabular-nums">{fmtDate(user.createdAt)}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge className={user.role === "admin" ? "border-brand-400/50 text-brand-300" : ""}>
                  {user.role === "admin" ? "Admin" : "Member"}
                </Badge>
                {user.status === "suspended" ? (
                  <Badge className="border-rose-glow/40 text-rose-glow">Suspended</Badge>
                ) : (
                  <Badge className="border-mint-glow/30 text-mint-glow">Active</Badge>
                )}
              </div>
              <Button variant="outline" href={`/u/${user.handle}`} className="w-full">
                <ExternalLink className="h-4 w-4" /> View public profile
              </Button>
            </div>
          </Card>

          <Card className="border-rose-glow/25 p-5 sm:p-6">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-rose-glow" />
              <h2 className="text-lg font-bold text-white">Danger zone</h2>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-zinc-400">
              There is no self-serve account deletion. Suspension, reinstatement and permanent removal are handled by the TokenForge support team so escrowed tokens and open jobs can be settled first.
            </p>
            <p className="mt-3 flex items-start gap-2 text-sm leading-relaxed text-zinc-500">
              <LifeBuoy className="mt-0.5 h-4 w-4 shrink-0 text-rose-glow" />
              To close your account, contact support from your registered email. Withdraw any available balance before requesting closure.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}