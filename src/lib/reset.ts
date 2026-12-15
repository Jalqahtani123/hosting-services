import "server-only";
import crypto from "node:crypto";
import { prisma } from "./prisma";
import { linkBase } from "./request-origin";

export function hashToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/** Creates a single-use password reset token (valid 1 hour) and returns the link. */
export async function createResetLink(userId: string): Promise<string> {
  const token = crypto.randomBytes(32).toString("base64url");
  await prisma.passwordResetToken.create({
    data: { userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60 * 60 * 1000) },
  });
  return `${await linkBase()}/reset-password?token=${token}`;
}
