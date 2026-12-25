"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import { changePassword, updateProfile } from "@/actions/auth";
import type { ActionResult } from "@/lib/action";

/** Submit without React's automatic form reset so users keep what they typed when validation fails. */
function keep(dispatch: (fd: FormData) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => dispatch(fd));
  };
}

function Msg({ s }: { s: ActionResult | null }) {
  if (!s) return null;
  return s.ok ? <p className="text-sm text-text-primary">{s.message}</p> : <p className="text-sm text-status-offline">{s.error}</p>;
}

export function AccountForms({ user, providers }: { user: { name: string; email: string; discord: string; image: string; hasPassword: boolean }; providers: string[] }) {
  const [p, profileAction, p1] = useActionState(updateProfile, null);
  const [pw, pwAction, p2] = useActionState(changePassword, null);
  return (
    <>
      <form onSubmit={keep(profileAction)} className="card card-pad space-y-4">
        <h2 className="font-semibold text-text-primary">Profile</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block"><span className="label">Name</span><input className="input" name="name" autoComplete="name" defaultValue={user.name} required /></label>
          <label className="block"><span className="label">Email</span><input className="input opacity-60" value={user.email} disabled /></label>
          <label className="block"><span className="label">Discord username</span><input className="input" name="discord" autoComplete="off" defaultValue={user.discord} /></label>
          <label className="block"><span className="label">Avatar URL</span><input className="input" name="image" defaultValue={user.image} placeholder="https://…" /></label>
        </div>
        <div className="flex items-center gap-3"><button className="btn-primary" disabled={p1}>Save profile</button><Msg s={p} /></div>
      </form>
      <div className="card card-pad">
        <h2 className="mb-2 font-semibold text-text-primary">Sign-in methods</h2>
        <div className="flex flex-wrap gap-2">
          {user.hasPassword && <span className="badge bg-text-primary/10 text-text-primary">Email & password</span>}
          {providers.map((pr) => <span key={pr} className="badge bg-text-primary/10 capitalize text-text-primary">{pr}</span>)}
        </div>
      </div>
      <form onSubmit={keep(pwAction)} className="card card-pad space-y-4">
        <h2 className="font-semibold text-text-primary">{user.hasPassword ? "Change password" : "Set a password"}</h2>
        {user.hasPassword && <label className="block"><span className="label">Current password</span><input className="input" type="password" name="current" required autoComplete="current-password" /></label>}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block"><span className="label">New password</span><input className="input" type="password" name="password" required minLength={8} autoComplete="new-password" /></label>
          <label className="block"><span className="label">Confirm</span><input className="input" type="password" name="confirm" required minLength={8} autoComplete="new-password" /></label>
        </div>
        <div className="flex items-center gap-3"><button className="btn-primary" disabled={p2}>Update password</button><Msg s={pw} /></div>
      </form>
    </>
  );
}
