import Link from "next/link";
import type { Metadata } from "next";
import { LoginForm } from "@/components/auth-forms";
import { OAuthButtons } from "@/components/oauth-buttons";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  suspended: "Your account has been suspended. Contact support on Discord.",
  revoked: "Your session ended (signed out from another device, or the account changed). Please sign in again.",
  OAuthAccountNotLinked: "This email already has an account. Sign in with your password, then link Discord from Account settings.",
  AdminLinkBlocked: "For security, admin accounts can't be linked automatically. Sign in with your password, then link the provider from Account settings.",
  AccessDenied: "Access denied.",
  Configuration: "Sign-in is misconfigured, check the OAuth environment variables.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string; error?: string }> }) {
  const { callbackUrl, error } = await searchParams;
  const cb = callbackUrl?.startsWith("/") && !callbackUrl.startsWith("//") ? callbackUrl : "/dashboard";
  return (
    <>
      <h1 className="mb-1 display text-xl sm:text-2xl">Welcome back</h1>
      <p className="mb-6 text-sm text-text-secondary">Sign in to manage your servers and wallet.</p>
      {error && <p className="mb-4 rounded-lg border border-status-offline/25 bg-status-offline/10 px-3 py-2 text-sm text-status-offline">{ERRORS[error] ?? "Sign-in failed. Please try again."}</p>}
      <OAuthButtons callbackUrl={cb} />
      <LoginForm callbackUrl={cb} />
      <p className="mt-6 text-center text-sm text-text-secondary">
        New here? <Link href="/register" className="font-semibold text-text-primary underline underline-offset-2 hover:text-text-secondary coarse:inline-flex coarse:min-h-11 coarse:items-center">Create an account</Link>
      </p>
    </>
  );
}
