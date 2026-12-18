import { NextResponse } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/server/select";
import { requireOwner } from "@/lib/server/store-firestore";
import { serverError, jsonNoStore } from "@/lib/server/http";
import { rateLimit, clientIp } from "@/lib/server/rate-limit";
import { getBillingRecord, saveBillingRecord } from "@/lib/server/billing-store";
import { cancelSubscription } from "@/lib/server/razorpay";

export const dynamic = "force-dynamic";

const schema = z.object({
  businessId: z.string().min(1).max(120).optional(),
  immediate: z.boolean().optional(),
});

export async function POST(req: Request) {
  try {
    let uid: string;
    try {
      uid = await requireOwner(req);
    } catch {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    }

    const limited = await rateLimit(`billing-cancel:${uid}:${clientIp(req)}`, 10, 600_000);
    if (!limited.allowed) {
      return NextResponse.json(
        { error: "Too many attempts. Try again shortly." },
        { status: 429, headers: { "Retry-After": String(limited.retryAfterSeconds) } }
      );
    }

    const parsed = schema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid cancellation request." }, { status: 422 });
    }

    const businesses = await getStore().listBusinessesByOwner(uid);
    const business = parsed.data.businessId
      ? businesses.find((b) => b.id === parsed.data.businessId)
      : businesses[0];
    if (!business) {
      return NextResponse.json({ error: "Business not found." }, { status: 404 });
    }

    const existing = await getBillingRecord(business.id);
    if (!existing || existing.subscriptionId === "pending") {
      return NextResponse.json({ error: "No active subscription found to cancel." }, { status: 404 });
    }
    if (existing.status === "cancelled" || existing.status === "expired") {
      return jsonNoStore({ ok: true, status: existing.status, cancelAtPeriodEnd: false, currentEnd: existing.currentEnd ?? null });
    }

    const cancelAtCycleEnd = !parsed.data.immediate;
    const result = await cancelSubscription(existing.subscriptionId, cancelAtCycleEnd);
    const nextStatus = result.cancelledImmediately ? "cancelled" : existing.status;

    await saveBillingRecord({
      ...existing,
      status: nextStatus,
      cancelAtPeriodEnd: !result.cancelledImmediately,
      updatedAt: new Date().toISOString(),
    });

    return jsonNoStore({
      ok: true,
      status: nextStatus,
      cancelAtPeriodEnd: !result.cancelledImmediately,
      currentEnd: existing.currentEnd ?? null,
    });
  } catch (e) {
    return serverError("billing:cancel", e);
  }
}
