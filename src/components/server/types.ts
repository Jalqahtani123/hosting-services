import type { ServerPerms } from "@/lib/access";

export type CtrlServer = {
  id: string;
  name: string;
  status: string;
  edition: "JAVA" | "BEDROCK";
  software: string;
  version: string;
  ramGb: number;
  cpuCores: number;
  /** Enforced max-players (null = legacy server without a cap) */
  maxPlayers: number | null;
  storageGb: number;
  databases: number;
  backupSlots: number;
  numericIp: string | null;
  port: number | null;
  subdomain: string | null;
  provisioner: string;
  isExternal: boolean;
  jvmPreset: "NONE" | "AIKAR" | "ZGC";
  customJvmArgs: string | null;
  startupDirty: boolean;
  monthlyPrice: number;
  autoRenew: boolean;
  expiresAt: string | null;
  suspendedReason: string | null;
  /** Customer-safe node label (flag + region); staff get the real node name. Never Node.name for customers. */
  nodeLabel: string | null;
  ownerEmail: string;
  javaVersion: number | null;
  bedrockEnabled: boolean;
  billingState: "ACTIVE" | "GRACE_PERIOD" | "DELETED";
  graceEndsAt: string | null;
  staffOnly: boolean;
  bedrockPort: number | null;
  dnsStatus: string | null;
  dnsError: string | null;
  /** False when Cloudflare DNS automation isn't configured; the subdomain form is replaced by a "coming soon" notice. Undefined = on. */
  dnsAutomation?: boolean;
  listed: boolean;
  listingBlurb: string | null;
  listingBannerUrl: string | null;
  presetId: string | null;
  isTrial: boolean;
  trialEndsAt: string | null;
};

export type CtrlBackup = { id: string; name: string; sizeBytes: number; locked: boolean; status: string; createdAt: string };
export type CtrlTask = { id: string; name: string; cron: string; action: string; payload: string | null; enabled: boolean; parentId?: string | null; lastRunAt: string | null; lastResult: string | null; nextRun: string | null };
export type CtrlSubUser = { id: string; email: string; linked: boolean; canConsole: boolean; canFiles: boolean; canPower: boolean; canBackups: boolean; canSettings: boolean };

export type CtrlProps = {
  server: CtrlServer;
  perms: ServerPerms;
  backups: CtrlBackup[];
  tasks: CtrlTask[];
  subUsers: CtrlSubUser[];
  currency: string;
  domainSuffix: string;
  walletBalance: number;
  /** other servers this user can open (quick-switcher) */
  servers: { id: string; name: string; status: string }[];
  holdTicketId: number | null;
  crash: { kind: "CRASH" | "OOM"; restarted: boolean; createdAt: string; detail: string | null } | null;
};
