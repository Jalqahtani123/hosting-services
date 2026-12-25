"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import { changePassword, updateProfile } from "@/actions/auth";
import type { ActionResult } from "@/lib/action";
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

function Msg({ s }: { s: ActionResult | null }) {
  const { lang } = useT();
  if (!s) return null;
  return s.ok ? <p className="text-sm text-text-primary">{s.message && localizeMessage(lang, s.message)}</p> : <p className="text-sm text-status-offline">{localizeMessage(lang, s.error)}</p>;
}

export function AccountForms({ user, providers }: { user: { name: string; email: string; discord: string; image: string; hasPassword: boolean }; providers: string[] }) {
  const { t } = useT();
  const [p, profileAction, p1] = useActionState(updateProfile, null);
  const [pw, pwAction, p2] = useActionState(changePassword, null);
  return (
    <>
      <form onSubmit={keep(profileAction)} className="card card-pad space-y-4">
        <h2 className="font-semibold text-text-primary">{t("dash.acct.profile")}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block"><span className="label">{t("dash.acct.name")}</span><input className="input" name="name" autoComplete="name" defaultValue={user.name} required /></label>
          <label className="block"><span className="label">{t("dash.acct.email")}</span><input className="input opacity-60" dir="ltr" value={user.email} disabled /></label>
          <label className="block"><span className="label">{t("dash.acct.discord")}</span><input className="input" dir="ltr" name="discord" autoComplete="off" defaultValue={user.discord} /></label>
          <label className="block"><span className="label">{t("dash.acct.avatar")}</span><input className="input" dir="ltr" name="image" defaultValue={user.image} placeholder="https://…" /></label>
        </div>
        <div className="flex items-center gap-3"><button className="btn-primary" disabled={p1}>{t("dash.acct.saveProfile")}</button><Msg s={p} /></div>
      </form>
      <div className="card card-pad">
        <h2 className="mb-2 font-semibold text-text-primary">{t("dash.acct.methods")}</h2>
        <div className="flex flex-wrap gap-2">
          {user.hasPassword && <span className="badge bg-text-primary/10 text-text-primary">{t("dash.acct.emailPassword")}</span>}
          {providers.map((pr) => <span key={pr} className="badge bg-text-primary/10 capitalize text-text-primary">{pr}</span>)}
        </div>
      </div>
      <form onSubmit={keep(pwAction)} className="card card-pad space-y-4">
        <h2 className="font-semibold text-text-primary">{user.hasPassword ? t("dash.acct.changePw") : t("dash.acct.setPw")}</h2>
        {user.hasPassword && <label className="block"><span className="label">{t("dash.acct.currentPw")}</span><input className="input" type="password" name="current" required autoComplete="current-password" /></label>}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block"><span className="label">{t("dash.acct.newPw")}</span><input className="input" type="password" name="password" required minLength={8} autoComplete="new-password" /></label>
          <label className="block"><span className="label">{t("dash.acct.confirm")}</span><input className="input" type="password" name="confirm" required minLength={8} autoComplete="new-password" /></label>
        </div>
        <div className="flex items-center gap-3"><button className="btn-primary" disabled={p2}>{t("dash.acct.updatePw")}</button><Msg s={pw} /></div>
      </form>
    </>
  );
}
