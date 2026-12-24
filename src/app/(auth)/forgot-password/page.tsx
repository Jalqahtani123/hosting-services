import Link from "next/link";
import type { Metadata } from "next";
import { ForgotForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPage() {
  return (
    <>
      <h1 className="mb-1 display text-xl sm:text-2xl">Reset your password</h1>
      <p className="mb-6 text-sm text-text-secondary">We&apos;ll email you a link that is valid for one hour.</p>
      <ForgotForm />
      <p className="mt-6 text-center text-sm text-text-secondary">
        <Link href="/login" className="font-semibold text-text-primary underline underline-offset-2 hover:text-text-secondary coarse:inline-flex coarse:min-h-11 coarse:items-center">Back to sign in</Link>
      </p>
    </>
  );
}
