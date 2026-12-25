import type { Metadata } from "next";
import { getSettings } from "@/lib/settings";
import { PolicyPage, PolicySection } from "@/components/policy-page";
import { pageMetadata, siteDescription } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  return pageMetadata({ title: "Privacy Policy", description: siteDescription(s.brandName), siteName: s.brandName });
}
export const dynamic = "force-dynamic";

export default async function PrivacyPage() {
  const s = await getSettings();
  const name = s.brandName;
  return (
    <PolicyPage title="Privacy Policy">
      <p>This page explains what {name} collects about you, why, and who sees it. We keep it short because we collect as little as we can.</p>

      <PolicySection title="What we collect">
        <ul>
          <li><b className="text-text-primary">Account:</b> your name, email address and password (stored as a hash, never in plain text). If you sign in with Google, Apple or Discord we receive your name, email and a provider ID.</li>
          <li><b className="text-text-primary">Orders and wallet:</b> your servers, wallet balance, payment references, amounts and receipts.</li>
          <li><b className="text-text-primary">Support:</b> your tickets, messages and any screenshots you upload.</li>
          <li><b className="text-text-primary">Security and logs:</b> the IP address and browser of each sign-in (shown to you under "Where you're signed in"), and audit records of account and server actions.</li>
          <li><b className="text-text-primary">Your servers:</b> the files, worlds and console output on servers you run with us, and basic resource use such as CPU and memory.</li>
        </ul>
        <p>We never see or store your full card number. Website-ticket and Discord-ticket top-ups are confirmed by our staff; if an online payment provider is ever used, it gives us only a payment reference and the result.</p>
      </PolicySection>

      <PolicySection title="Why we use it">
        <ul>
          <li>to run your account, set up and bill your servers and credit your wallet;</li>
          <li>to answer support tickets and check payment claims;</li>
          <li>to keep the service safe: spotting abuse, fraud and sign-ins that are not yours;</li>
          <li>to email you about your account, payments and servers. We do not send marketing you did not ask for.</li>
        </ul>
      </PolicySection>

      <PolicySection title="Who sees it">
        <p>Our staff see only what their role needs, and customer email addresses, wallet balances and IP addresses are masked for most staff. We share data with:</p>
        <ul>
          <li>Stripe and SkipCash, to take and verify payments;</li>
          <li>Cloudflare, for DNS and for protecting and delivering the website;</li>
          <li>an email provider, to send you account and payment emails;</li>
          <li>Discord, only if you connect your Discord account or we post an internal staff alert (alerts do not contain passwords or card data).</li>
        </ul>
        <p>We do not sell your data. We may share information if the law requires it.</p>
      </PolicySection>

      <PolicySection title="How long we keep it">
        <p>Account and billing records are kept while your account is open and for as long as accounting and fraud checks need them. Servers deleted for non-payment and their files are removed when the grace period ends. If you ask us to delete your account we remove your personal details and keep only the payment records we must keep.</p>
      </PolicySection>

      <PolicySection title="Your choices">
        <p>You can see and change your details in your account page, revoke signed-in devices, turn on two-factor sign-in, and ask us to delete your account. For anything else, such as a copy of your data, open a support ticket.</p>
        <p>We use cookies only to keep you signed in and remember your language. There are no advertising trackers.</p>
      </PolicySection>

      <PolicySection title="Contact">
        <p>Open a support ticket from your dashboard{s.discordInviteUrl ? <> or ask in our <a href={s.discordInviteUrl} className="text-accent-fg hover:underline" target="_blank" rel="noreferrer">Discord</a></> : null}. We may update this page and will change the date above when we do.</p>
      </PolicySection>
    </PolicyPage>
  );
}
