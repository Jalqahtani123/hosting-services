/** Whether the Crafty monitor tab belongs in the admin sidebar (pure, unit-tested). Docker deployments never show it. */
export function showCraftyTab(mode: string | undefined, craftyConfigured: boolean): boolean {
  const m = (mode || "docker").toLowerCase();
  if (m === "crafty") return true;
  if (m === "docker") return false;
  return craftyConfigured;
}
