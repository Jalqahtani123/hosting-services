import { loginWithProvider } from "@/actions/auth";
import { oauthEnabled } from "@/auth.config";
import { getLocale, t } from "@/lib/i18n";

export async function OAuthButtons({ callbackUrl }: { callbackUrl: string }) {
  if (!oauthEnabled.google && !oauthEnabled.apple && !oauthEnabled.discord) return null;
  const lang = await getLocale();
  return (
    <div className="space-y-2">
      {oauthEnabled.google && (
        <form action={loginWithProvider}>
          <input type="hidden" name="provider" value="google" />
          <input type="hidden" name="callbackUrl" value={callbackUrl} />
          <button className="btn min-h-11 w-full border border-[#8e918f]/60 bg-[#131314]/80 text-[#e3e3e3] hover:bg-[#1f1f22]">
            <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7Z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9h-4v3.1A12 12 0 0 0 12 24Z"/><path fill="#FBBC05" d="M5.4 14.4a7.2 7.2 0 0 1 0-4.7V6.6h-4a12 12 0 0 0 0 10.8l4-3Z"/><path fill="#EA4335" d="M12 4.8c1.7 0 3.3.6 4.5 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8Z"/></svg>
            {t(lang, "auth.oauth.google")}
          </button>
        </form>
      )}
      {oauthEnabled.apple && (
        <form action={loginWithProvider}>
          <input type="hidden" name="provider" value="apple" />
          <input type="hidden" name="callbackUrl" value={callbackUrl} />
          <button className="btn min-h-11 w-full bg-bg-canvas text-text-primary ring-1 ring-text-primary/20 hover:bg-bg-inset">
            <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden><path d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9a4.8 4.8 0 0 0-3.8-2c-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9a5 5 0 0 0-4.2 2.6c-1.8 3.1-.5 7.7 1.3 10.2.8 1.2 1.8 2.6 3.1 2.6 1.2-.1 1.7-.8 3.2-.8s1.9.8 3.2.8c1.3 0 2.2-1.2 3-2.4a10 10 0 0 0 1.4-2.8 4.3 4.3 0 0 1-2.1-4.3ZM13.9 4.9a4.4 4.4 0 0 0 1-3.2 4.5 4.5 0 0 0-2.9 1.5 4.2 4.2 0 0 0-1.1 3.1c1.1.1 2.2-.5 3-1.4Z"/></svg>
            {t(lang, "auth.oauth.apple")}
          </button>
        </form>
      )}
      {oauthEnabled.discord && (
        <form action={loginWithProvider}>
          <input type="hidden" name="provider" value="discord" />
          <input type="hidden" name="callbackUrl" value={callbackUrl} />
          <button className="btn min-h-11 w-full bg-[#5865F2] text-text-primary hover:bg-[#4752c4]" data-testid="discord-login">
            <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden><path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.3 18.3 0 0 0-5.6 0L8.6 3a19.7 19.7 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18.1a19.9 19.9 0 0 0 6 3l1.3-2.1a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.8 19.8 0 0 0 6-3c.5-5.2-.8-9.7-3.6-13.7ZM8.3 15.3c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm7.4 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z"/></svg>
            {t(lang, "auth.oauth.discord")}
          </button>
        </form>
      )}
      <div className="flex items-center gap-3 py-2 text-xs text-text-secondary">
        <span className="h-px flex-1 bg-text-primary/10" /> {t(lang, "auth.orEmail")} <span className="h-px flex-1 bg-text-primary/10" />
      </div>
    </div>
  );
}
