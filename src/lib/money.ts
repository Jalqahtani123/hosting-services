/** Money helpers. All amounts are integer minor units (1 QAR = 100 dirhams). */

export const CURRENCIES = ["QAR", "USD", "EUR"] as const;
export type Currency = (typeof CURRENCIES)[number];

export function toMinor(major: number): number {
  return Math.round(major * 100);
}

export function toMajor(minor: number): number {
  return minor / 100;
}

export function formatMoney(minor: number, currency: string = "QAR"): string {
  const major = minor / 100;
  const hasFraction = Math.round(minor) % 100 !== 0;
  const formatted = major.toLocaleString("en-US", {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  });
  switch (currency) {
    case "USD":
      return `$${formatted}`;
    case "EUR":
      return `€${formatted}`;
    default:
      return `${formatted} ${currency}`;
  }
}
