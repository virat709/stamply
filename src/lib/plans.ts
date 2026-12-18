/** Public, client-safe pricing catalog. No secrets or server-only values here. */

export type BillingPeriod = "6m" | "12m";
export type PlanId = "counter";

export const TRIAL_DAYS = 14;

export interface PlanDefinition {
  id: PlanId;
  name: string;
  note: string;
  description: string;
  featured: boolean;
  features: string[];
  /** Amount in INR, never paise. Kept within the ₹15,000 UPI Autopay mandate limit. */
  prices: Record<BillingPeriod, number>;
}

export const BILLING_PERIODS: BillingPeriod[] = ["6m", "12m"];

export const PERIOD_LABELS: Record<BillingPeriod, string> = {
  "6m": "6 months",
  "12m": "Yearly",
};

export const PLANS: PlanDefinition[] = [
  {
    id: "counter",
    name: "Single Owner",
    note: "14-day free trial · Autopay",
    description: "Run your stamp card, rewards and reviews from your business console.",
    featured: true,
    features: [
      "14-day free trial with autopay setup",
      "Digital stamp card and rotating counter QR",
      "Staff-verified visits and manual stamp lookup",
      "Reward claim queue and redemption log",
      "Google review prompts and private feedback",
      "Customer CSV export and community QR code",
    ],
    prices: { "6m": 4999, "12m": 8999 },
  },
];

export function formatINR(amount: number): string {
  return `₹${amount.toLocaleString("en-IN")}`;
}

/** Convert INR to paise for the Razorpay API. */
export function toPaise(amountInINR: number): number {
  return Math.round(amountInINR * 100);
}
