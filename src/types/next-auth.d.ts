import type { Role } from "@prisma/client";
import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface User {
    role?: Role;
  }
  interface Session {
    user: { id: string; role: Role; mfaPending?: boolean; sid?: string } & DefaultSession["user"];
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    role?: Role;
    refreshedAt?: number;
    /** UserSession row id (revocable sessions) */
    sid?: string;
    /** "pending" until the TOTP / backup code step is passed */
    mfa?: "pending" | "ok";
  }
}
