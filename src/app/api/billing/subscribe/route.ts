import { NextResponse } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/server/select";
import { requireOwner } from "@/lib/server/store-firestore";
import { serverError, jsonNoStore } from "@/lib/server/http";
import { rateLimit, clientIp } from "@/lib/server/rate-limit";
import { deleteBillingRecord, getBillingRecord, saveBillingRecord } from "@/lib/server/billing-store";
import { createSubscription } from "@/lib/server/razorpay";

export const dynamic = "force-dynamic";

const schema = z.object({
  planId: z.enum(["counter"]),
  period: z.enum(["6m", "12m"]),
  businessId: z.string().min(1).max(120).optional(),
});

export async function POST(req: Request) {
  try {
    let uid: string;
    try {
      uid = await requireOwner(req);
    } catch {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    }

    const limited = await rateLimit(`billing:${uid}:${clientIp(req)}`, 10, 600_000);
    if (!limited.allowed) {
      return NextResponse.json(
        { error: "Too many checkout attempts. Try again shortly." },
        { status: 429, headers: { "Retry-After": String(limited.retryAfterSeconds) } }
      );
    }

    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Choose a valid plan and billing period." }, { status: 422 });
    }

    const businesses = await getStore().listBusinessesByOwner(uid);
    const { planId, period, businessId } = parsed.data;
    const business = businessId
      ? businesses.find((b) => b.id === businessId)
      : businesses[0];
    if (!business) {
      return NextResponse.json(
        { error: "Set up your business profile first, then activate your 14-day free trial." },
        { status: 400 }
      );
    }

    const existing = await getBillingRecord(business.id);
    if (existing?.status === "active") {
      return NextResponse.json(
        { error: "Your subscription is already active. Contact us to change plans." },
        { status: 409 }
      );
    }

    // Record the intent before calling Razorpay so fast webhooks can heal the
    // record. Roll back to the prior state if Razorpay rejects/fails so the UI
    // never shows a false "Checkout started" banner.
    await saveBillingRecord({
      businessId: business.id,
      planId,
      period,
      subscriptionId: "pending",
      status: "pending",
      updatedAt: new Date().toISOString(),
    });
    let checkout: { subscriptionId: string; keyId: string };
    try {
      checkout = await createSubscription({ planId, period, businessId: business.id });
    } catch (err) {
      if (existing) {
        await saveBillingRecord(existing);
      } else {
        await deleteBillingRecord(business.id);
      }
      throw err;
    }

    await saveBillingRecord({
      businessId: business.id,
      planId,
      period,
      subscriptionId: checkout.subscriptionId,
      status: "created",
      cancelAtPeriodEnd: false,
      updatedAt: new Date().toISOString(),
    });
    return jsonNoStore({ ...checkout, businessId: business.id });
  } catch (e) {
    return serverError("billing:subscribe", e);
  }
}
