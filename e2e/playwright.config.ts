import { defineConfig } from "@playwright/test";

/**
 * Browser tests against a running panel (production build with the demo seed):
 *   npm run build && SEED_DEMO=true npx prisma db seed
 *   PORT=3000 node .next/standalone/server.js        # listen on 3000, like inside the container
 *   npm run test:e2e
 */
export default defineConfig({
  testDir: ".",
  timeout: 240_000,
  workers: 1,
  reporter: [["list"]],
  use: { trace: "off", viewport: { width: 1440, height: 900 } },
  webServer: {
    command: "node host-proxy.mjs", // runs from this folder
    port: Number(process.env.E2E_PROXY_PORT || 8899),
    reuseExistingServer: true,
  },
});
