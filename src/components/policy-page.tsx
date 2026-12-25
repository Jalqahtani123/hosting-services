import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import { translate, type Lang } from "@/lib/i18n-dict";

export const POLICY_UPDATED = "15 December 2026";

export function PolicyPage({ title, children, lang = "en" }: { title: string; children: ReactNode; lang?: Lang }) {
  return (
    <article className="mx-auto max-w-3xl px-4 py-10 sm:px-6" data-testid="policy-page">
      <h1 className="display text-2xl sm:text-3xl">{title}</h1>
      <p className="mt-1 text-sm text-text-secondary">{translate(lang, "legal.updated", { date: translate(lang, "legal.date") })}</p>
      <div className="mt-8 space-y-8 text-[15px] leading-relaxed text-text-secondary">{children}</div>
      {lang === "ar" && <p className="mt-10 border-t border-border-subtle pt-4 text-xs text-text-muted" data-testid="legal-ar-note">{translate(lang, "legal.disclaimer")}</p>}
    </article>
  );
}

export function PolicySection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-lg font-semibold text-text-primary">{title}</h2>
      <div className="space-y-3 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:ps-5">{children}</div>
    </section>
  );
}

/** One line under checkout buttons and top-up forms. `lang` translates the sentence and link labels (default English). */
export function PolicyNotice({ className, lang = "en" }: { className?: string; lang?: Lang }) {
  const link = "text-text-secondary underline underline-offset-2 hover:text-text-primary";
  const parts: Record<string, ReactNode> = {
    terms: <Link href="/terms" target="_blank" rel="noopener noreferrer" className={link}>{translate(lang, "policy.terms")}</Link>,
    privacy: <Link href="/privacy" target="_blank" rel="noopener noreferrer" className={link}>{translate(lang, "policy.privacy")}</Link>,
    refunds: <Link href="/refunds" target="_blank" rel="noopener noreferrer" className={link}>{translate(lang, "policy.refunds")}</Link>,
  };
  return (
    <p className={className ?? "text-xs text-text-secondary"} data-testid="policy-notice">
      {translate(lang, "policy.notice").split(/(\{terms\}|\{privacy\}|\{refunds\})/).map((seg, i) => (seg.startsWith("{") ? <Fragment key={i}>{parts[seg.slice(1, -1)]}</Fragment> : seg))}
    </p>
  );
}
