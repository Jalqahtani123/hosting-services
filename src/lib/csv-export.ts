/** CSV writing (RFC 4180) with Excel-friendly BOM. Pure → unit-testable. */

const NEEDS_QUOTE = /[",\r\n]/;

/** Spreadsheet formula-injection guard: cells starting with = + - @ tab or CR are prefixed with an apostrophe (numbers stay numeric). */
export function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return "";
  let s = value instanceof Date ? value.toISOString() : typeof value === "number" || typeof value === "boolean" ? String(value) : String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return NEEDS_QUOTE.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvRow(cells: unknown[]): string {
  return cells.map(csvEscape).join(",");
}

export const CSV_BOM = "﻿";

/** Header + rows joined with CRLF, prefixed with a UTF-8 BOM so Excel detects the encoding. */
export function toCsv(headers: string[], rows: unknown[][], opts: { bom?: boolean } = {}): string {
  const body = [csvRow(headers), ...rows.map(csvRow)].join("\r\n") + "\r\n";
  return (opts.bom === false ? "" : CSV_BOM) + body;
}

/** Minor units → "12.50" (plain decimal, no currency symbol, for spreadsheets). */
export function minorToDecimal(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(Math.round(minor));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

export function csvResponseHeaders(filename: string): Record<string, string> {
  return {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${filename.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
    "Cache-Control": "no-store",
  };
}
