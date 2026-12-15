/** Pure: whether a server's vCPU limit is really enforced by its backend (shown as a badge in /admin/crafty and /admin/servers). */
import { vcpuEnforced } from "./crafty-payload";

export type VcpuStatus =
  | { state: "enforced"; vcpu: number }
  | { state: "not-enforced"; vcpu: number }
  /** Backend can't be checked from here (mock / external / Crafty unreachable) — no badge */
  | { state: "unknown" };

export function vcpuStatus(input: {
  provisioner: string;
  vcpuCount: number | null | undefined;
  cpuCores: number;
  /** Crafty's stored execution_command for this server (null = not read) */
  craftyCommand?: string | null;
}): VcpuStatus {
  const vcpu = input.vcpuCount ?? input.cpuCores;
  if (input.provisioner === "DOCKER") return { state: "enforced", vcpu }; // NanoCpus is set from the same value at container creation
  if (input.provisioner === "CRAFTY") {
    if (input.craftyCommand == null) return { state: "unknown" };
    return vcpuEnforced(input.craftyCommand, vcpu) ? { state: "enforced", vcpu } : { state: "not-enforced", vcpu };
  }
  return { state: "unknown" };
}
