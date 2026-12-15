/** Pure policy for automatically linking an OAuth login to an existing account (unit-tested). */

export type OAuthLinkInput = {
  provider: string;
  /** An Account row already exists for (provider, providerAccountId). */
  hasExistingAccount: boolean;
  /** Role of the existing user the OAuth email belongs to; null when the email is not registered. */
  targetRole: string | null;
  /** Id of the currently signed-in user (null when signed out or the session is still awaiting 2FA). */
  sessionUserId: string | null;
  /** Id of the existing user the OAuth email belongs to. */
  targetUserId: string | null;
};

/**
 * True when the login must be rejected: it would silently attach a new OAuth identity to an ADMIN
 * account by e-mail match alone. An admin who is already signed in may still link manually.
 * Discord is not special-cased here — it has no email auto-linking at all (see auth.config.ts).
 */
export function shouldBlockOAuthLink(input: OAuthLinkInput): boolean {
  if (input.hasExistingAccount) return false;
  if (input.targetRole !== "ADMIN") return false;
  return !input.sessionUserId || input.sessionUserId !== input.targetUserId;
}
