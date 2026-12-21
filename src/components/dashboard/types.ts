export type DashServer = {
  id: string;
  name: string;
  status: string;
  software: string;
  version: string;
  ramGb: number;
  cpuCores: number;
  storageGb: number;
  numericIp: string | null;
  port: number | null;
  subdomain: string | null;
  groupId: string | null;
  expiresAt: string | null;
  isExternal: boolean;
  billingState: "ACTIVE" | "GRACE_PERIOD" | "DELETED";
  graceEndsAt: string | null;
  dnsStatus: string | null;
  /** false for servers shared with the viewer as a sub-user */
  isOwner: boolean;
  /** Admin-granted free trial (the internal admin label is never part of this type) */
  isTrial: boolean;
  trialEndsAt: string | null;
  /** Price taken when the owner keeps a trial server (minor units) */
  renewMinor: number;
};

export type DashNotice = { id: string; title: string; body: string; level: string; link: string | null; createdAt: string; /** every notification id this card stands for (collapsed "N servers ready" notices) */ ids?: string[] };

export type DashGroup = { id: string; name: string; color: string; collapsed: boolean };

export type DashTx = { id: string; type: string; amount: number; balanceAfter: number; note: string | null; createdAt: string };

export type DashTicket = { id: number; subject: string; status: string; category: string; updatedAt: string };
