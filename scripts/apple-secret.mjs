#!/usr/bin/env node
/**
 * Generates the APPLE_SECRET (a signed JWT) required by "Sign in with Apple".
 * Apple secrets expire after at most 6 months — re-run this and update the env var before then.
 *
 * Usage:
 *   node scripts/apple-secret.mjs --team TEAMID --key KEYID --client com.example.web --p8 ./AuthKey_KEYID.p8
 */
import { readFileSync } from "node:fs";
import { SignJWT, importPKCS8 } from "jose";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, arr) => (cur.startsWith("--") ? [...acc, [cur.slice(2), arr[i + 1]]] : acc), []),
);
const { team, key, client, p8 } = args;
if (!team || !key || !client || !p8) {
  console.error("Usage: node scripts/apple-secret.mjs --team TEAMID --key KEYID --client SERVICES_ID --p8 ./AuthKey.p8");
  process.exit(1);
}

const privateKey = await importPKCS8(readFileSync(p8, "utf8"), "ES256");
const now = Math.floor(Date.now() / 1000);
const jwt = await new SignJWT({})
  .setProtectedHeader({ alg: "ES256", kid: key })
  .setIssuer(team)
  .setIssuedAt(now)
  .setExpirationTime(now + 60 * 60 * 24 * 180) // 180 days (Apple maximum)
  .setAudience("https://appleid.apple.com")
  .setSubject(client)
  .sign(privateKey);

console.log(`APPLE_ID=${client}`);
console.log(`APPLE_SECRET=${jwt}`);
console.error(`\nExpires: ${new Date((now + 60 * 60 * 24 * 180) * 1000).toISOString()} — set a reminder to regenerate.`);
