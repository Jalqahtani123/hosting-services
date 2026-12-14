import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { AccountForms } from "@/components/account-forms";

export const metadata: Metadata = { title: "Account" };

export default async function AccountPage() {
  const user = await requireUser();
  const accounts = await prisma.account.findMany({ where: { userId: user.id }, select: { provider: true } });
  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-2xl font-black text-white">Account</h1>
      <AccountForms
        user={{ name: user.name ?? "", email: user.email, discord: user.discordUsername ?? "", image: user.image ?? "", hasPassword: !!user.passwordHash }}
        providers={[...new Set(accounts.map((a) => a.provider))]}
      />
    </div>
  );
}
