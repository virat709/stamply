import { NextResponse } from "next/server";
import { z } from "zod";
import { TRIAL_DAYS } from "@/lib/plans";
import { getStore } from "@/lib/server/select";
import { requireOwner } from "@/lib/server/store-firestore";
import { serverError, jsonNoStore } from "@/lib/server/http";
import { rateLimit, clientIp } from "@/lib/server/rate-limit";
import { canTransition } from "@/lib/server/billing-policy";
import { getBillingRecord, saveBillingRecord } from "@/lib/server/billing-store";
import { verifySubscriptionPaymentSignature } from "@/lib/server/razorpay";

export const dynamic = "force-dynamic";

const schema = z.object({
  businessId: z.string().min(1).max(120).optional(),
  razorpay_payment_id: z.string().min(1).max(120),
  razorpay_subscription_id: z.string().min(1).max(120),
  razorpay_signature: z.string().min(1).max(256),
});

/** Immediate server verification of Razorpay Checkout's autopay callback so
 *  the owner's 14-day trial activates without waiting on webhook delivery. */
export async function POST(req: Request) {
  try {
    let uid: string;
    try {
      uid = await requireOwner(req);
    } catch {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    }

    const limited = await rateLimit(`billing-verify:${uid}:${clientIp(req)}`, 15, 600_000);
    if (!limited.allowed) {
      return NextResponse.json(
        { error: "Too many verification attempts. Try again shortly." },
        { status: 429, headers: { "Retry-After": String(limited.retryAfterSeconds) } }
      );
    }

    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Missing payment verification details." }, { status: 422 });
    }

    const { businessId, razorpay_payment_id, razorpay_subscription_id, razorpay_signature } = parsed.data;
    const valid = verifySubscriptionPaymentSignature({
      paymentId: razorpay_payment_id,
      subscriptionId: razorpay_subscription_id,
      signature: razorpay_signature,
    });
    if (!valid) {
      return NextResponse.json({ error: "Payment signature verification failed." }, { status: 400 });
    }

    const businesses = await getStore().listBusinessesByOwner(uid);
    const target = businessId
      ? businesses.find((b) => b.id === businessId)
      : businesses[0];
    if (!target) {
      return NextResponse.json({ error: "Business not found for this account." }, { status: 404 });
    }

    const existing = await getBillingRecord(target.id);
    const matches = existing?.subscriptionId === razorpay_subscription_id || existing?.subscriptionId === "pending";
    if (!existing || !matches) {
      return NextResponse.json({ error: "No matching checkout session found for this business." }, { status: 404 });
    }

    if (existing.status === "active") {
      return jsonNoStore({ ok: true, status: "active", currentEnd: existing.currentEnd ?? null });
    }
    if (!canTransition(existing.status, "active")) {
      return NextResponse.json({ error: "This subscription cannot be activated." }, { status: 409 });
    }

    const trialEnd = existing.currentEnd ?? new Date(Date.now() + TRIAL_DAYS * 86_400_000).toISOString();
    await saveBillingRecord({
      ...existing,
      subscriptionId: razorpay_subscription_id,
      paymentId: razorpay_payment_id,
      status: "active",
      cancelAtPeriodEnd: false,
      currentEnd: trialEnd,
      updatedAt: new Date().toISOString(),
    });

    return jsonNoStore({ ok: true, status: "active", currentEnd: trialEnd });
  } catch (e) {
    return serverError("billing:verify", e);
  }
}
