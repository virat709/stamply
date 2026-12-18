"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BILLING_PERIODS, PERIOD_LABELS, PLANS, TRIAL_DAYS, formatINR, type BillingPeriod, type PlanDefinition } from "@/lib/plans";
import { getOwnerIdToken, startTrialCheckout } from "@/lib/razorpay-checkout";

interface OwnerBillingSnapshot {
  signedIn: boolean;
  businessId?: string;
  status?: string;
}

export default function PricingCards() {
  const [period, setPeriod] = useState<BillingPeriod>("12m");
  const [busy, setBusy] = useState<PlanDefinition["id"] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [ctaLink, setCtaLink] = useState<{ href: string; label: string } | null>(null);
  const [ownerBilling, setOwnerBilling] = useState<OwnerBillingSnapshot>({ signedIn: false });

  useEffect(() => {
    let alive = true;
    (async () => {
      const token = await getOwnerIdToken();
      if (!alive || !token) return;
      try {
        const res = await fetch("/api/billing/status", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (!res.ok || !alive) {
          setOwnerBilling({ signedIn: true });
          return;
        }
        const data = (await res.json()) as {
          subscriptions: Array<{ businessId: string; status: string }>;
        };
        const first = data.subscriptions[0];
        if (alive) {
          setOwnerBilling({
            signedIn: true,
            businessId: first?.businessId,
            status: first?.status,
          });
        }
      } catch {
        if (alive) setOwnerBilling({ signedIn: true });
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function subscribe(plan: PlanDefinition) {
    setMessage(null);
    setCtaLink(null);
    setBusy(plan.id);
    try {
      await startTrialCheckout({
        plan,
        period,
        businessId: ownerBilling.businessId,
        onVerified: ({ businessId }) => {
          setOwnerBilling((prev) => ({ ...prev, status: "active", businessId: businessId || prev.businessId }));
          setMessage(`Autopay confirmed. Your ${TRIAL_DAYS}-day free trial is now active.`);
          if (businessId) {
            setCtaLink({ href: `/dashboard/${businessId}`, label: "Open owner console" });
          }
        },
        onPendingActivation: (msg) => {
          setMessage(msg);
          if (ownerBilling.businessId) {
            setCtaLink({ href: `/dashboard/${ownerBilling.businessId}`, label: "Open owner console" });
          }
        },
        onError: (msg, needsAuth, needsBusiness) => {
          setMessage(msg);
          if (needsAuth) {
            setCtaLink({ href: "/login", label: "Owner sign in" });
          } else if (needsBusiness) {
            setCtaLink({ href: "/onboarding", label: "Set up your business" });
          }
        },
      });
    } catch {
      setMessage("Could not start checkout. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  const plan = PLANS[0];
  const savings = formatINR(plan.prices["6m"] * 2 - plan.prices["12m"]);
  const isActive = ownerBilling.status === "active" && Boolean(ownerBilling.businessId);

  return (
    <>
      <div className="mt-9 inline-flex rounded-full border border-white/15 bg-white/5 p-1" role="group" aria-label="Billing period">
        {BILLING_PERIODS.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setPeriod(option)}
            aria-pressed={period === option}
            className={`rounded-full px-5 py-2 text-sm font-semibold transition ${
              period === option ? "btn-gold" : "text-neutral-400 hover:text-neutral-100"
            }`}
          >
            {PERIOD_LABELS[option]}
            {option === "12m" && <span className="ml-2 text-xs">Save {savings}</span>}
          </button>
        ))}
      </div>

      <div className="mx-auto mt-8 max-w-lg">
        <div className="relative flex flex-col rounded-[28px] border border-[#d4af37]/50 bg-[#d4af37]/[0.07] p-7 shadow-[0_0_40px_-20px_rgba(212,175,55,0.6)]">
          <span className="absolute -top-3 left-6 rounded-full bg-[#d4af37] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[#211705]">
            {TRIAL_DAYS}-day free trial
          </span>
          <p className="text-[10px] uppercase tracking-[0.3em] text-[#d4af37]">{plan.note}</p>
          <h2 className="mt-3 text-2xl font-bold text-neutral-100">{plan.name}</h2>
          <p className="mt-2 text-sm leading-6 text-neutral-400">{plan.description}</p>
          <p className="mt-5 text-3xl font-black text-neutral-100">{formatINR(plan.prices[period])}</p>
          <p className="mt-1 text-xs text-neutral-400">
            billed {PERIOD_LABELS[period].toLowerCase()} after {TRIAL_DAYS}-day trial · autopay via UPI, card or eMandate · cancel anytime
          </p>
          <ul className="mt-5 flex-1 space-y-2.5 text-sm text-neutral-300">
            {plan.features.map((feature) => (
              <li key={feature} className="flex gap-2.5">
                <span className="mt-0.5 text-[#d4af37]">✓</span>
                <span>{feature}</span>
              </li>
            ))}
          </ul>
          {isActive ? (
            <Link
              href={`/dashboard/${ownerBilling.businessId}`}
              className="btn-gold mt-7 rounded-full px-5 py-3 text-center text-sm font-bold transition"
            >
              Open owner console →
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => subscribe(plan)}
              disabled={busy !== null}
              className="btn-gold mt-7 rounded-full px-5 py-3 text-center text-sm font-bold transition disabled:opacity-60"
            >
              {busy === plan.id ? "Starting checkout…" : `Start ${TRIAL_DAYS}-day free trial`}
            </button>
          )}
        </div>
      </div>

      {message && (
        <p role="status" className="mx-auto mt-6 max-w-2xl rounded-2xl border border-[#d4af37]/25 bg-[#d4af37]/[0.06] px-5 py-4 text-center text-sm text-neutral-200">
          {message}{" "}
          {ctaLink && (
            <Link href={ctaLink.href} className="font-semibold text-[#d4af37] underline underline-offset-2">
              {ctaLink.label}
            </Link>
          )}
        </p>
      )}
    </>
  );
}
