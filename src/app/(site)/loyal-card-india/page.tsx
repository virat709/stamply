import type { Metadata } from "next";
import GeoLandingTemplate from "@/components/site/GeoLandingTemplate";
import { pageMetadata } from "@/lib/seo";

const path = "/loyal-card-india";
const title = "Digital Loyal Card India — QR Loyalty Card App for Small Business";
const description =
  "Launch a digital loyal card in India with Loyalkard. Customers scan your counter QR code and join with their WhatsApp number — no app download, 14-day free trial from ₹4,999.";

export const metadata: Metadata = pageMetadata({
  path,
  title,
  description,
  keywords: [
    "loyal card",
    "loyal card India",
    "digital loyal card",
    "loyal card app",
    "digital loyalty card India",
    "QR loyal card",
    "small business loyalty India",
  ],
});

export default function LoyalCardIndiaPage() {
  return (
    <GeoLandingTemplate
      path={path}
      eyebrow="Digital Loyal Card · India"
      title={title}
      h1="Digital loyal card app built for India"
      intro="Replace paper stamp cards with a fast, fraud-proof QR loyal card that lives in your customer's phone browser — no app install required."
      directAnswer="A digital loyal card lets customers earn stamps by scanning a rotating counter QR code and entering their 10-digit WhatsApp number. Loyalkard gives Indian cafés, restaurants, bakeries and local stores a ready-to-launch loyal card from ₹4,999 for 6 months with a 14-day free trial."
      description={description}
      audienceType="Cafés, restaurants, bakeries, salons and local retail businesses across India"
      benefits={[
        {
          title: "Zero app download friction",
          body: "Indian walk-in customers rarely install a brand's loyalty app. One scan opens their loyal card in Chrome or Safari in seconds.",
        },
        {
          title: "Screenshot-proof counter QR",
          body: "Each counter QR code works once and rotates every 5 minutes or right after a scan, blocking screenshot sharing and fake stamps.",
        },
        {
          title: "UPI Autopay & INR pricing",
          body: "Simple Single Owner plans at ₹4,999 (6 months) or ₹8,999 (yearly), under the ₹15,000 UPI Autopay limit with a 14-day free trial.",
        },
      ]}
      useCases={[
        "Issue digital loyal cards using just customer name and 10-digit phone number",
        "Auto-detect returning visitors or stamp manually by phone/email at billing",
        "Approve full-card rewards in one tap from the Redeem queue",
        "Prompt 4★–5★ customers to post directly on Google Maps",
        "Export customer lists to CSV for WhatsApp festive offers and win-back campaigns",
      ]}
      cities={["Bengaluru", "Mumbai", "Delhi NCR", "Pune", "Hyderabad", "Chennai", "Kolkata", "Kochi", "Jaipur", "Ahmedabad"]}
      faqs={[
        {
          q: "What is a digital loyal card?",
          a: "A digital loyal card is the online version of a paper punch card. Customers scan a QR code at your counter, collect stamps on their phone browser, and unlock a free reward after a set number of visits.",
        },
        {
          q: "Why use Loyalkard instead of paper loyal cards in India?",
          a: "Paper cards get lost, forged or thrown away, and give you zero customer phone numbers. Loyalkard saves every customer's contact and visit history while preventing fake stamps.",
        },
        {
          q: "How do I pay for Loyalkard in India?",
          a: "You start with a 14-day free trial by authorizing Razorpay autopay via UPI Autopay, debit/credit card, or bank eMandate. Billing starts only after day 14, and you can cancel anytime from your console.",
        },
      ]}
      relatedLinks={[
        { href: "/cafe-loyalty-card-india", label: "Café loyalty card India →" },
        { href: "/restaurant-loyalty-card-india", label: "Restaurant loyalty card India →" },
        { href: "/pricing", label: "Compare 6m & yearly pricing →" },
        { href: "/", label: "Loyalkard home →" },
      ]}
    />
  );
}
