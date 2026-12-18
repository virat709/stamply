import { NextResponse } from "next/server";
import { billingAllows } from "@/lib/server/billing-guard";
import { getStore } from "@/lib/server/select";
import { getClaims } from "@/lib/server/cards-cookie";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { serverError } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** Customer taps "Claim Reward" on their full card so managing staff see it
 *  immediately in the Redeem tab. Requires the device possession cookie. */
export async function POST(req: Request) {
  try {
    const limit = await rateLimit(`claim-reward:${clientIp(req)}`, 30, 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Too many attempts. Please wait a moment." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => ({}));
    const cardId = String(body.cardId ?? "");
    if (!cardId) return NextResponse.json({ error: "Missing card id." }, { status: 400 });

    const store = getStore();
    const card = await store.getCard(cardId);
    if (!card) return NextResponse.json({ error: "Stamp card not found." }, { status: 404 });

    const claims = getClaims(req);
    const claim = claims[card.businessId] || claims[card.businessId.toLowerCase()];
    const sameCard = !!claim && (claim.cardId === card.id || claim.cardId.toLowerCase() === card.id.toLowerCase());
    if (!sameCard || !claim || claim.token !== card.ownerToken) {
      return NextResponse.json({ error: "Open this card on your own device to claim your reward." }, { status: 401 });
    }
    if (!(await billingAllows(card.businessId))) {
      return NextResponse.json({ error: "This loyalty program is currently inactive." }, { status: 403 });
    }

    const res = await store.requestRewardClaim(card.businessId, card.id);
    if (typeof res === "string") {
      return NextResponse.json({ error: res }, { status: 400 });
    }
    const out = NextResponse.json({
      ok: true,
      card: {
        id: res.id,
        customerId: res.customerId,
        currentStamps: res.currentStamps,
        totalRedemptions: res.totalRedemptions,
        businessId: res.businessId,
        claimRequestedAt: res.claimRequestedAt ?? null,
      },
    });
    out.headers.set("Cache-Control", "no-store");
    return out;
  } catch (e) {
    return serverError("card:claim-reward", e);
  }
}
