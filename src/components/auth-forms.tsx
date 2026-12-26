"use client";

import Link from "next/link";
import { startTransition, useActionState, type FormEvent } from "react";
import { loginWithCredentials, register, requestPasswordReset, resetPassword } from "@/actions/auth";
import type { ActionResult } from "@/lib/action";
import { cancelSecondFactor, verifySecondFactor } from "@/actions/security";
import { useT } from "@/components/i18n-provider";
import { localizeMessage } from "@/lib/error-i18n";

/** Submit without React's automatic form reset so users keep what they typed when validation fails. */
function keep(dispatch: (fd: FormData) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => dispatch(fd));
  };
}

function Result({ state }: { state: ActionResult | null }) {
  const { lang } = useT();
  if (!state) return null;
  if (!state.ok) return <p role="alert" className="rounded-lg border border-status-offline/25 bg-status-offline/10 px-3 py-2 text-sm text-status-offline">{localizeMessage(lang, state.error)}</p>;
  if (state.message) return <p role="status" className="rounded-lg border border-status-pending/25 bg-status-pending/10 px-3 py-2 text-sm text-status-pending">{localizeMessage(lang, state.message)}</p>;
  return null;
}

export function LoginForm({ callbackUrl }: { callbackUrl: string }) {
  const [state, action, pending] = useActionState(loginWithCredentials, null);
  const { t } = useT();
  return (
    <form onSubmit={keep(action)} className="space-y-4">
      <input type="hidden" name="callbackUrl" value={callbackUrl} />
      <label className="block">
        <span className="label">{t("auth.email")}</span>
        <input className="input min-h-11 text-start" dir="ltr" name="email" type="email" autoComplete="email" required />
      </label>
      <label className="block">
        <span className="label flex justify-between coarse:items-center">
          {t("auth.password")}
          <Link href="/forgot-password" className="coarse:inline-flex coarse:min-h-11 coarse:items-center normal-case tracking-normal text-text-secondary underline underline-offset-2 hover:text-text-primary">{t("auth.forgot")}</Link>
        </span>
        <input className="input min-h-11 text-start" dir="ltr" name="password" type="password" autoComplete="current-password" required />
      </label>
      <Result state={state} />
      <button className="btn-primary min-h-11 w-full" disabled={pending}>{pending ? t("auth.signingIn") : t("auth.signIn")}</button>
    </form>
  );
}

export function RegisterForm() {
  const [state, action, pending] = useActionState(register, null);
  const { t } = useT();
  return (
    <form onSubmit={keep(action)} className="space-y-4">
      <label className="block">
        <span className="label">{t("auth.name")}</span>
        <input className="input min-h-11" name="name" autoComplete="name" required minLength={2} />
      </label>
      <label className="block">
        <span className="label">{t("auth.email")}</span>
        <input className="input min-h-11 text-start" dir="ltr" name="email" type="email" autoComplete="email" required />
      </label>
      <label className="block">
        <span className="label">{t("auth.discordOptional")}</span>
        <input className="input min-h-11 text-start" dir="ltr" name="discord" autoComplete="off" placeholder={t("auth.discordHint")} />
      </label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">{t("auth.password")}</span>
          <input className="input min-h-11 text-start" dir="ltr" name="password" type="password" autoComplete="new-password" required minLength={8} />
        </label>
        <label className="block">
          <span className="label">{t("auth.confirm")}</span>
          <input className="input min-h-11 text-start" dir="ltr" name="confirm" type="password" autoComplete="new-password" required minLength={8} />
        </label>
      </div>
      <Result state={state} />
      <button className="btn-primary min-h-11 w-full" disabled={pending}>{pending ? t("auth.creating") : t("auth.createAccount")}</button>
    </form>
  );
}

export function ForgotForm() {
  const [state, action, pending] = useActionState(requestPasswordReset, null);
  const { t } = useT();
  return (
    <form onSubmit={keep(action)} className="space-y-4">
      <label className="block">
        <span className="label">{t("auth.email")}</span>
        <input className="input min-h-11 text-start" dir="ltr" name="email" type="email" autoComplete="email" required />
      </label>
      <Result state={state} />
      <button className="btn-primary min-h-11 w-full" disabled={pending}>{pending ? t("auth.sending") : t("auth.sendLink")}</button>
    </form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(resetPassword, null);
  const { t } = useT();
  if (state?.ok)
    return (
      <div className="space-y-4">
        <Result state={state} />
        <Link href="/login" className="btn-primary min-h-11 w-full">{t("auth.goSignIn")}</Link>
      </div>
    );
  return (
    <form onSubmit={keep(action)} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <label className="block">
        <span className="label">{t("auth.newPassword")}</span>
        <input className="input min-h-11 text-start" dir="ltr" name="password" type="password" required minLength={8} autoComplete="new-password" />
      </label>
      <label className="block">
        <span className="label">{t("auth.confirmPassword")}</span>
        <input className="input min-h-11 text-start" dir="ltr" name="confirm" type="password" required minLength={8} autoComplete="new-password" />
      </label>
      <Result state={state} />
      <button className="btn-primary min-h-11 w-full" disabled={pending}>{pending ? t("auth.saving") : t("auth.setPassword")}</button>
    </form>
  );
}

export function VerifyTwoFactorForm({ callbackUrl }: { callbackUrl: string }) {
  const [state, action, pending] = useActionState(verifySecondFactor, null);
  const { t } = useT();
  return (
    <div className="space-y-4">
      <form onSubmit={keep(action)} className="space-y-4">
        <input type="hidden" name="callbackUrl" value={callbackUrl} />
        <label className="block">
          <span className="label">{t("auth.code")}</span>
          <input className="input num min-h-12 text-center text-2xl tracking-[0.4em]" dir="ltr" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={11} autoFocus required placeholder="123456" data-testid="totp-input" />
        </label>
        <p className="text-xs text-text-secondary">{t("auth.codeHint", { example: "abcde-fghjk" })}</p>
        <Result state={state} />
        <button className="btn-primary min-h-11 w-full" disabled={pending}>{pending ? t("auth.checking") : t("auth.verify")}</button>
      </form>
      <form action={cancelSecondFactor}>
        <button className="w-full text-center text-sm text-text-secondary hover:text-text-primary">{t("auth.cancelSignOut")}</button>
      </form>
    </div>
  );
}
