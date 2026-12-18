import type { Metadata } from "next";
import LandingPage from "@/components/LandingPage";
import { BILLING_PERIODS, PERIOD_LABELS, PLANS } from "@/lib/plans";
import { organizationSchema } from "@/lib/seo";
import {
  SITE_DESCRIPTION,
  SITE_LAST_UPDATED,
  SITE_NAME,
  SITE_TITLE,
  SITE_URL,
} from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: SITE_TITLE },
  description: SITE_DESCRIPTION,
  alternates: {
    canonical: "/",
    languages: {
      "en-IN": "/",
      "x-default": "/",
    },
  },
  openGraph: {
    type: "website",
    locale: "en_IN",
    url: "/",
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  category: "Business software",
};

const FAQ_ANSWERS = [
  {
    q: "What is Loyalkard and how does a digital loyal card work?",
    a: "Loyalkard is digital loyal card and stamp card software built for independent cafés, restaurants, bakeries, salons and retail shops across India. It replaces paper punch cards with a QR-based loyalty card in the customer's phone browser — no app download required.",
  },
  {
    q: "Do customers need to download an app?",
    a: "No. Customers scan the counter QR code, enter their name and 10-digit WhatsApp or phone number, and their digital loyal card opens instantly in the phone browser.",
  },
  {
    q: "How does Loyalkard stop fake or repeated stamps?",
    a: "The counter QR code is single-use and rotates automatically every five minutes or immediately after a scan. Once used or expired, screenshots and forwarded photos cannot mint another stamp.",
  },
  {
    q: "How does reward redemption work?",
    a: "The owner sets how many stamps unlock a reward, such as ten coffees for a free one. When the card is full, the customer taps Claim reward and appears in the owner's Redeem queue; staff approve in one tap and the card resets to zero.",
  },
  {
    q: "How much does a digital loyal card cost in India?",
    a: "Loyalkard offers a Single Owner plan at ₹4,999 for 6 months or ₹8,999 per year, starting with a 14-day free trial with Razorpay autopay (UPI Autopay, cards, or eMandate). There are no per-customer or per-stamp charges.",
  },
  {
    q: "Can Loyalkard collect Google reviews and customer feedback?",
    a: "Yes. After a visit, customers can rate their experience from their loyal card. Customers who leave 4–5 stars can earn a bonus stamp and be guided directly to your Google Maps review link, while lower ratings stay private for follow-up.",
  },
  {
    q: "What data can the business owner see?",
    a: "The owner console shows total customers, lifetime stamps, reward redemptions, redemption rate, visit history, customer names and phone numbers, and reviews — all exportable to CSV for WhatsApp win-back campaigns.",
  },
  {
    q: "Is Loyalkard secure?",
    a: "Yes. Loyalty mutations run server-side in atomic transactions, and each card is bound to the customer's device via an httpOnly possession cookie or authenticated owner session.",
  },
];

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    organizationSchema(),
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: SITE_NAME,
      alternateName: ["Loyal Card", "LoyalCard", "Loyalkard India"],
      description: SITE_DESCRIPTION,
      inLanguage: "en-IN",
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "WebPage",
      "@id": `${SITE_URL}/#webpage`,
      url: SITE_URL,
      name: SITE_TITLE,
      description: SITE_DESCRIPTION,
      inLanguage: "en-IN",
      isPartOf: { "@id": `${SITE_URL}/#website` },
      about: { "@id": `${SITE_URL}/#software` },
      primaryImageOfPage: `${SITE_URL}/opengraph-image?v=${SITE_LAST_UPDATED}`,
      dateModified: SITE_LAST_UPDATED,
      publisher: { "@id": `${SITE_URL}/#organization` },
      breadcrumb: { "@id": `${SITE_URL}/#breadcrumb` },
    },
    {
      "@type": "BreadcrumbList",
      "@id": `${SITE_URL}/#breadcrumb`,
      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          name: "Home",
          item: SITE_URL,
        },
      ],
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE_URL}/#software`,
      name: SITE_NAME,
      alternateName: ["Loyal Card", "LoyalCard", "Loyal Cards", "Digital Loyal Card India"],
      applicationCategory: "BusinessApplication",
      applicationSubCategory: "Digital loyal card and QR stamp card software",
      operatingSystem: "Web browser",
      url: SITE_URL,
      description:
        "Loyalkard is India's digital loyal card and QR stamp card software that replaces paper punch cards with single-use counter QR codes, instant browser cards, reward redemptions, customer analytics and Google review prompts.",
      image: `${SITE_URL}/logo-512.png`,
      publisher: { "@id": `${SITE_URL}/#organization` },
      areaServed: {
        "@type": "Country",
        name: "India",
      },
      availableLanguage: ["en-IN", "en"],
      audience: {
        "@type": "BusinessAudience",
        audienceType: "Cafés, coffee shops, restaurants, bakeries, salons and independent retail in India",
      },
      offers: PLANS.flatMap((plan) =>
        BILLING_PERIODS.map((period) => ({
          "@type": "Offer",
          name: `${plan.name} — ${PERIOD_LABELS[period]} (14-day free trial)`,
          price: String(plan.prices[period]),
          priceCurrency: "INR",
          availability: "https://schema.org/InStock",
          eligibleRegion: "IN",
          url: `${SITE_URL}/pricing`,
        }))
      ),
      featureList: [
        "One-scan digital loyal card joining with no app download",
        "Rotating single-use counter QR codes",
        "Instant stamp verification and quick manual stamp lookup",
        "One-tap reward claim approval and card reset",
        "Visit, redemption and customer analytics",
        "Google Maps review prompts and private feedback",
        "Community WhatsApp and Instagram QR generator",
        "CSV customer export for win-back campaigns",
      ],
    },
    {
      "@type": "HowTo",
      "@id": `${SITE_URL}/#howto`,
      name: "How to launch a digital loyal card for your café or shop in India",
      description:
        "Set up a QR-based digital loyal card in minutes using Loyalkard with a 14-day free trial and Razorpay autopay.",
      inLanguage: "en-IN",
      step: [
        {
          "@type": "HowToStep",
          position: 1,
          name: "Create your owner console and start the 14-day trial",
          text: "Sign in with email or Google, name your business, set your stamp rule, and authorize autopay (UPI Autopay, card, or eMandate).",
        },
        {
          "@type": "HowToStep",
          position: 2,
          name: "Display your rotating counter QR code",
          text: "Customers scan the single-use counter QR code and enter their name and 10-digit phone number to receive a stamp immediately in their browser.",
        },
        {
          "@type": "HowToStep",
          position: 3,
          name: "Approve rewards and grow repeat visits",
          text: "When a card reaches the target stamps, staff approve the reward in one tap from the Redeem queue and export customer data or collect Google reviews.",
        },
      ],
    },
    {
      "@type": "FAQPage",
      "@id": `${SITE_URL}/#faq`,
      mainEntity: FAQ_ANSWERS.map((item) => ({
        "@type": "Question",
        name: item.q,
        acceptedAnswer: {
          "@type": "Answer",
          text: item.a,
        },
      })),
    },
  ],
};

export default function Home() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <LandingPage />
    </>
  );
}
