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
import { checkSecondFactor } from "./lib/totp";
import { createUserSession, secondFactorAllowed, secondFactorFailed, secondFactorReset, touchUserSession } from "./lib/user-sessions";

class SuspendedError extends CredentialsSignin {
  code = "suspended";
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
      async authorize(raw) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
        if (!user?.passwordHash) return null;
        const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
        if (!valid) return null;
        if (user.status === "SUSPENDED" || !user.isActive) throw new SuspendedError();
        return { id: user.id, email: user.email, name: user.name, image: user.image, role: user.role };
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    async signIn({ user }) {
      if (!user?.email) return false;
      const db = await prisma.user.findUnique({ where: { email: user.email.toLowerCase() }, select: { status: true, isActive: true } });
      if (db?.status === "SUSPENDED" || db?.isActive === false) return "/login?error=suspended";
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
      void notifyDiscord("signup", "🆕 New signup", `${user.name ?? "A new user"} joined via OAuth`, [{ name: "Email", value: user.email ?? "—" }]);
    },
    async signIn({ user, account }) {
      if (user.id) await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }).catch(() => undefined);
      if (user.id && account?.provider === "discord") void syncDiscordRole(user.id);
    },
  },
});
