import { ruleByName, ruleFamilyFor, ruleNames, validateRuleValue } from "../gamerules";

/** A game rule responder shaped like RCON output: only the name family of the server version exists, the other one is an unknown command. */
export function mockGamerule(rules: Map<string, boolean | number>, version: string, command: string): string {
  const [, name, value] = command.split(/\s+/);
  const rule = name ? ruleByName(name) : null;
  const family = ruleFamilyFor(version);
  const known = rule && !(rule.legacyOnly && family === "modern") && ruleNames(rule, family)[0] === name;
  if (!rule || !known) return `Unknown or incomplete command, see below for error\ngamerule ${name ?? ""}<--[HERE]`;
  if (value === undefined) return `Gamerule ${name} is currently set to: ${rules.get(rule.id) ?? rule.default}`;
  const v = validateRuleValue(rule.type, value);
  if (!v.ok) return `Incorrect argument for command\ngamerule ${name} ${value}<--[HERE]`;
  rules.set(rule.id, v.value);
  return `Gamerule ${name} is now set to: ${v.value}`;
}
