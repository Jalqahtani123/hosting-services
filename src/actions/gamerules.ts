"use server";

import { requireUser } from "@/lib/session";
import { assertServerPerm } from "@/lib/access";
import { sendCommand } from "@/lib/servers";
import { logActivity } from "@/lib/activity";
import { isProxy } from "@/lib/minecraft";
import { allowHit } from "@/lib/rate-limit";
import { GAMERULE_ERR, answerQuery, buildQueryCommand, buildSetCommand, confirmSet, ruleByName, type RuleAnswer } from "@/lib/gamerules";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

/** Loads the server for a game rule command and refuses everything that cannot take one (needs the console permission). */
async function gameRuleServer(serverId: string): Promise<{ error: string } | { error?: undefined; user: { id: string } }> {
  const user = await requireUser();
  const { server } = await assertServerPerm(serverId, user, "console");
  if (server.edition === "BEDROCK" || isProxy(server.software)) return { error: "Game rules are only available for Java game servers" };
  if (server.status !== "RUNNING") return { error: "Game rules can only be changed while the server is running" };
  return { user };
}

/**
 * Sends `gamerule <name>` and answers from the command's own output. When the runtime cannot return output the answer is
 * `{ kind: "log" }` and the browser reads the console log instead. Only catalogue rule names are accepted.
 */
export async function queryGameRule(serverId: string, name: string): Promise<ActionResult<RuleAnswer>> {
  return safe(async () => {
    const g = await gameRuleServer(serverId);
    if (g.error !== undefined) return fail(g.error);
    const command = buildQueryCommand(name);
    const rule = ruleByName(name);
    if (!command || !rule) return fail("Unknown game rule");
    if (!allowHit(`gamerule-read:${g.user.id}:${serverId}`, 120, 60_000)) return fail("Too many requests, try again in a minute.");
    return ok(answerQuery(rule, name, await sendCommand(serverId, command)));
  });
}

/**
 * Sends `gamerule <name> <value>` for a catalogue rule and a valid value. Success is reported only when the
 * server's own reply says it is now set to the value we sent; any other reply is an error (an unconfirmed attempt is still logged as such). A runtime that
 * returns no output cannot confirm: the attempt is logged as "sent" and the browser verifies with a read-back.
 */
export async function setGameRule(serverId: string, name: string, value: boolean | number): Promise<ActionResult<RuleAnswer>> {
  return safe(async () => {
    const g = await gameRuleServer(serverId);
    if (g.error !== undefined) return fail(g.error);
    const built = buildSetCommand(name, value);
    if (!built.ok) return fail(built.reason === "unknownRule" ? "Unknown game rule" : GAMERULE_ERR.rejected);
    if (!allowHit(`gamerule-set:${g.user.id}:${serverId}`, 30, 60_000)) return fail("Too many requests, try again in a minute.");
    const outcome = confirmSet(built.rule, name, built.value, await sendCommand(serverId, built.command));
    // The command was delivered: unless the server proved nothing applied (unknown rule, rejected value), the change is recorded,
    // marked unconfirmed when the reply was empty, garbled or showed another value, because it may still have taken effect.
    if (outcome.ok) await logActivity(serverId, g.user.id, "gamerule.set", `${name}=${built.value}${outcome.confirmed ? "" : " (sent)"}`);
    else if (outcome.error === GAMERULE_ERR.noConfirm || outcome.error === GAMERULE_ERR.mismatch) await logActivity(serverId, g.user.id, "gamerule.set", `${name}=${built.value} (unconfirmed)`);
    if (!outcome.ok) return fail(outcome.error);
    return ok<RuleAnswer>(outcome.confirmed ? { kind: "value", value: built.value } : { kind: "log" });
  });
}
