import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DICT, translate } from "@/lib/i18n-dict";
import { APP_AUTH_DICT } from "@/lib/i18n-app-auth";
import { localizeMessage } from "@/lib/error-i18n";
import { langFromCookie } from "@/lib/cookie-lang";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const ARABIC = /[\u0600-\u06FF]/;
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

const AUTH_FILES = [
  "src/components/auth-forms.tsx", "src/components/oauth-buttons.tsx", "src/app/(auth)/layout.tsx", "src/app/(auth)/login/page.tsx", "src/app/(auth)/register/page.tsx",
  "src/app/(auth)/forgot-password/page.tsx", "src/app/(auth)/reset-password/page.tsx", "src/app/(auth)/verify-2fa/page.tsx", "src/app/not-found.tsx", "src/app/error.tsx",
];

function stripComments(src: string) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
}

describe("auth dictionary", () => {
  it("every key has English, Arabic and the same placeholders", () => {
    for (const [k, e] of Object.entries(APP_AUTH_DICT)) {
      expect(e.en.length, k).toBeGreaterThan(0);
      expect(e.ar, k).toMatch(ARABIC);
      expect(vars(e.ar), k).toEqual(vars(e.en));
      expect(DICT[k], k).toBe(e);
    }
  });
  it("does not collide with another dictionary", () => {
    const src = read("src/lib/i18n-dict.ts");
    expect(src).toContain("...APP_AUTH_DICT,");
    for (const k of Object.keys(APP_AUTH_DICT)) expect(src.includes(`"${k}":`), k).toBe(false);
  });
  it("the client safety net translates the server action messages", () => {
    expect(localizeMessage("ar", "Invalid email or password.")).toBe(translate("ar", "err.auth.invalid"));
    expect(localizeMessage("ar", "Passwords do not match.")).toMatch(ARABIC);
    expect(localizeMessage("en", "Invalid email or password.")).toBe("Invalid email or password.");
  });
});

describe("auth pages follow the language cookie", () => {
  it("layout: cookie-driven dir and lang, language switch mounted, one main", () => {
    const s = read("src/app/(auth)/layout.tsx");
    expect(s).toContain("getLocale()");
    expect(s).toContain("<I18nProvider lang={lang}>");
    expect(s).toContain('dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} data-lang={lang}');
    expect(s).toContain("<LangSwitch lang={lang}");
    expect(s).toContain("data-storefront");
    expect(s.match(/<main\b/g)?.length).toBe(1);
    expect(s).not.toMatch(/dir="ltr"|lang="en"/);
  });
  it("404, error and global-error are bilingual", () => {
    expect(read("src/app/not-found.tsx")).toContain("getLocale()");
    expect(read("src/app/error.tsx")).toContain("useT()");
    const g = read("src/app/global-error.tsx");
    expect(g).toMatch(/<html lang=\{lang\} dir=\{lang === "ar" \? "rtl" : "ltr"\}>[\s\S]*<body[\s\S]*<main[\s\S]*<h1[\s\S]*<\/main>[\s\S]*<\/body>[\s\S]*<\/html>/);
    expect(g).toContain("langFromCookie(document.cookie)");
    expect(g).toMatch(/\{error\.digest && <p/);
    for (const k of ["auth.error.title", "auth.error.retry", "auth.error.ref"]) expect(g).toContain(k);
  });
  it("neither error page ever renders the raw error message", () => {
    for (const f of ["src/app/error.tsx", "src/app/global-error.tsx"]) expect(read(f), f).not.toContain("error.message");
  });
  it("langFromCookie reads the lang cookie", () => {
    expect(langFromCookie("lang=ar")).toBe("ar");
    expect(langFromCookie("a=1; lang=ar; b=2")).toBe("ar");
    expect(langFromCookie("lang=en")).toBe("en");
    expect(langFromCookie("xlang=ar")).toBe("en");
    expect(langFromCookie("")).toBe("en");
  });
  it("form errors are announced and email / code inputs stay left-to-right", () => {
    const s = read("src/components/auth-forms.tsx");
    expect(s).toContain('role="alert"');
    expect(s).toContain("localizeMessage(lang, state.error)");
    expect(s.match(/type="email"/g)?.length).toBe(3);
    expect(s.match(/dir="ltr" name="email"/g)?.length).toBe(3);
    expect(s).toMatch(/dir="ltr" name="code"/);
    for (const n of ["password", "confirm", "discord"]) expect(s).toContain(`text-start" dir="ltr" name="${n}"`);
  });
  it("uses logical classes only", () => {
    for (const f of [...AUTH_FILES, "src/app/global-error.tsx"]) expect(read(f), f).not.toMatch(/\b(?:sm:|md:|lg:)?(?:ml|mr|pl|pr|left|right)-[\w[]|text-(?:left|right)\b/);
  });
  it("has no hardcoded English left in the translated files", () => {
    const left: string[] = [];
    for (const f of AUTH_FILES) {
      const src = stripComments(read(f));
      for (const m of src.matchAll(/>\s*([A-Za-z][^<>{}=;]*?)\s*</g)) {
        const t = m[1];
        if (/[A-Za-z]{3}/.test(t) && /^[A-Z]/.test(t) && (t.includes(" ") || t.length > 3)) left.push(`${f}: text "${t}"`);
      }
      for (const m of src.matchAll(/\b(?:placeholder|title|aria-label|alt)="([A-Za-z][^"]*)"/g)) left.push(`${f}: attribute "${m[1]}"`);
    }
    expect(left).toEqual([]);
  });
  it("action messages no longer carry raw English literals", () => {
    const auth = read("src/actions/auth.ts");
    const sec = read("src/actions/security.ts").slice(0, read("src/actions/security.ts").indexOf("cancelSecondFactor"));
    for (const lit of ["Invalid email or password.", "Passwords do not match.", "This reset link is invalid or has expired.", "Account created, please sign in."]) expect(auth).not.toContain(`"${lit}"`);
    expect(sec).not.toContain("Enter the 6-digit code");
  });
});
