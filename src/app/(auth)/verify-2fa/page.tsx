import type { Metadata } from "next";
import { VerifyTwoFactorForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Two-factor verification" };

export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string }> }) {
  const { callbackUrl } = await searchParams;
  const cb = callbackUrl?.startsWith("/") && !callbackUrl.startsWith("//") ? callbackUrl : "/dashboard";
  return (
    <>
      <h1 className="mb-1 text-2xl font-bold text-white">Two-factor check</h1>
      <p className="mb-6 text-sm text-zinc-400">Open your authenticator app (Google Authenticator, Authy, 1Password…) and enter the 6-digit code for this account.</p>
      <VerifyTwoFactorForm callbackUrl={cb} />
    </>
  );
}
