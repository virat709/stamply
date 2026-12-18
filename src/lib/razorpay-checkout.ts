"use client";

import { auth } from "@/lib/firebase";
import { PERIOD_LABELS, type BillingPeriod, type PlanDefinition } from "@/lib/plans";

interface RazorpayHandlerResponse {
  razorpay_payment_id?: string;
  razorpay_subscription_id?: string;
  razorpay_signature?: string;
}

interface RazorpayOptions {
  key: string;
  subscription_id: string;
  name: string;
  description: string;
  theme: { color: string };
  handler: (response: RazorpayHandlerResponse) => void;
  modal: { ondismiss: () => void };
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => { open: () => void };
  }
}

const CHECKOUT_SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";

export async function getOwnerIdToken(): Promise<string | null> {
  if (!auth) return null;
  try {
    if (typeof auth.authStateReady === "function") {
      await auth.authStateReady();
    }
    return auth.currentUser ? await auth.currentUser.getIdToken() : null;
  } catch {
    return null;
  }
}

export function loadRazorpayCheckout(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser required."));
  if (window.Razorpay) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${CHECKOUT_SCRIPT}"]`);
    if (existing && existing.dataset.failed === "1") {
      existing.remove();
    }
    const current = document.querySelector<HTMLScriptElement>(`script[src="${CHECKOUT_SCRIPT}"]`);
    const script = current ?? document.createElement("script");

    const onLoad = () => {
      if (window.Razorpay) {
        resolve();
      } else {
        reject(new Error("Payment checkout failed to initialize."));
      }
    };
    const onError = () => {
      script.dataset.failed = "1";
      reject(new Error("Could not load the payment checkout."));
    };

    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });

    if (!current) {
      script.src = CHECKOUT_SCRIPT;
      script.async = true;
      document.head.appendChild(script);
    }
  });
}

export async function startTrialCheckout(input: {
  plan: PlanDefinition;
  period: BillingPeriod;
  businessId?: string;
  onVerified: (result: { status: "active"; currentEnd: string | null; businessId: string }) => void;
  onPendingActivation: (message: string) => void;
  onError: (message: string, needsAuth?: boolean, needsBusiness?: boolean) => void;
}): Promise<void> {
  const token = await getOwnerIdToken();
  if (!token) {
    input.onError("Sign in as an owner first, then activate your 14-day free trial.", true, false);
    return;
  }

  const res = await fetch("/api/billing/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      planId: input.plan.id,
      period: input.period,
      ...(input.businessId ? { businessId: input.businessId } : {}),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    subscriptionId?: string;
    keyId?: string;
    businessId?: string;
  };
  if (!res.ok || !data.subscriptionId || !data.keyId) {
    input.onError(
      data.error ?? "Could not start checkout. Please try again.",
      res.status === 401,
      res.status === 400
    );
    return;
  }

  const resolvedBusinessId = data.businessId ?? input.businessId ?? "";
  await loadRazorpayCheckout();

  new window.Razorpay!({
    key: data.keyId,
    subscription_id: data.subscriptionId,
    name: "Loyalkard",
    description: `${input.plan.name} · ${PERIOD_LABELS[input.period]} (14-day free trial)`,
    theme: { color: "#d4af37" },
    handler: async (response) => {
      if (!response.razorpay_payment_id || !response.razorpay_signature) {
        input.onPendingActivation(
          "Autopay authorized. Your 14-day free trial is activating — refresh your dashboard shortly."
        );
        return;
      }
      try {
        const freshToken = (await getOwnerIdToken()) ?? token;
        const verifyRes = await fetch("/api/billing/verify", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${freshToken}`,
          },
          body: JSON.stringify({
            ...(resolvedBusinessId ? { businessId: resolvedBusinessId } : {}),
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_subscription_id: response.razorpay_subscription_id ?? data.subscriptionId,
            razorpay_signature: response.razorpay_signature,
          }),
        });
        const verifyData = (await verifyRes.json().catch(() => ({}))) as {
          ok?: boolean;
          currentEnd?: string | null;
          error?: string;
        };
        if (verifyRes.ok && verifyData.ok) {
          input.onVerified({
            status: "active",
            currentEnd: verifyData.currentEnd ?? null,
            businessId: resolvedBusinessId,
          });
        } else {
          input.onPendingActivation(
            verifyData.error ??
              "Autopay authorized. Your 14-day free trial is activating — refresh your dashboard shortly."
          );
        }
      } catch {
        input.onPendingActivation(
          "Autopay authorized. Your 14-day free trial is activating — refresh your dashboard shortly."
        );
      }
    },
    modal: { ondismiss: () => undefined },
  }).open();
}
