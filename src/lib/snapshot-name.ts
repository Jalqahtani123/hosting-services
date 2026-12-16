/** Name of the quick backup taken from the file editor: "Before edit 17:05" (Qatar time, like the console). */
export function snapshotName(now: Date = new Date()): string {
  const t = new Date(now.getTime() + 3 * 3600_000);
  return `Before edit ${t.toISOString().slice(11, 16)}`;
}
