"use client";

import Link from "next/link";
import { startTransition, useActionState, type FormEvent } from "react";
import { loginWithCredentials, register, requestPasswordReset, resetPassword } from "@/actions/auth";
import type { ActionResult } from "@/lib/action";
import { cancelSecondFactor, verifySecondFactor } from "@/actions/security";

/** Submit without React's automatic form reset so users keep what they typed when validation fails. */
function keep(dispatch: (fd: FormData) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => dispatch(fd));
  };
}

function Result({ state }: { state: ActionResult | null }) {
  if (!state) return null;
  if (!state.ok) return <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">{state.error}</p>;
  if (state.message) return <p className="rounded-xl border border-indigo-300/20 bg-indigo-400/10 px-3 py-2 text-sm text-indigo-100">{state.message}</p>;
  return null;
}

export function LoginForm({ callbackUrl }: { callbackUrl: string }) {
  const [state, action, pending] = useActionState(loginWithCredentials, null);
  return (
    <form onSubmit={keep(action)} className="space-y-4">
      <input type="hidden" name="callbackUrl" value={callbackUrl} />
      <label className="block">
        <span className="label">Email</span>
        <input className="input min-h-11" name="email" type="email" autoComplete="email" required />
      </label>
      <label className="block">
        <span className="label flex justify-between coarse:items-center">
          Password
          <Link href="/forgot-password" className="coarse:inline-flex coarse:min-h-11 coarse:items-center normal-case tracking-normal text-zinc-300 underline underline-offset-2 hover:text-white">Forgot?</Link>
        </span>
        <input className="input min-h-11" name="password" type="password" autoComplete="current-password" required />
      </label>
      <Result state={state} />
      <button className="btn-primary min-h-11 w-full" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}

export function RegisterForm() {
  const [state, action, pending] = useActionState(register, null);
  return (
    <form onSubmit={keep(action)} className="space-y-4">
      <label className="block">
        <span className="label">Name</span>
        <input className="input min-h-11" name="name" autoComplete="name" required minLength={2} />
      </label>
      <label className="block">
        <span className="label">Email</span>
        <input className="input min-h-11" name="email" type="email" autoComplete="email" required />
      </label>
      <label className="block">
        <span className="label">Discord username (optional)</span>
        <input className="input min-h-11" name="discord" placeholder="for support tickets" />
      </label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">Password</span>
          <input className="input min-h-11" name="password" type="password" autoComplete="new-password" required minLength={8} />
        </label>
        <label className="block">
          <span className="label">Confirm</span>
          <input className="input min-h-11" name="confirm" type="password" autoComplete="new-password" required minLength={8} />
        </label>
      </div>
      <Result state={state} />
      <button className="btn-primary min-h-11 w-full" disabled={pending}>{pending ? "Creating account…" : "Create account"}</button>
    </form>
  );
}

export function ForgotForm() {
  const [state, action, pending] = useActionState(requestPasswordReset, null);
  return (
    <form onSubmit={keep(action)} className="space-y-4">
      <label className="block">
        <span className="label">Email</span>
        <input className="input min-h-11" name="email" type="email" required />
      </label>
      <Result state={state} />
      <button className="btn-primary min-h-11 w-full" disabled={pending}>{pending ? "Sending…" : "Send reset link"}</button>
    </form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(resetPassword, null);
  if (state?.ok)
    return (
      <div className="space-y-4">
        <Result state={state} />
        <Link href="/login" className="btn-primary min-h-11 w-full">Go to sign in</Link>
      </div>
    );
  return (
    <form onSubmit={keep(action)} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <label className="block">
        <span className="label">New password</span>
        <input className="input min-h-11" name="password" type="password" required minLength={8} autoComplete="new-password" />
      </label>
      <label className="block">
        <span className="label">Confirm password</span>
        <input className="input min-h-11" name="confirm" type="password" required minLength={8} autoComplete="new-password" />
      </label>
      <Result state={state} />
      <button className="btn-primary min-h-11 w-full" disabled={pending}>{pending ? "Saving…" : "Set new password"}</button>
    </form>
  );
}

export function VerifyTwoFactorForm({ callbackUrl }: { callbackUrl: string }) {
  const [state, action, pending] = useActionState(verifySecondFactor, null);
  return (
    <div className="space-y-4">
      <form onSubmit={keep(action)} className="space-y-4">
        <input type="hidden" name="callbackUrl" value={callbackUrl} />
        <label className="block">
          <span className="label">Authentication code</span>
          <input className="input num min-h-12 text-center text-2xl tracking-[0.4em]" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={11} autoFocus required placeholder="123456" data-testid="totp-input" />
        </label>
        <p className="text-xs text-zinc-400">Lost your phone? Enter one of your backup codes (like <span className="font-mono">abcde-fghjk</span>) instead.</p>
        <Result state={state} />
        <button className="btn-primary min-h-11 w-full" disabled={pending}>{pending ? "Checking…" : "Verify"}</button>
      </form>
      <form action={cancelSecondFactor}>
        <button className="w-full text-center text-sm text-zinc-400 hover:text-white">Cancel and sign out</button>
      </form>
    </div>
  );
}
