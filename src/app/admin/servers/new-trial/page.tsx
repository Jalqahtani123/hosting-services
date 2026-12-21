import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { PageHeader } from "@/components/admin/kit";
import { TrialServerCreator } from "@/components/admin/trial-server-creator";

export const metadata: Metadata = { title: "Custom / free trial server" };

export default async function NewTrialServerPage() {
  await requireAdmin();
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="Create custom / free trial server">Provision a real server for a user at 0 QAR. RAM is deducted from the pool, ports come from the customer range.</PageHeader>
      <TrialServerCreator />
    </div>
  );
}
