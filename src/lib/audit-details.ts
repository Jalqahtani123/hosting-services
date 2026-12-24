/** One-line preview of an audit-log details blob: compact JSON cut to `max` characters (the full text sits in the expandable view). */
export function auditDetailsPreview(details: unknown, max = 80): string {
  const text = JSON.stringify(details) ?? "";
  const chars = Array.from(text); // code points, so an emoji is never cut in half
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : text;
}
