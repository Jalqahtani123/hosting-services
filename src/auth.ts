import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import bcrypt from "bcryptjs";
import { z } from "zod";
import authConfig from "./auth.config";
import { prisma } from "./lib/prisma";
import { notifyDiscord } from "./lib/discord";
import { attachReferral } from "./lib/referrals";
import { syncDiscordRole } from "./lib/discord-roles";
import { shouldBlockOAuthLink } from "./lib/oauth-link-policy";
import { clientIp } from "./lib/client-ip";
import { clearAuthFailures, reserveAuthAttempt } from "./lib/auth-throttle";
import { checkSecondFactor } from "./lib/totp";
import { createUserSession, secondFactorAllowed, secondFactorFailed, secondFactorReset, touchUserSession } from "./lib/user-sessions";

class SuspendedError extends CredentialsSignin {
  code = "suspended";
}

/** Thrown instead of checking credentials once the IP or email has used up its 5 tries in 15 minutes. */
class RateLimitedError extends CredentialsSignin {
  code = "rate_limited";
}

const credentialsSchema = z.object({
  email: z.string().email().transform((v) => v.toLowerCase().trim()),
  password: z.string().min(1),
});

export const { handlers, auth, signIn, signOut, unstable_update } = NextAuth({
  ...authConfig,
  adapter: PrismaAdapter(prisma),
  providers: [
    ...authConfig.providers,
    Credentials({
      name: "Email",
      credentials: { email: { label: "Email" }, password: { label: "Password", type: "password" } },
      async authorize(raw, request) {
        // Every credential check (server action and /api/auth/callback/credentials alike) passes through this throttle.
        const email = String(raw?.email ?? "").trim().toLowerCase();
        const attempt = reserveAuthAttempt("login", { ip: clientIp(request?.headers) ?? "unknown", email });
        if (attempt.blocked) throw new RateLimitedError();
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
        if (!user?.passwordHash) return null;
        const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
        if (!valid) return null;
        attempt.release(); // right password: the booked failure is given back (suspended accounts are not failed logins)
        if (user.status === "SUSPENDED" || !user.isActive) throw new SuspendedError();
        clearAuthFailures("login", { email });
        return { id: user.id, email: user.email, name: user.name, image: user.image, role: user.role };
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    async signIn({ user, account }): Promise<boolean | string> {
      if (!user?.email) return false;
      const email = user.email.toLowerCase();
      const db = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true, status: true, isActive: true } });
      if (db?.status === "SUSPENDED" || db?.isActive === false) return "/login?error=suspended";
      // Never attach a brand-new OAuth identity to an ADMIN by email match alone; an admin who is already signed in may link manually.
      if (db && account && (account.type === "oauth" || account.type === "oidc")) {
        const existing = await prisma.account.findUnique({
          where: { provider_providerAccountId: { provider: account.provider, providerAccountId: account.providerAccountId } },
          select: { id: true },
        });
        if (!existing && db.role === "ADMIN") {
          // If the session can't be read, treat the request as signed out (fails closed: only blocks the admin link).
          const session = await auth().catch(() => null);
          // A session still waiting for its 2FA code is not proof of identity.
          const sessionUserId = session?.user && !session.user.mfaPending ? (session.user.id ?? null) : null;
          if (shouldBlockOAuthLink({ provider: account.provider, hasExistingAccount: false, targetRole: db.role, sessionUserId, targetUserId: db.id })) {
            return "/login?error=AdminLinkBlocked";
          }
        }
      }
      return true;
    },
    async jwt({ token, user, trigger, session }) {
      if (user) {
        token.sub = user.id;
        token.role = user.role ?? "USER";
        token.refreshedAt = Date.now();
        const db = user.id ? await prisma.user.findUnique({ where: { id: user.id }, select: { totpEnabled: true } }) : null;
        token.mfa = db?.totpEnabled ? "pending" : undefined;
        if (user.id) token.sid = await createUserSession(user.id);
        return token;
      }
      // Second step: the verify page calls unstable_update({ totpCode }) — the code is checked here, never trusted from the client.
      if (trigger === "update" && token.mfa === "pending" && token.sub) {
        const code = typeof (session as { totpCode?: unknown } | undefined)?.totpCode === "string" ? (session as { totpCode: string }).totpCode : "";
        if (code && secondFactorAllowed(token.sub)) {
          const u = await prisma.user.findUnique({ where: { id: token.sub }, select: { id: true, totpEnabled: true, totpSecret: true, totpBackupCodes: true } });
          if (u && (await checkSecondFactor(u, code))) {
            token.mfa = "ok";
            secondFactorReset(token.sub);
          } else secondFactorFailed(token.sub);
        }
        return token;
      }
      // Re-sync role/status and session revocation from the database at most once a minute (Node runtime only).
      if (token.sub && (!token.refreshedAt || Date.now() - token.refreshedAt > 60_000)) {
        const db = await prisma.user.findUnique({ where: { id: token.sub }, select: { role: true, status: true, isActive: true } });
        if (!db || db.status === "SUSPENDED" || !db.isActive) return null;
        if (token.sid && !(await touchUserSession(token.sid))) return null;
        token.role = db.role;
        token.refreshedAt = Date.now();
      }
      return token;
    },
  },
  events: {
    async createUser({ user }) {
      if (!user.id) return;
      await prisma.auditLog.create({ data: { actorId: user.id, action: "user.register", targetType: "user", targetId: user.id, details: { via: "oauth" } } });
      await attachReferral(user.id);
      void notifyDiscord("signup", "🆕 New signup", `${user.name ?? "A new user"} joined via OAuth`, [{ name: "Email", value: user.email ?? "-" }]);
    },
    async signIn({ user, account }) {
      if (user.id) await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }).catch(() => undefined);
      if (user.id && account?.provider === "discord") void syncDiscordRole(user.id);
    },
  },
});
