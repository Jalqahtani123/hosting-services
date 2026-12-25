import { Fragment, type ReactNode } from "react";
import { PolicyPage, PolicySection } from "@/components/policy-page";
import { LEGAL_PAGES, LEGAL_PROOF_KEYS } from "@/lib/legal-structure";
import { translate, type Lang } from "@/lib/i18n-dict";
import { richOf } from "@/lib/rich";

const REFUNDS = "\u0001R\u0001";
const DISCORD = "\u0001D\u0001";
const linkClass = "text-accent-fg hover:underline";

/** One legal page rendered from its dictionary keys in the visitor's language. */
export function LegalBody({ page, lang, name, currency, min, discordUrl }: { page: keyof typeof LEGAL_PAGES; lang: Lang; name: string; currency: string; min?: string; discordUrl?: string | null }) {
  const def = LEGAL_PAGES[page];
  const t = (key: string, vars: Record<string, string | number> = {}) => translate(lang, key, vars);
  const line = (key: string): ReactNode =>
    t(key, { name, currency, min: min ?? "", refundsLink: REFUNDS, discordSuffix: DISCORD })
      .split(/(\u0001[RD]\u0001)/)
      .map((seg, i) => {
        if (seg === REFUNDS) return <a key={i} href="/refunds" className={linkClass}>{t("legal.refundsLink")}</a>;
        if (seg === DISCORD)
          return discordUrl ? (
            <Fragment key={i}>{t("legal.discordPre")}<a href={discordUrl} className={linkClass} target="_blank" rel="noreferrer">{t("legal.discord")}</a></Fragment>
          ) : null;
        return <Fragment key={i}>{richOf(seg)}</Fragment>;
      });
  return (
    <PolicyPage title={t(def.title)} lang={lang}>
      <p>{line(def.intro)}</p>
      {def.sections.map((s) => (
        <PolicySection key={s.title} title={t(s.title)}>
          {s.blocks.map((b, i) =>
            "p" in b ? (
              <p key={i}>{line(b.p)}</p>
            ) : "ul" in b ? (
              <ul key={i}>{b.ul.map((k) => <li key={k}>{line(k)}</li>)}</ul>
            ) : (
              <ol key={i} className="list-decimal space-y-1.5 ps-5">{LEGAL_PROOF_KEYS.map((k) => <li key={k}>{t(k)}</li>)}</ol>
            ),
          )}
        </PolicySection>
      ))}
    </PolicyPage>
  );
}
