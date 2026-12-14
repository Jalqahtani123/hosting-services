import type { Metadata } from "next";
import { auth } from "@/auth";
import { oauthEnabled } from "@/auth.config";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { AccountForms } from "@/components/account-forms";
import { AccountSecurity } from "@/components/account-security";

export const metadata: Metadata = { title: "Account" };

export default async function AccountPage() {
  const user = await requireUser();
  const [accounts, sessions, session] = await Promise.all([
    prisma.account.findMany({ where: { userId: user.id }, select: { provider: true } }),
    prisma.userSession.findMany({ where: { userId: user.id, revokedAt: null }, orderBy: { lastSeenAt: "desc" }, take: 20 }),
    auth(),
  ]);
  const providers = [...new Set(accounts.map((a) => a.provider))];
  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-2xl font-black text-white">Account</h1>
      <AccountForms
        user={{ name: user.name ?? "", email: user.email, discord: user.discordUsername ?? "", image: user.image ?? "", hasPassword: !!user.passwordHash }}
        providers={providers}
      />
      <h2 className="pt-2 text-xl font-black text-white">Security</h2>
      <AccountSecurity
        totpEnabled={user.totpEnabled}
        backupLeft={Array.isArray(user.totpBackupCodes) ? user.totpBackupCodes.length : 0}
        discord={{ enabled: oauthEnabled.discord, linked: providers.includes("discord") }}
        sessions={sessions.map((s) => ({ id: s.id, userAgent: s.userAgent, ip: s.ip, createdAt: s.createdAt.toISOString(), lastSeenAt: s.lastSeenAt.toISOString(), current: s.id === session?.user?.sid }))}
      />
    </div>
  );
}
