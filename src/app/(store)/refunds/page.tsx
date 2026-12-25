import type { Metadata } from "next";
import { getSettings } from "@/lib/settings";
import { formatMoney } from "@/lib/money";
import { MIN_ONLINE_PAYMENT } from "@/lib/gateways";
import { PolicyPage, PolicySection } from "@/components/policy-page";
import { PAYMENT_PROOFS } from "@/lib/payment-proof";
import { pageMetadata, siteDescription } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  return pageMetadata({ title: "Refund Policy", description: siteDescription(s.brandName), siteName: s.brandName });
}
export const dynamic = "force-dynamic";

export default async function RefundsPage() {
  const s = await getSettings();
  const name = s.brandName;
  const min = formatMoney(Math.max(s.minTopUp, MIN_ONLINE_PAYMENT), s.currency);
  return (
    <PolicyPage title="Refund Policy">
      <p>Short version: wallet money stays yours to spend, servers are delivered instantly so they are not refundable once running, and we fix mistakes quickly. The details are below.</p>

      <PolicySection title="Wallet top-ups">
        <p>Top-ups start at {min} and are added to your {name} wallet in {s.currency} as soon as the payment is confirmed. Your balance does not expire while your account is open, and you can use it for any new server, renewal or upgrade.</p>
        <p><b className="text-text-primary">Unused balance:</b> if you have not spent a top-up and ask within 7 days of paying, we refund it to the original payment method. After 7 days, or once the money has been spent, wallet balance is not refunded as cash. If we close your account without a rule being broken, we refund your remaining balance.</p>
        <p>Refunds are sent back through the same provider you paid with. Your bank decides how long it takes to show, usually 5 to 10 working days.</p>
      </PolicySection>

      <PolicySection title="Servers">
        <p>A server is created and started automatically the moment you order, so it counts as delivered straight away. Because of that, a server you ordered and used is not refunded.</p>
        <p>We will refund or credit your wallet when:</p>
        <ul>
          <li>the server could not be set up, or stayed unusable because of a fault on our side that we could not fix;</li>
          <li>you were charged twice for the same order or renewal;</li>
          <li>you were charged an amount that is different from what was shown at checkout.</li>
        </ul>
        <p>Renewals are charged from your wallet on the due date. If you do not want a server to renew, switch auto-renew off before the due date. We do not refund a renewal you forgot to cancel, but if you tell us within 24 hours and the server has not been used since renewal, we will look at it.</p>
      </PolicySection>

      <PolicySection title="Upgrades and downgrades">
        <p>Changing RAM or vCPU is calculated pro rata for the days left in your billing period. If a downgrade leaves a difference in your favour it is added to your wallet automatically, as wallet credit, never as cash.</p>
      </PolicySection>

      <PolicySection title="Charged but no wallet credit">
        <p>If money left your bank or card and your wallet did not change, open a support ticket with:</p>
        <ol className="list-decimal space-y-1.5 ps-5">
          {PAYMENT_PROOFS.map((p) => <li key={p}>{p}</li>)}
        </ol>
        <p>We check it with the payment provider and credit your wallet, or refund you, once it is confirmed.</p>
      </PolicySection>

      <PolicySection title="When we do not refund">
        <ul>
          <li>servers suspended or removed for breaking the acceptable use rules in the Terms;</li>
          <li>servers deleted after the unpaid grace period ended;</li>
          <li>payments reversed or disputed with the bank (the wallet credit is taken back and the account may be suspended while we sort it out);</li>
          <li>problems caused by plugins, mods or settings you installed.</li>
        </ul>
      </PolicySection>

      <PolicySection title="How to ask">
        <p>Open a support ticket from your dashboard under Billing, tell us what happened and include your payment reference. We reply there.</p>
      </PolicySection>
    </PolicyPage>
  );
}
