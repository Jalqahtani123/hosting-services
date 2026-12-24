import Link from "next/link";
import type { Metadata } from "next";
import { ResetForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <>
      <h1 className="mb-1 display text-xl sm:text-2xl">Choose a new password</h1>
      {token ? (
        <div className="mt-6">
          <ResetForm token={token} />
        </div>
      ) : (
        <p className="mt-4 text-sm text-text-secondary">
          This link is missing its token. <Link href="/forgot-password" className="font-semibold text-text-primary underline underline-offset-2 hover:text-text-secondary">Request a new one</Link>.
        </p>
      )}
    </>
  );
}
