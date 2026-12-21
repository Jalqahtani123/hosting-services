import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

/** Runs a wallet transaction at SERIALIZABLE isolation and retries a few times when Postgres aborts it for a conflict (P2034). */
export async function serializableTx<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>, attempts = 4): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (e) {
      const conflict = e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2034";
      if (!conflict || i >= attempts) throw e;
    }
  }
}
