import "./lib/auth-env"; // must run before NextAuth() reads AUTH_URL
import type { NextAuthConfig } from "next-auth";
import Google from "next-auth/providers/google";
import Apple from "next-auth/providers/apple";
import Discord from "next-auth/providers/discord";

/** Which OAuth providers are configured (shown as buttons on the login page). */
export const oauthEnabled = {
  google: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
  apple: !!(process.env.APPLE_ID && process.env.APPLE_SECRET),
  discord: !!(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET),
};

/**
 * Edge-safe Auth.js configuration (no Prisma / bcrypt) used by middleware.
 * The full config in src/auth.ts adds the database adapter and credentials provider.
 */
export default {
  trustHost: true,
  pages: { signIn: "/login", error: "/login" },
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 30 },
  providers: [
    ...(oauthEnabled.google
      ? [
          Google({
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
            allowDangerousEmailAccountLinking: true,
          }),
        ]
      : []),
    ...(oauthEnabled.apple
      ? [
          Apple({
            clientId: process.env.APPLE_ID,
            clientSecret: process.env.APPLE_SECRET,
            allowDangerousEmailAccountLinking: true,
          }),
        ]
      : []),
    ...(oauthEnabled.discord
      ? [
          Discord({
            clientId: process.env.DISCORD_CLIENT_ID,
            clientSecret: process.env.DISCORD_CLIENT_SECRET,
            // No email-based auto-linking: Discord only attaches to an account from a signed-in session (Account settings).
          }),
        ]
      : []),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.sub = user.id;
        token.role = user.role ?? "USER";
      }
      return token;
    },
    session({ session, token }) {
      if (token.sub) session.user.id = token.sub;
      session.user.role = token.role ?? "USER";
      session.user.mfaPending = token.mfa === "pending";
      if (token.sid) session.user.sid = token.sid;
      return session;
    },
  },
} satisfies NextAuthConfig;
