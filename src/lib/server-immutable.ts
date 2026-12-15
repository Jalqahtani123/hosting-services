/**
 * Identity guard for Server rows (pure, unit-tested). A server's name, slug, folder and container name are permanent
 * after checkout. The database enforces the same rule with the "Server_identity_guard" trigger; this is the
 * application-side check that turns a violation into a friendly refusal before a query is sent.
 */
export const IMMUTABLE_SERVER_FIELDS = ["name", "slug"] as const;

export const SERVER_NAME_LOCKED_MESSAGE = "A server's name is permanent after it is created — it also names its folder. You can still change the MOTD in server.properties.";

/** Throws when an update payload tries to change a permanent identity field. Unchanged values are tolerated. */
export function assertServerUpdateAllowed(data: Record<string, unknown>, current?: { name?: string | null; slug?: string | null }): void {
  for (const field of IMMUTABLE_SERVER_FIELDS) {
    if (!(field in data) || data[field] === undefined) continue;
    if (current && data[field] === current[field]) continue;
    throw new Error(SERVER_NAME_LOCKED_MESSAGE);
  }
}

/** Removes identity fields from an update payload (for forms that still submit the name). */
export function withoutIdentityFields<T extends Record<string, unknown>>(data: T): Omit<T, "name" | "slug"> {
  const { name: _name, slug: _slug, ...rest } = data;
  void _name;
  void _slug;
  return rest;
}
