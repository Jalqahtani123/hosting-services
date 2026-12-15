import { defineConfig, devices } from "@playwright/test";

/**
 * Browser tests against a running panel (production build with the demo seed):
 *   npm run build && SEED_DEMO=true npx prisma db seed
 *   PORT=3000 node .next/standalone/server.js        # listen on 3000, like inside the container
 *   npm run test:e2e
 *
 * QA specs (e2e/qa-*.spec.ts) need the fake Docker / Cloudflare / SMTP / Discord / Stripe / SkipCash harness and run in two
 * viewports. scripts/qa-run.sh starts everything and sets QA_HARNESS=1:
 *   npx next build && scripts/qa-run.sh
 */
const qa = process.env.QA_HARNESS === "1";
const QA_MATCH = /qa-.*\.spec\.ts$/;

export default defineConfig({
  testDir: ".",
  timeout: 240_000,
  workers: 1,
  reporter: [["list"]],
  use: { trace: "off", viewport: { width: 1440, height: 900 } },
  projects: [
    { name: "default", testIgnore: QA_MATCH },
    ...(qa
      ? [
          { name: "desktop", testMatch: QA_MATCH, use: { viewport: { width: 1440, height: 900 } } },
          {
            name: "mobile",
            testMatch: QA_MATCH,
            // Chromium emulating a phone (WebKit is not installed): 390x844 @3x, touch, mobile viewport meta handling.
            use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
          },
        ]
      : []),
  ],
  webServer: {
    command: "node host-proxy.mjs", // runs from this folder
    port: Number(process.env.E2E_PROXY_PORT || 8899),
    reuseExistingServer: true,
  },
});
