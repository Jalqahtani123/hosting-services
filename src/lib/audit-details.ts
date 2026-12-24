/** One-line preview of an audit-log details blob: compact JSON cut to `max` characters (the full text sits in the expandable view). */
export function auditDetailsPreview(details: unknown, max = 80): string {
  const text = JSON.stringify(details) ?? "";
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
