import type { Metadata } from "next";
import GeoLandingTemplate from "@/components/site/GeoLandingTemplate";
import { pageMetadata } from "@/lib/seo";

const path = "/cafe-loyalty-card-india";
const title = "Café & Coffee Shop Loyalty Stamp Card in India";
const description =
  "Digital coffee stamp card and café loyal card software for Indian cafés, roasteries, tea bars and bakeries. Buy 9 get 10th free via counter QR — 14-day free trial.";

export const metadata: Metadata = pageMetadata({
  path,
  title,
  description,
  keywords: [
    "cafe loyalty card India",
    "coffee shop stamp card India",
    "cafe loyal card",
    "bakery loyalty card India",
    "tea shop stamp card",
    "digital coffee punch card",
  ],
});

export default function CafeLoyaltyCardIndiaPage() {
  return (
    <GeoLandingTemplate
      path={path}
      eyebrow="Cafés, Roasteries & Bakeries · India"
      title={title}
      h1="Digital stamp cards for Indian cafés & bakeries"
      intro="Turn morning coffee regulars and weekend bakery visitors into loyal members with a 10-stamp QR loyal card — no app install, no paper reprints."
      directAnswer="Indian cafés and bakeries use Loyalkard to run a 'Collect 10 stamps, get 1 free coffee' digital loyal card right from the billing counter. Customers scan a rotating QR code with their phone camera and staff approve rewards in one tap."
      description={description}
      audienceType="Independent cafés, specialty coffee shops, chai bars and bakeries in India"
      benefits={[
        {
          title: "Custom coffee & dessert stamps",
          body: "Pick custom stamp icons for coffee, bakery/desserts, juice bars, pizza or stars, and upload your café's logo to match your counter branding.",
        },
        {
          title: "Built for rush-hour counters",
          body: "The counter QR refreshes automatically after every customer scan, or staff can add +1 stamp manually using the customer's phone number.",
        },
        {
          title: "More 5-star Google Maps reviews",
          body: "Happy café guests can rate their visit right on their card, earn a bonus stamp for 4★+, and tap straight through to your Google Maps review page.",
        },
      ]}
      useCases={[
        "Run classic 'Buy 9 coffees, 10th free' or custom 2–100 stamp rules",
        "Add a Community QR on tables for your WhatsApp regulars group or Instagram",
        "Set optional minimum spend rules and offer expiry dates",
        "Export regulars and inactive guests to CSV for WhatsApp coffee drops",
      ]}
      cities={["Bengaluru", "Mumbai", "Pune", "Delhi NCR", "Chandigarh", "Goa", "Hyderabad", "Chennai", "Kochi", "Jaipur"]}
      faqs={[
        {
          q: "How fast can a café set up Loyalkard?",
          a: "Under 5 minutes. Sign in with Google or email, enter your café name, customize your stamp reward, activate your 14-day free trial, and place the counter QR at your register.",
        },
        {
          q: "Can customers share screenshots of the café QR code?",
          a: "No. Each counter QR code is single-use and automatically invalidates once scanned or after 5 minutes, preventing screenshot abuse.",
        },
        {
          q: "Is there any fee per customer or per coffee stamp?",
          a: "No. You pay one flat Single Owner plan (₹4,999 for 6 months or ₹8,999 yearly) regardless of how many customers join or stamps you issue.",
        },
      ]}
      relatedLinks={[
        { href: "/loyal-card-india", label: "Digital loyal card India →" },
        { href: "/restaurant-loyalty-card-india", label: "Restaurant loyalty card India →" },
        { href: "/pricing", label: "Pricing & 14-day free trial →" },
        { href: "/login", label: "Create café console →" },
      ]}
    />
  );
}
