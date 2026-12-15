/**
 * Identifiers of the old demo / test fixtures. Production never seeds these; the Admin's
 * "Purge demo / test data" tool removes any that an older version left behind.
 */
export const DEMO_EMAILS = ["player@example.com", "staff@example.com"] as const;
export const DEMO_SERVER_NAMES = ["Legacy Factions (external)", "Lobby Proxy", "DriftPVP Practice"] as const;
export const DEMO_NODE_NAMES = ["Lusail Pterodactyl"] as const;
export const DEMO_PROMO_CODES = ["LAUNCH20", "WELCOME10"] as const;
export const PURGE_CONFIRMATION = "PURGE";
