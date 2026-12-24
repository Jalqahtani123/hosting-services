import Link from "next/link";
import type { Metadata } from "next";
import { RegisterForm } from "@/components/auth-forms";
import { OAuthButtons } from "@/components/oauth-buttons";

export const metadata: Metadata = { title: "Create account" };

export default function RegisterPage() {
  return (
    <>
      <h1 className="mb-1 display text-xl sm:text-2xl">Create your account</h1>
      <p className="mb-6 text-sm text-text-secondary">Top up your wallet and deploy a server in minutes.</p>
      <OAuthButtons callbackUrl="/dashboard" />
      <RegisterForm />
      <p className="mt-6 text-center text-sm text-text-secondary">
        Already have an account? <Link href="/login" className="font-semibold text-text-primary underline underline-offset-2 hover:text-text-secondary coarse:inline-flex coarse:min-h-11 coarse:items-center">Sign in</Link>
      </p>
    </>
  );
}
