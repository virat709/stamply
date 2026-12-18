"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getOwnerIdToken } from "@/lib/razorpay-checkout";

type PlanStatus = "none" | "pending" | "created" | "active" | "paused" | "cancelled" | "expired";

interface StatusItem {
  businessId: string;
  status: PlanStatus;
  planId: string | null;
  period: string | null;
  cancelAtPeriodEnd?: boolean;
  currentEnd: string | null;
}

export default function BillingBanner({ businessId }: { businessId: string }) {
  const [plan, setPlan] = useState<StatusItem | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const token = await getOwnerIdToken();
        if (!token) return;
        const res = await fetch("/api/billing/status", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as { subscriptions: StatusItem[] };
        if (alive) setPlan(data.subscriptions.find((p) => p.businessId === businessId) ?? null);
      } catch {
        /* billing status is informational — never block the console */
      }
    })();
    return () => { alive = false; };
  }, [businessId]);

  if (!plan || plan.status === "active") {
    if (plan?.status !== "active") return null;
    const dateText = plan.currentEnd ? new Date(plan.currentEnd).toLocaleDateString("en-IN") : "";
    return (
      <p className="mb-3 rounded-xl border border-[#d4af37]/20 bg-[#d4af37]/[0.05] px-3 py-2 text-center text-[11px] text-[#d4af37]">
        {plan.cancelAtPeriodEnd
          ? `Subscription cancelling${dateText ? ` · access until ${dateText}` : ""}`
          : `Subscription active${dateText ? ` · next billing ${dateText}` : ""}`}
      </p>
    );
  }

  const message =
    plan.status === "pending" || plan.status === "created"
      ? "Checkout started — complete autopay setup to activate your 14-day free trial."
      : plan.status === "paused"
        ? "Subscription paused — update your Razorpay payment method or resubscribe."
        : plan.status === "cancelled" || plan.status === "expired"
          ? "Your subscription is no longer active."
          : "Activate your 14-day free trial with autopay to unlock your console.";

  return (
    <p className="mb-3 rounded-xl border border-[#d4af37]/30 bg-[#d4af37]/[0.08] px-3 py-2 text-center text-[11px] text-neutral-200">
      {message}{" "}
      <Link href="/pricing" className="font-bold text-[#d4af37] underline underline-offset-2">
        Activate trial
      </Link>
    </p>
  );
}
