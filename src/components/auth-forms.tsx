"use client";

import Link from "next/link";
import { startTransition, useActionState, type FormEvent } from "react";
import { loginWithCredentials, register, requestPasswordReset, resetPassword } from "@/actions/auth";
import type { ActionResult } from "@/lib/action";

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
  if (!state.ok) return <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{state.error}</p>;
  if (state.message) return <p className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">{state.message}</p>;
  return null;
}

export function LoginForm({ callbackUrl }: { callbackUrl: string }) {
  const [state, action, pending] = useActionState(loginWithCredentials, null);
  return (
    <form onSubmit={keep(action)} className="space-y-4">
      <input type="hidden" name="callbackUrl" value={callbackUrl} />
      <label className="block">
        <span className="label">Email</span>
        <input className="input" name="email" type="email" autoComplete="email" required />
      </label>
      <label className="block">
        <span className="label flex justify-between">
          Password
          <Link href="/forgot-password" className="normal-case tracking-normal text-brand hover:underline">Forgot?</Link>
        </span>
        <input className="input" name="password" type="password" autoComplete="current-password" required />
      </label>
      <Result state={state} />
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}

export function RegisterForm() {
  const [state, action, pending] = useActionState(register, null);
  return (
    <form onSubmit={keep(action)} className="space-y-4">
      <label className="block">
        <span className="label">Name</span>
        <input className="input" name="name" autoComplete="name" required minLength={2} />
      </label>
      <label className="block">
        <span className="label">Email</span>
        <input className="input" name="email" type="email" autoComplete="email" required />
      </label>
      <label className="block">
        <span className="label">Discord username (optional)</span>
        <input className="input" name="discord" placeholder="for top-up tickets" />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Password</span>
          <input className="input" name="password" type="password" autoComplete="new-password" required minLength={8} />
        </label>
        <label className="block">
          <span className="label">Confirm</span>
          <input className="input" name="confirm" type="password" autoComplete="new-password" required minLength={8} />
        </label>
      </div>
      <Result state={state} />
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Creating account…" : "Create account"}</button>
    </form>
  );
}

export function ForgotForm() {
  const [state, action, pending] = useActionState(requestPasswordReset, null);
  return (
    <form onSubmit={keep(action)} className="space-y-4">
      <label className="block">
        <span className="label">Email</span>
        <input className="input" name="email" type="email" required />
      </label>
      <Result state={state} />
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Sending…" : "Send reset link"}</button>
    </form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(resetPassword, null);
  if (state?.ok)
    return (
      <div className="space-y-4">
        <Result state={state} />
        <Link href="/login" className="btn-primary w-full">Go to sign in</Link>
      </div>
    );
  return (
    <form onSubmit={keep(action)} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <label className="block">
        <span className="label">New password</span>
        <input className="input" name="password" type="password" required minLength={8} autoComplete="new-password" />
      </label>
      <label className="block">
        <span className="label">Confirm password</span>
        <input className="input" name="confirm" type="password" required minLength={8} autoComplete="new-password" />
      </label>
      <Result state={state} />
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Saving…" : "Set new password"}</button>
    </form>
  );
}
