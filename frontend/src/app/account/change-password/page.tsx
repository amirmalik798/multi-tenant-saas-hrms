"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  KeyRound,
  ShieldCheck,
} from "lucide-react";
import { WorkspaceGate } from "@/components/layout/WorkspaceGate";
import { Button } from "@/components/ui/Button";
import { PasswordInput } from "@/components/ui/Field";
import { apiRequest } from "@/lib/api-client";
import SuperAdminThemeToggle from "@/app/components/super-admin/SuperAdminThemeToggle";
import type { WorkspaceRole } from "@/types/workspace";

type ChangePasswordRole = WorkspaceRole | "SUPER_ADMIN";
type AuthProbe = {
  authenticated?: boolean;
  user?: { role?: string };
};

function roleHome(role: ChangePasswordRole): string {
  switch (role) {
    case "SUPER_ADMIN": return "/dashboard";
    case "ORGANIZATION_ADMIN": return "/org/profile";
    case "HR_MANAGER": return "/hr/profile";
    case "DEPARTMENT_MANAGER": return "/dm/profile";
    case "EMPLOYEE": return "/employee/profile";
  }
}

function roleLabel(role: ChangePasswordRole): string {
  switch (role) {
    case "SUPER_ADMIN": return "Super Admin";
    case "ORGANIZATION_ADMIN": return "Organization Admin";
    case "HR_MANAGER": return "HR Manager";
    case "DEPARTMENT_MANAGER": return "Department Manager";
    case "EMPLOYEE": return "Employee";
  }
}

function ChangePasswordForm({ role }: { role: ChangePasswordRole }) {
  const router = useRouter();
  const isSuperAdmin = role === "SUPER_ADMIN";
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [complete, setComplete] = useState(false);

  const characterCount = Array.from(newPassword).length;
  const byteCount = new TextEncoder().encode(newPassword).length;
  const passwordRules = [
    { label: "At least 15 characters", passed: characterCount >= 15 },
    { label: "Within the 72-byte password limit", passed: newPassword.length > 0 && byteCount <= 72 },
    { label: "Not made only of whitespace", passed: newPassword.trim().length > 0 },
    { label: "Different from your current password", passed: newPassword.length > 0 && newPassword !== currentPassword },
    { label: "Confirmation matches", passed: confirmPassword.length > 0 && newPassword === confirmPassword },
  ];
  const canSubmit = Boolean(currentPassword) && passwordRules.every((rule) => rule.passed) && !busy && !complete;

  const panelClass = isSuperAdmin
    ? "rounded-2xl border border-[#29384b] bg-[#111d2c] p-5 shadow-[0_16px_48px_rgba(0,0,0,0.20)] sm:p-7"
    : "rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-sm sm:p-7";
  const primaryTextClass = isSuperAdmin ? "text-slate-100" : "text-[var(--text-strong)]";
  const mutedTextClass = isSuperAdmin ? "text-slate-300" : "text-[var(--muted)]";
  const labelClass = isSuperAdmin ? "text-slate-200" : "text-[var(--text-strong)]";
  const inputClass = isSuperAdmin
    ? "min-h-[46px] !border-[#354b64] !bg-[#0c1421] !text-slate-100"
    : "min-h-[46px]";
  const pageClass = isSuperAdmin
    ? "super-admin-theme-root min-h-screen bg-[#0b0f17] px-4 py-8 text-white sm:px-8"
    : "w-full";
  const backLinkClass = isSuperAdmin
    ? "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#182232] px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.06] sm:text-sm"
    : "button button-secondary";

  function navigateToSignIn() {
    router.replace("/");
    router.refresh();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || complete) return;

    setError("");
    setSuccess("");

    if (!currentPassword || !newPassword || !confirmPassword) {
      setError("Enter your current password and both new-password fields.");
      return;
    }
    if (characterCount < 15) {
      setError("Your new password must contain at least 15 characters.");
      return;
    }
    if (byteCount > 72) {
      setError("Your new password must not exceed 72 UTF-8 bytes.");
      return;
    }
    if (newPassword.trim().length === 0) {
      setError("Your new password cannot consist only of whitespace.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Your new passwords do not match.");
      return;
    }
    if (newPassword === currentPassword) {
      setError("Your new password must be different from your current password.");
      return;
    }

    setBusy(true);
    try {
      const result = await apiRequest<{ message?: string }>("/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccess(result.message || "Password changed successfully. Please sign in again.");
      setComplete(true);
      // The API invalidates every active session after committing the change.
      window.setTimeout(navigateToSignIn, 1800);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to change your password right now.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={pageClass}>
      <div className="mx-auto w-full max-w-5xl">
        <header className="mb-7 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className={"text-[10px] font-extrabold uppercase tracking-[0.16em] " + (isSuperAdmin ? "text-sky-300" : "text-[var(--accent)]")}>
              Account security · {roleLabel(role)}
            </p>
            <h1 className={"mt-2 text-3xl font-bold tracking-tight sm:text-[34px] " + primaryTextClass}>
              Change password
            </h1>
            <p className={"mt-2 max-w-2xl text-sm leading-6 " + mutedTextClass}>
              Update your sign-in credentials. Your current password is required to confirm this change.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {isSuperAdmin ? <SuperAdminThemeToggle /> : null}
            <Link href={roleHome(role)} className={backLinkClass}>
              <ArrowLeft size={15} aria-hidden="true" />
              {isSuperAdmin ? "Back to dashboard" : "Back to profile"}
            </Link>
          </div>
        </header>

        <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(270px,0.8fr)]">
          <section className={panelClass}>
            <div className="mb-6 flex items-start gap-3">
              <span className={"grid h-11 w-11 shrink-0 place-items-center rounded-xl " + (isSuperAdmin ? "border border-sky-300/15 bg-sky-400/10 text-sky-200" : "border border-[var(--border)] bg-[var(--accent-soft)] text-[var(--accent-strong)]")}>
                <KeyRound size={19} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className={"text-base font-bold " + primaryTextClass}>Update your password</h2>
                <p className={"mt-1 text-xs leading-5 " + mutedTextClass}>
                  Choose a unique password that you do not use for another service.
                </p>
              </div>
            </div>

            {success ? (
              <div className={"rounded-xl border px-4 py-4 " + (isSuperAdmin ? "border-emerald-400/25 bg-emerald-500/10" : "border-emerald-500/25 bg-emerald-500/5")} role="status" aria-live="polite">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-500" size={19} />
                  <div className="min-w-0">
                    <p className={"text-sm font-bold " + primaryTextClass}>Password updated successfully</p>
                    <p className={"mt-1 text-xs leading-5 " + mutedTextClass}>{success}</p>
                    <Button type="button" variant="primary" size="md" className="mt-4" onClick={navigateToSignIn}>
                      Continue to sign in
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={submit} noValidate className="grid gap-5">
                {error ? (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm leading-5 text-rose-600 dark:text-rose-300" role="alert">
                    {error}
                  </div>
                ) : null}

                <label className={"grid gap-2 text-xs font-semibold " + labelClass}>
                  <span>Current password</span>
                  <PasswordInput
                    required
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(event) => setCurrentPassword(event.target.value)}
                    disabled={busy}
                    className={inputClass}
                  />
                  <span className={"text-[11px] font-normal " + mutedTextClass}>Confirm your identity before changing account credentials.</span>
                </label>

                <label className={"grid gap-2 text-xs font-semibold " + labelClass}>
                  <span>New password</span>
                  <PasswordInput
                    required
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    disabled={busy}
                    className={inputClass}
                  />
                </label>

                <label className={"grid gap-2 text-xs font-semibold " + labelClass}>
                  <span>Confirm new password</span>
                  <PasswordInput
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    disabled={busy}
                    className={inputClass}
                  />
                </label>

                <div className={"rounded-xl border p-4 " + (isSuperAdmin ? "border-[#29384b] bg-[#0c1421]/75" : "border-[var(--border)] bg-[var(--surface-muted)]")}>
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <p className={"text-xs font-bold " + primaryTextClass}>Password requirements</p>
                    <span className={"text-[10px] font-semibold " + mutedTextClass}>
                      {passwordRules.filter((rule) => rule.passed).length} of {passwordRules.length} met
                    </span>
                  </div>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {passwordRules.map((rule) => (
                      <li key={rule.label} className={"flex min-w-0 items-center gap-2 text-[11px] leading-5 " + (rule.passed ? "text-emerald-500" : mutedTextClass)}>
                        {rule.passed ? <CheckCircle2 size={14} className="shrink-0" /> : <Circle size={14} className="shrink-0 opacity-50" />}
                        <span>{rule.label}</span>
                      </li>
                    ))}
                  </ul>
                  <p className={"mt-3 text-[11px] leading-5 " + mutedTextClass}>
                    The server also rejects common or easily guessed passwords.
                  </p>
                </div>

                <div className="flex flex-col-reverse gap-3 border-t border-[var(--border)] pt-5 sm:flex-row sm:items-center sm:justify-between">
                  <p className={"text-[11px] leading-5 " + mutedTextClass}>
                    You will need to sign in again after the change.
                  </p>
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    busy={busy}
                    disabled={!canSubmit}
                    leading={<KeyRound size={15} />}
                  >
                    Update password
                  </Button>
                </div>
              </form>
            )}
          </section>

          <aside className="grid content-start gap-4">
            <section className={panelClass}>
              <div className="mb-4 flex items-center gap-2">
                <ShieldCheck size={17} className={isSuperAdmin ? "text-sky-300" : "text-[var(--accent)]"} />
                <h2 className={"text-sm font-bold " + primaryTextClass}>Protected account update</h2>
              </div>
              <ul className={"grid gap-3 text-xs leading-5 " + mutedTextClass}>
                <li>• Your current password is verified before any update is saved.</li>
                <li>• Repeated attempts are rate-limited to protect your account.</li>
                <li>• All active sessions are invalidated after a successful change.</li>
                <li>• A password-change security notification is attempted after the update.</li>
              </ul>
            </section>
            <section className={panelClass}>
              <p className={"text-xs font-bold " + primaryTextClass}>A good password is unique</p>
              <p className={"mt-2 text-xs leading-5 " + mutedTextClass}>
                Use a long passphrase that is difficult to guess. Do not reuse your HRMS password on email, banking, or other websites.
              </p>
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}

function SuperAdminAccountTheme({ children }: { children: ReactNode }) {
  useEffect(() => {
    let theme: "dark" | "light" = "dark";
    try {
      const saved = window.localStorage.getItem("hrms-super-admin-theme");
      if (saved === "dark" || saved === "light") theme = saved;
    } catch {
      // Keep the Super Admin default theme if storage is unavailable.
    }
    document.documentElement.dataset.superAdminTheme = theme;
    return () => {
      delete document.documentElement.dataset.superAdminTheme;
    };
  }, []);

  return <div className="super-admin-theme-root min-h-screen">{children}</div>;
}

function SessionRoleResolver() {
  const [role, setRole] = useState<ChangePasswordRole | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;

    async function resolve() {
      try {
        const platform = await apiRequest<AuthProbe>("/auth/me");
        if (platform.authenticated === true && platform.user?.role === "SUPER_ADMIN") {
          if (active) setRole("SUPER_ADMIN");
          return;
        }
      } catch {
        // Not a Super Admin session; continue to organization sessions.
      }

      try {
        const organization = await apiRequest<AuthProbe>("/org/auth/me");
        if (organization.authenticated === true && organization.user?.role === "ORGANIZATION_ADMIN") {
          if (active) setRole("ORGANIZATION_ADMIN");
          return;
        }
      } catch {
        // Not an Organization Admin session; continue to workforce sessions.
      }

      try {
        const workforce = await apiRequest<AuthProbe>("/employee-auth/me");
        const candidate = workforce.user?.role;
        if (
          workforce.authenticated === true &&
          (candidate === "HR_MANAGER" || candidate === "DEPARTMENT_MANAGER" || candidate === "EMPLOYEE")
        ) {
          if (active) setRole(candidate);
          return;
        }
      } catch {
        // No authenticated workforce session was found.
      }

      if (active) setFailed(true);
    }

    void resolve();
    return () => {
      active = false;
    };
  }, []);

  if (!role) {
    return (
      <main className="loading-state" style={{ minHeight: "60vh", display: "grid", alignContent: "center", justifyContent: "center", textAlign: "center", padding: 24 }}>
        <p>
          {failed ? (
            <>
              Your session could not be verified.{" "}
              <Link href="/" style={{ color: "var(--accent)", fontWeight: 700 }}>
                Return to sign in
              </Link>.
            </>
          ) : (
            "Verifying your account…"
          )}
        </p>
      </main>
    );
  }

  if (role === "SUPER_ADMIN") {
    return <SuperAdminAccountTheme><ChangePasswordForm role={role} /></SuperAdminAccountTheme>;
  }

  return <WorkspaceGate role={role}><ChangePasswordForm role={role} /></WorkspaceGate>;
}

export default function ChangePasswordPage() {
  return <SessionRoleResolver />;
}
