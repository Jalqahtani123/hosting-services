import { maskEmailForStaff, maskWalletForStaff, type StaffPermissionSet } from "./rbac-types";
import { normalizeServerAccess, type StaffServerAccess } from "./staff-server-access";

/** Pure DTO builders for the admin Users screens. Masking happens HERE, before data reaches React props. */

const SPEND_TYPES = ["SERVER_PURCHASE", "RENEWAL", "UPGRADE"];

/** Customer lifetime value: the sum of negative wallet transactions of purchase-like types (minor units, positive). */
export function totalSpent(txs: { type: string; amount: number }[]): number {
  return txs.reduce((sum, t) => (SPEND_TYPES.includes(t.type) && t.amount < 0 ? sum - t.amount : sum), 0);
}

export type UserRowSource = {
  id: string; name: string | null; email: string; role: string; status: string; walletBalance: number;
  isActive: boolean; staffTitle: string | null; servers: number; providers: string[]; createdAt: Date | string; totalSpent: number;
};

export type UserRowDTO = {
  id: string; name: string | null; email: string; role: string; status: string; isActive: boolean; staffTitle: string | null;
  /** null = hidden by Admin */
  walletBalance: number | null; totalSpent: number | null; servers: number; providers: string[]; createdAt: string; isRoot: boolean;
};

export function buildUserRow(u: UserRowSource, perms: StaffPermissionSet, isAdmin: boolean, rootId: string | null): UserRowDTO {
  const viewerPerms = perms;
  return {
    id: u.id,
    name: u.name,
    email: isAdmin ? u.email : maskEmailForStaff(u.email, viewerPerms),
    role: u.role,
    status: u.status,
    isActive: u.isActive,
    staffTitle: u.staffTitle,
    walletBalance: maskWalletForStaff(u.walletBalance, viewerPerms),
    totalSpent: maskWalletForStaff(u.totalSpent, viewerPerms),
    servers: u.servers,
    providers: u.providers,
    createdAt: typeof u.createdAt === "string" ? u.createdAt : u.createdAt.toISOString(),
    isRoot: u.id === rootId,
  };
}

export type UserDetailSource = {
  id: string; name: string | null; email: string; image: string | null; role: string; status: string; isActive: boolean;
  staffTitle: string | null; staffPermissions: unknown; serverAccessMode?: string; allowedServerIds?: string[]; walletBalance: number; maxOrderAmount: number | null; maxWalletCap: number | null;
  discordUsername: string | null; providers: string[]; hasPassword: boolean; totpEnabled: boolean; activeSessions: number;
  createdAt: Date; lastLoginAt: Date | null; totalSpent: number;
  servers: { id: string; name: string; status: string; ramGb: number }[];
  transactions: { id: string; type: string; amount: number; balanceAfter: number; note: string | null; createdAt: Date; actor: string | null }[];
};

export type UserDetailDTO = {
  id: string; name: string | null; email: string; image: string | null; role: string; status: string; isActive: boolean; staffTitle: string | null;
  isRoot: boolean;
  /** Only ever populated for ADMIN viewers. */
  staffPermissions: unknown | null;
  /** ADMIN viewers only */
  serverAccess: StaffServerAccess | null;
  walletBalance: number | null; totalSpent: number | null;
  maxOrderAmount: number | null; maxWalletCap: number | null;
  discordUsername: string | null; providers: string[]; hasPassword: boolean; totpEnabled: boolean; activeSessions: number;
  createdAt: string; lastLoginAt: string | null;
  servers: { id: string; name: string; status: string; ramGb: number }[];
  transactions: { id: string; type: string; amount: number | null; balanceAfter: number | null; note: string | null; createdAt: string; actor: string | null }[];
};

export function buildUserDetail(u: UserDetailSource, perms: StaffPermissionSet, isAdmin: boolean, rootId: string | null): UserDetailDTO {
  const walletVisible = perms.canViewWalletBalances;
  return {
    id: u.id,
    name: u.name,
    email: isAdmin ? u.email : maskEmailForStaff(u.email, perms),
    image: u.image,
    role: u.role,
    status: u.status,
    isActive: u.isActive,
    staffTitle: u.staffTitle,
    isRoot: u.id === rootId,
    staffPermissions: isAdmin ? u.staffPermissions ?? null : null,
    serverAccess: isAdmin ? normalizeServerAccess({ serverAccessMode: u.serverAccessMode, allowedServerIds: u.allowedServerIds }) : null,
    walletBalance: maskWalletForStaff(u.walletBalance, perms),
    totalSpent: maskWalletForStaff(u.totalSpent, perms),
    maxOrderAmount: isAdmin ? u.maxOrderAmount : null,
    maxWalletCap: isAdmin ? u.maxWalletCap : null,
    // Staff never see the customer's Discord handle or sign-in internals beyond what they need to help.
    discordUsername: u.discordUsername,
    providers: u.providers,
    hasPassword: u.hasPassword,
    totpEnabled: isAdmin ? u.totpEnabled : false,
    activeSessions: isAdmin ? u.activeSessions : 0,
    createdAt: u.createdAt.toISOString(),
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    servers: u.servers,
    transactions: u.transactions.map((t) => ({
      id: t.id,
      type: t.type,
      amount: walletVisible ? t.amount : null,
      balanceAfter: walletVisible ? t.balanceAfter : null,
      note: walletVisible ? t.note : null,
      createdAt: t.createdAt.toISOString(),
      actor: t.actor,
    })),
  };
}
