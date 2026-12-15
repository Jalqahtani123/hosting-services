/* Production seed — idempotent, safe on every container start. See seed-core.ts for what it creates.
 * Demo Mode (DEMO_MODE=true, SEED_DEMO alias, or test keys) adds tagged starter plans when none exist;
 * an explicit DEMO_MODE=false (or the Admin button) removes only the tagged demo plans. */
import { PrismaClient } from "@prisma/client";
import { seedProduction } from "./seed-core";
import { cleanupDemo, seedDemo } from "../src/lib/demo-mode";
import { demoModeFlag, isDemoActive } from "../src/lib/sandbox-mode";

const prisma = new PrismaClient();

async function main() {
  await seedProduction(prisma);
  const settings = await prisma.siteSettings.findUnique({ where: { id: "default" }, select: { demoDisabled: true } });
  const disabled = settings?.demoDisabled ?? false;
  if (isDemoActive(process.env, disabled)) await seedDemo(prisma);
  else if (disabled || demoModeFlag(process.env) === false) await cleanupDemo(prisma);
}

main()
  .then(() => console.log("[seed] Done."))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
