/** One-line preview of an audit-log details blob: compact JSON without empty (null) fields, cut to `max` characters (the full text sits in the expandable view). Nothing to show gives an em dash. */
export function auditDetailsPreview(details: unknown, max = 80): string {
  const text = JSON.stringify(details, (_k, v) => (v === null ? undefined : v)) ?? "";
  if (text === "" || text === "{}" || text === "[]") return "—";
  const chars = Array.from(text); // code points, so an emoji is never cut in half
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : text;
}
