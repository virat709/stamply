import type { Metadata } from "next";
import Link from "next/link";
import JsonLd from "@/components/site/JsonLd";
import PricingCards from "@/components/site/PricingCards";
import { pageMetadata, pageSchema } from "@/lib/seo";
import { BILLING_PERIODS, PERIOD_LABELS, PLANS, TRIAL_DAYS, formatINR } from "@/lib/plans";
import { SITE_CONTACT_EMAIL, SITE_NAME, SITE_URL } from "@/lib/site";

const description =
  "Loyalkard digital loyal card pricing in India for cafés, restaurants and retail. Start with a 14-day free trial with autopay, then choose a 6-month (₹4,999) or yearly (₹8,999) plan — never per customer or stamp.";

export const metadata: Metadata = pageMetadata({
  path: "/pricing",
  title: "Pricing",
  description,
});

const included = [
  "Digital stamp cards with no customer app",
  "Rotating single-use counter QR codes",
  "Staff approval for returning visits",
  "Reward redemption with a one-tap QR",
  "Reviews and private feedback",
  "Customer and visit analytics",
  "Quick manual stamp lookup",
  "CSV exports for win-back campaigns",
];

const faqs = [
  {
    q: "How does Loyalkard pricing work?",
    a: `Loyalkard is built for single-owner businesses, billed every 6 months (${formatINR(PLANS[0].prices["6m"])}) or yearly (${formatINR(PLANS[0].prices["12m"])}). Every subscription starts with a ${TRIAL_DAYS}-day free trial with autopay activation.`,
  },
  {
    q: "How does the 14-day free trial and autopay work?",
    a: `When you subscribe, you authorize autopay (UPI Autopay, card, or eMandate) in Razorpay Checkout and get full access for ${TRIAL_DAYS} days immediately. Billing begins automatically after day ${TRIAL_DAYS}. Cancel before then and you are not charged.`,
  },
  {
    q: "Which payment methods are supported?",
    a: "Razorpay Subscriptions support UPI Autopay, debit/credit cards, and bank eMandate. Both 6-month and yearly plans are priced under ₹15,000 so UPI Autopay works smoothly.",
  },
  {
    q: "Do customers pay anything?",
    a: "No. Customers join and collect stamps for free. They do not need to install an app or pay a subscription.",
  },
  {
    q: "Do you charge per customer or per stamp?",
    a: "No. Your subscription covers unlimited customers and stamps for your business.",
  },
  {
    q: "Can I cancel or change plans?",
    a: "Yes. Cancel anytime from your Razorpay subscription — access continues until the end of the active trial or paid billing period.",
  },
];

const pricingJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Product",
      "@id": `${SITE_URL}/pricing#product`,
      name: SITE_NAME,
      description,
      brand: { "@type": "Brand", name: SITE_NAME },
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
    },
    {
      "@type": "FAQPage",
      "@id": `${SITE_URL}/pricing#faq`,
      mainEntity: faqs.map((item) => ({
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

export default function PricingPage() {
  return (
    <>
      <JsonLd
        data={pageSchema({
          path: "/pricing",
          name: "Loyalkard pricing",
          description,
        })}
      />
      <JsonLd data={pricingJsonLd} />

      <div className="mx-auto max-w-6xl px-6 py-16">
        <div className="mx-auto max-w-3xl text-center">
          <p className="text-[10px] uppercase tracking-[0.4em] text-[#d4af37]">Pricing</p>
          <h1
            className="mt-4 text-4xl font-black tracking-tight sm:text-5xl"
            style={{ fontFamily: "var(--font-display)" }}
          >
            Simple pricing for your counter
          </h1>
          <p className="mt-5 text-lg leading-relaxed text-neutral-400">
            Start with a {TRIAL_DAYS}-day free trial with autopay, then pay {formatINR(PLANS[0].prices["6m"])} for 6
            months or {formatINR(PLANS[0].prices["12m"])} yearly — never per customer or per stamp.
          </p>
        </div>

        <PricingCards />

        <div className="mt-14 grid gap-8 rounded-[28px] border border-white/10 bg-white/[0.03] p-7 md:grid-cols-[1fr_1.4fr] md:p-10">
          <div>
            <p className="text-[10px] uppercase tracking-[0.35em] text-[#d4af37]">Included</p>
            <h2 className="mt-3 text-2xl font-bold text-neutral-100">Everything you need to run loyalty</h2>
            <p className="mt-3 text-sm leading-6 text-neutral-400">
              One scan to join, staff-verified stamps, a reward claim flow and a dashboard that shows what is
              happening.
            </p>
          </div>
          <ul className="grid gap-2.5 text-sm text-neutral-400 sm:grid-cols-2">
            {included.map((item) => (
              <li key={item} className="flex gap-2.5">
                <span className="mt-0.5 text-[#d4af37]">✓</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-14 mx-auto max-w-3xl">
          <h2 className="text-2xl font-bold text-neutral-100">Pricing questions</h2>
          <div className="mt-5 space-y-6">
            {faqs.map((item) => (
              <div key={item.q}>
                <h3 className="text-base font-semibold text-neutral-200">{item.q}</h3>
                <p className="mt-1.5 text-sm leading-7 text-neutral-400">{item.a}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-14 rounded-[28px] border border-[#d4af37]/25 bg-[#d4af37]/[0.06] px-6 py-10 text-center">
          <h2 className="text-2xl font-bold text-neutral-100">Ready to launch at your counter?</h2>
          <p className="mx-auto mt-3 max-w-2xl text-sm leading-7 text-neutral-400">
            Create your owner account, activate your {TRIAL_DAYS}-day free trial with autopay, and start issuing
            digital stamp cards in minutes.
          </p>
          <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link href="/login" className="btn-gold rounded-full px-6 py-3 text-sm font-bold">
              Create owner account
            </Link>
            <a
              href={`mailto:${SITE_CONTACT_EMAIL}`}
              className="rounded-full border border-white/15 bg-white/5 px-6 py-3 text-sm font-semibold text-neutral-200 transition hover:bg-white/10"
            >
              {SITE_CONTACT_EMAIL}
            </a>
          </div>
        </div>
      </div>
    </>
  );
}
