/* Production seed — idempotent, safe on every container start. See seed-core.ts for what it creates. */
import { PrismaClient } from "@prisma/client";
import { seedProduction } from "./seed-core";

const prisma = new PrismaClient();

seedProduction(prisma)
  .then(() => console.log("[seed] Done."))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
