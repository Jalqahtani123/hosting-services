import type { Metadata } from "next";
import { getSettings } from "@/lib/settings";
import { PolicyPage, PolicySection } from "@/components/policy-page";
import { pageMetadata, siteDescription } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  return pageMetadata({ title: "Terms of Service", description: siteDescription(s.brandName), siteName: s.brandName });
}
export const dynamic = "force-dynamic";

export default async function TermsPage() {
  const s = await getSettings();
  const name = s.brandName;
  return (
    <PolicyPage title="Terms of Service">
      <p>
        These terms cover your use of {name}, a Minecraft server hosting service run from Qatar. By creating an account, topping up your wallet or ordering a server you agree to them. If you do not agree, please do not use the service.
      </p>

      <PolicySection title="1. Your account">
        <p>You must give a real email address and keep your password and sign-in methods to yourself. You are responsible for what happens under your account. You must be 13 or older, and if you are under 18 you confirm a parent or guardian is fine with you buying from us.</p>
        <p>One person, one account. Staff will never ask for your password, your card details or a login code.</p>
      </PolicySection>

      <PolicySection title="2. Wallet and payments">
        <p>Prices are in {s.currency} (QAR). You add money to your {name} wallet online with Apple Pay, Google Pay, NAPS or card, and your balance updates automatically once the payment is confirmed. Payments are handled by our payment providers; we never see or store your full card number.</p>
        <p>Wallet balance is store credit for {name} services. It is not a bank account, it earns nothing, and it cannot be transferred to another customer or withdrawn as cash except as described in the <a href="/refunds" className="text-brand hover:underline">Refund Policy</a>.</p>
        <p>If you were charged but your balance did not change, open a Support Ticket with your payment reference, the exact amount and time, the payment method, a screenshot of the receipt and your account email. We check every claim against the payment provider before crediting it.</p>
      </PolicySection>

      <PolicySection title="3. Servers and billing">
        <p>Servers are virtual and are set up automatically when you order, normally within seconds. Each server is billed for 30 days at a time from your wallet. If auto-renew is on and your balance covers the renewal, it renews by itself.</p>
        <p>If a renewal cannot be paid, the server is suspended and enters a grace period (shown in your dashboard and sent by email). Top up and renew inside the grace period and the server comes back with its files. When the grace period ends the server and its files are permanently deleted. If you need a copy of your world, open a ticket before that date and tell us.</p>
        <p>RAM and vCPU can be changed from the panel. Upgrades are charged pro rata for the days left. Downgrade credit is returned to your wallet.</p>
      </PolicySection>

      <PolicySection title="4. Acceptable use">
        <p>Run your Minecraft server, not someone else's problem. You must not use a server to:</p>
        <ul>
          <li>attack, scan or flood other networks or players (DDoS, port scanning, botnets, proxies for abuse);</li>
          <li>mine cryptocurrency or run anything that is not a Minecraft server or its direct tooling;</li>
          <li>host illegal content, malware, or material that exploits or endangers children;</li>
          <li>run pay-to-win or other paid features in breach of the Minecraft EULA;</li>
          <li>work around your plan's limits, ports or subdomain rules, or access another customer's server.</li>
        </ul>
        <p>You are responsible for your players, your plugins and your content, including anything you upload.</p>
      </PolicySection>

      <PolicySection title="5. Suspension and removal">
        <p>We can suspend or remove a server straight away if it breaks section 4, harms the network or other customers, or if a payment is reversed or disputed. For serious abuse there is no refund. For anything less we will try to contact you first.</p>
      </PolicySection>

      <PolicySection title="6. Backups and your data">
        <p>You get a set number of backup slots, and you are responsible for keeping copies of anything you cannot lose. We do our best to keep the hardware healthy but we cannot promise data will never be lost.</p>
      </PolicySection>

      <PolicySection title="7. Service availability">
        <p>We aim for servers to be online all the time, but we do not guarantee uninterrupted service. Planned maintenance is announced where we can. Our liability for any problem with the service is limited to the amount you paid for the affected server in the last 30 days. We are not liable for lost players, lost income or lost data.</p>
      </PolicySection>

      <PolicySection title="8. Changes">
        <p>We may update these terms or our prices. Price changes apply from your next renewal. If a change matters, we will post it here and notify you in your dashboard. Using the service after a change means you accept it.</p>
      </PolicySection>

      <PolicySection title="9. Law and contact">
        <p>These terms are governed by the laws of the State of Qatar. For any question, open a Support Ticket from your dashboard{s.discordInviteUrl ? <> or ask in our <a href={s.discordInviteUrl} className="text-brand hover:underline" target="_blank" rel="noreferrer">Discord</a></> : null}.</p>
        <p>{name} is not affiliated with Mojang or Microsoft. Minecraft is a trademark of Mojang AB.</p>
      </PolicySection>
    </PolicyPage>
  );
}
