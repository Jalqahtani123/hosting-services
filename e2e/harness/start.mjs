// Starts every fake service of the QA harness, prints (and writes) the env block the app needs, and runs until SIGTERM.
//   node e2e/harness/start.mjs [--out <path>] [--tmp <dir>] [--app-port 3081]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startFakeDocker } from "./fake-docker.mjs";
import { startFakeCloudflare } from "./fake-cloudflare.mjs";
import { startFakeSmtp } from "./fake-smtp.mjs";
import { startFakeDiscord } from "./fake-discord.mjs";
import { startFakeStripe } from "./fake-stripe.mjs";
import { startFakeSkipCash } from "./fake-skipcash.mjs";

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};

export const PORTS = { docker: 23750, cloudflare: 18787, smtp: 12525, smtpHttp: 12526, discord: 18788, stripe: 18789, skipcash: 18790 };

const appPort = arg("app-port", process.env.E2E_APP_PORT || "3081");
const tmp = path.resolve(arg("tmp", fs.mkdtempSync(path.join(os.tmpdir(), "driftpvp-qa-"))));
fs.mkdirSync(tmp, { recursive: true });
const envFile = path.resolve(arg("out", path.join(tmp, "qa.env")));

const env = {
  PROVISIONER_MODE: "docker",
  DOCKER_HOST: `tcp://127.0.0.1:${PORTS.docker}`,
  SERVERS_DATA_DIR: path.join(tmp, "driftpvp-servers"),
  BACKUPS_DATA_DIR: path.join(tmp, "backups"),
  UPLOADS_DATA_DIR: path.join(tmp, "uploads"),
  CLOUDFLARE_API_TOKEN: "test",
  CLOUDFLARE_ZONE_ID: "testzone",
  CLOUDFLARE_API_BASE: `http://127.0.0.1:${PORTS.cloudflare}`,
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: String(PORTS.smtp),
  SMTP_SECURE: "false",
  SMTP_FROM: "DriftPVP Hosting <noreply@driftpvp.test>",
  DISCORD_BOT_TOKEN: "test",
  DISCORD_API_BASE: `http://127.0.0.1:${PORTS.discord}`,
  STRIPE_SECRET_KEY: "sk_test_fake",
  STRIPE_WEBHOOK_SECRET: "whsec_test",
  STRIPE_API_BASE: `http://127.0.0.1:${PORTS.stripe}`,
  SKIPCASH_CLIENT_ID: "client_test",
  SKIPCASH_KEY_ID: "key_test",
  SKIPCASH_KEY_SECRET: "skipcash_key_secret_test",
  SKIPCASH_WEBHOOK_SECRET: "skipcash_webhook_test",
  SKIPCASH_API_URL: `http://127.0.0.1:${PORTS.skipcash}`,
  PUBLIC_IP: "130.94.60.160",
  DOMAIN_SUFFIX: "driftpvp.fun",
  AUTH_URL: `http://localhost:${appPort}`,
  AUTH_TRUST_HOST: "true",
  // The sandbox cannot reach 130.94.60.160: the Test-connection probe dials loopback and reads DNS from the fake Cloudflare.
  PROBE_TARGET_HOST: "127.0.0.1",
  DISABLE_SCHEDULER: "true",
  QA_REAL_NODE: "1",
  // used by the specs
  QA_SMTP_HTTP: `http://127.0.0.1:${PORTS.smtpHttp}`,
  QA_DOCKER_URL: `http://127.0.0.1:${PORTS.docker}`,
  QA_CLOUDFLARE_URL: `http://127.0.0.1:${PORTS.cloudflare}`,
  QA_DISCORD_URL: `http://127.0.0.1:${PORTS.discord}`,
  E2E_BASE_URL: `http://localhost:${appPort}`,
  E2E_APP_PORT: appPort,
};

const services = await Promise.all([
  startFakeDocker({ port: PORTS.docker }),
  startFakeCloudflare({ port: PORTS.cloudflare }),
  startFakeSmtp({ port: PORTS.smtp, httpPort: PORTS.smtpHttp }),
  startFakeDiscord({ port: PORTS.discord }),
  startFakeStripe({ port: PORTS.stripe }),
  startFakeSkipCash({ port: PORTS.skipcash }),
]);

fs.mkdirSync(env.SERVERS_DATA_DIR, { recursive: true });
const block = Object.entries(env).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join("\n");
fs.writeFileSync(envFile, block + "\n");
console.log(`# harness env (also written to ${envFile})\n${block}\n[harness] ready`);

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  await Promise.allSettled(services.map((s) => s.close()));
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
