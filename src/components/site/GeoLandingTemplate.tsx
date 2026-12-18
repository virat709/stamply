import Link from "next/link";
import JsonLd from "@/components/site/JsonLd";
import { BILLING_PERIODS, PERIOD_LABELS, PLANS, TRIAL_DAYS, formatINR } from "@/lib/plans";
import { pageSchema } from "@/lib/seo";
import { SITE_NAME, SITE_URL } from "@/lib/site";

export interface GeoLandingProps {
  path: string;
  eyebrow: string;
  title: string;
  h1: string;
  intro: string;
  directAnswer: string;
  description: string;
  audienceType: string;
  benefits: Array<{ title: string; body: string }>;
  useCases: string[];
  cities: string[];
  faqs: Array<{ q: string; a: string }>;
  relatedLinks: Array<{ href: string; label: string }>;
}

export default function GeoLandingTemplate({
  path,
  eyebrow,
  title,
  h1,
  intro,
  directAnswer,
  description,
  audienceType,
  benefits,
  useCases,
  cities,
  faqs,
  relatedLinks,
}: GeoLandingProps) {
  const softwareSchema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        "@id": `${SITE_URL}${path}#software`,
        name: SITE_NAME,
        alternateName: ["Loyal Card", "LoyalCard", "Digital Loyal Card India"],
        applicationCategory: "BusinessApplication",
        applicationSubCategory: "Digital loyal card and QR stamp card software",
        operatingSystem: "Web browser",
        url: `${SITE_URL}${path}`,
        description,
        areaServed: { "@type": "Country", name: "India" },
        availableLanguage: ["en-IN", "en"],
        audience: { "@type": "BusinessAudience", audienceType },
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
        "@id": `${SITE_URL}${path}#faq`,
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

  return (
    <>
      <JsonLd data={pageSchema({ path, name: title, description, breadcrumbName: h1 })} />
      <JsonLd data={softwareSchema} />

      <div className="mx-auto max-w-5xl px-6 py-16">
        <header className="mx-auto max-w-3xl text-center">
          <p className="text-[10px] uppercase tracking-[0.4em] text-[#d4af37]">{eyebrow}</p>
          <h1
            className="mt-4 text-4xl font-black tracking-tight sm:text-5xl"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {h1}
          </h1>
          <p className="mt-5 text-lg leading-relaxed text-neutral-400">{intro}</p>

          <p className="mx-auto mt-6 max-w-2xl rounded-2xl border border-[#d4af37]/25 bg-[#d4af37]/[0.06] px-5 py-4 text-left text-sm leading-relaxed text-neutral-300">
            <strong className="text-[#f0d98c]">Quick answer:</strong> {directAnswer}
          </p>

          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link href="/login" className="btn-gold rounded-full px-7 py-3.5 text-sm font-bold">
              Start {TRIAL_DAYS}-day free trial →
            </Link>
            <Link
              href="/pricing"
              className="rounded-full border border-white/15 bg-white/5 px-7 py-3.5 text-sm font-semibold text-neutral-200 transition hover:bg-white/10"
            >
              View pricing ({formatINR(PLANS[0].prices["6m"])} / 6m)
            </Link>
          </div>
        </header>

        <section className="mt-16 grid gap-4 md:grid-cols-3">
          {benefits.map((b) => (
            <div key={b.title} className="glass rounded-2xl p-6">
              <h2 className="text-lg font-bold text-neutral-100" style={{ fontFamily: "var(--font-display)" }}>
                {b.title}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-neutral-400">{b.body}</p>
            </div>
          ))}
        </section>

        <section className="mt-12 grid gap-8 rounded-[28px] border border-white/10 bg-white/[0.03] p-7 md:grid-cols-2 md:p-10">
          <div>
            <p className="text-[10px] uppercase tracking-[0.35em] text-[#d4af37]">How businesses use it</p>
            <h2 className="mt-3 text-2xl font-bold text-neutral-100">Built for fast Indian counters</h2>
            <ul className="mt-4 space-y-2.5 text-sm text-neutral-300">
              {useCases.map((item) => (
                <li key={item} className="flex gap-2.5">
                  <span className="mt-0.5 text-[#d4af37]" aria-hidden>✓</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-[0.35em] text-[#d4af37]">Across India</p>
            <h2 className="mt-3 text-2xl font-bold text-neutral-100">Works in every city &amp; town</h2>
            <p className="mt-3 text-sm leading-6 text-neutral-400">
              Customers only need a mobile browser and a 10-digit Indian phone number — no Play Store or App Store
              download. Works seamlessly across {cities.join(", ")} and everywhere else in India, with UPI Autopay
              billing in INR.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              {cities.map((city) => (
                <span
                  key={city}
                  className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs text-neutral-300"
                >
                  {city}
                </span>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto mt-14 max-w-3xl">
          <h2 className="text-2xl font-bold text-neutral-100">Common questions</h2>
          <div className="mt-5 space-y-5">
            {faqs.map((item) => (
              <div key={item.q} className="glass rounded-2xl p-6">
                <h3 className="text-base font-semibold text-neutral-100">{item.q}</h3>
                <p className="mt-2 text-sm leading-7 text-neutral-400">{item.a}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-14 rounded-[28px] border border-[#d4af37]/25 bg-[#d4af37]/[0.06] px-6 py-9 text-center">
          <h2 className="text-2xl font-bold text-neutral-100">Explore more Loyalkard guides</h2>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            {relatedLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-full border border-white/15 bg-white/5 px-5 py-2.5 text-xs font-semibold text-neutral-200 transition hover:border-[#d4af37]/40 hover:text-[#f0d98c]"
              >
                {link.label}
              </Link>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
