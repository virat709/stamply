import type { Metadata } from "next";
import GeoLandingTemplate from "@/components/site/GeoLandingTemplate";
import { pageMetadata } from "@/lib/seo";

const path = "/restaurant-loyalty-card-india";
const title = "Restaurant & Retail Digital Loyal Card Software in India";
const description =
  "Grow repeat visits for your restaurant, QSR, salon or retail store in India with QR loyal cards, Google review prompts and WhatsApp customer exports.";

export const metadata: Metadata = pageMetadata({
  path,
  title,
  description,
  keywords: [
    "restaurant loyalty card India",
    "restaurant loyalty app India",
    "salon loyalty card India",
    "retail loyal card India",
    "QR loyalty program India",
  ],
});

export default function RestaurantLoyaltyCardIndiaPage() {
  return (
    <GeoLandingTemplate
      path={path}
      eyebrow="Restaurants, QSRs, Salons & Retail · India"
      title={title}
      h1="Repeat-visit loyal cards for Indian restaurants & retail"
      intro="Stop paying third-party aggregators for every repeat order. Capture your own diners' WhatsApp numbers at the counter and bring them back directly."
      directAnswer="Loyalkard helps Indian restaurants, QSR counters, salons and local retail stores build direct repeat-visit loyalty with a browser-based QR loyal card, private feedback capture, Google Maps review routing and CSV customer exports."
      description={description}
      audienceType="Restaurants, quick-service counters, juice bars, salons and independent retail shops in India"
      benefits={[
        {
          title: "Own your customer list",
          body: "Every guest who scans saves their name and 10-digit WhatsApp number in your private console, ready for one-click WhatsApp chat or CSV export.",
        },
        {
          title: "Keep low ratings private",
          body: "Guests leaving 1★–3★ feedback stay private inside your owner console so you can resolve issues directly instead of on public review sites.",
        },
        {
          title: "Verified reward redemptions",
          body: "When a diner unlocks a free dish, drink or discount, staff confirm the reward in the Redeem queue and the card resets cleanly for the next cycle.",
        },
      ]}
      useCases={[
        "Display counter QR codes at billing desks or table tents",
        "Look up returning guests by phone or email for quick manual stamps",
        "Track total customers, stamps issued, rewards claimed and redemption rate",
        "Promote your Instagram or WhatsApp VIP community with a built-in Community QR",
      ]}
      cities={["Mumbai", "Delhi NCR", "Bengaluru", "Hyderabad", "Pune", "Chennai", "Kolkata", "Surat", "Indore", "Lucknow"]}
      faqs={[
        {
          q: "Does Loyalkard work for salons, barbers and retail stores too?",
          a: "Yes. Any repeat-visit business — restaurants, QSRs, juice bars, salons, spas, car washes or boutiques — can set its own stamp count and reward.",
        },
        {
          q: "Can we change the reward or expiration date later?",
          a: "Yes. Update your required stamps, reward description, minimum spend note and offer expiry anytime from Settings in your owner console.",
        },
        {
          q: "How does cancellation work if we want to stop?",
          a: "You can cancel autopay directly from your console Settings tab anytime. If you cancel during your 14-day trial, you are not charged.",
        },
      ]}
      relatedLinks={[
        { href: "/loyal-card-india", label: "Digital loyal card India →" },
        { href: "/cafe-loyalty-card-india", label: "Café loyalty card India →" },
        { href: "/pricing", label: "Pricing & 14-day free trial →" },
        { href: "/login", label: "Create owner console →" },
      ]}
    />
  );
}
