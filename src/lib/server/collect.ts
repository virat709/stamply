import { NextResponse } from "next/server";
import { getStore } from "./select";
import { getClaims, mergeAndSetClaim as setClaim } from "./cards-cookie";
import { businessKey, normalizePhone, type CollectOutcome } from "./store";

/** The single entry point for the customer join/collect flow:
 *  - new customer, new card at this business, valid device claim, or a live
 *    rotating counter QR code -> auto-approved immediately; stamp lands when a
 *    live counter code was scanned.
 *  - returning customer on an unrecognized device with no valid counter QR
 *    -> creates a staff verification request so phone-number lookup alone
 *       never reveals an existing card. */
export async function collect(input: {
  businessId: string;
  name: string;
  phoneNumber: string;
  code: string | null;
  req: Request;
}): Promise<NextResponse> {
  const store = getStore();
  const business = await store.getBusiness(input.businessId);
  if (!business) return NextResponse.json({ error: "This loyalty program doesn't exist." }, { status: 404 });

  const bId = businessKey(business.id); // canonical ID
  const max = business.loyaltyRule.requiredStamps ?? 10;
  const phone = normalizePhone(input.phoneNumber);
  let customer = await store.findCustomerByPhone(phone);
  let created = false;

  if (!customer) {
    // Register only if the number is still unknown. If a simultaneous request
    // won the race, `created` is false and we inspect the card/code below.
    const registered = await store.registerCustomer({ name: input.name, phoneNumber: phone });
    customer = registered.customer;
    created = registered.created;
  }

  let error: string | undefined;
  let status: CollectOutcome["status"] = "registered";

  if (created) {
    // ---- new member ----
    let card;
    if (input.code) {
      const stamped = await store.stampWithToken(bId, input.code, customer.id, max);
      if (typeof stamped === "string") {
        error = stamped;
        card = await store.getOrCreateCard(bId, customer.id);
      } else {
        card = stamped;
        status = "stamped";
      }
    } else {
      card = await store.getOrCreateCard(bId, customer.id);
    }
    const res = NextResponse.json<CollectOutcome>({
      status,
      cardId: card.id,
      customerId: customer.id,
      error,
    });
    res.headers.set("Cache-Control", "no-store");
    grantClaim(input.req, res, card, bId);
    return res;
  }

  // ---- returning phone number ----
  const existingCard = await store.getCardFor(bId, customer.id);
  const claims = getClaims(input.req);
  const claim = claims[bId] || claims[business.id] || claims[bId.toLowerCase()];
  const hasValidClaim = Boolean(
    existingCard?.ownerToken &&
    claim?.token === existingCard.ownerToken &&
    (claim.cardId === existingCard.id || claim.cardId.toLowerCase() === existingCard.id.toLowerCase())
  );
  const firstVisitHere = !existingCard;

  // Scanning a live rotating single-use counter QR proves the customer is at the
  // counter right now — auto-approve & stamp immediately without making staff
  // manually approve every repeat visit.
  if (input.code) {
    const stamped = await store.stampWithToken(bId, input.code, customer.id, max);
    if (typeof stamped !== "string") {
      if (input.name.trim() && (!customer.name || customer.name === "Guest")) {
        await store.updateCustomerName?.(customer.id, input.name.trim());
      }
      const res = NextResponse.json<CollectOutcome>({
        status: "stamped",
        cardId: stamped.id,
        customerId: customer.id,
      });
      res.headers.set("Cache-Control", "no-store");
      grantClaim(input.req, res, stamped, bId);
      return res;
    }
    error = stamped;
  }

  const card = existingCard ?? (await store.getOrCreateCard(bId, customer.id));

  // Same device (valid possession cookie) or first visit to this café -> open
  // card immediately without forcing a verification step.
  if (hasValidClaim || firstVisitHere) {
    if (input.name.trim() && (!customer.name || customer.name === "Guest")) {
      await store.updateCustomerName?.(customer.id, input.name.trim());
    }
    const res = NextResponse.json<CollectOutcome>({
      status: "registered",
      cardId: card.id,
      customerId: customer.id,
      error,
    });
    res.headers.set("Cache-Control", "no-store");
    grantClaim(input.req, res, card, bId);
    return res;
  }

  // Unrecognized device + no valid live counter code -> fall back to staff
  // verification so an existing card can't be opened by phone number alone.
  const verification = await store.createVerification(bId, customer.id, input.name, phone);
  const res = NextResponse.json<CollectOutcome>({
    status: "pending_verification",
    cardId: card.id,
    customerId: customer.id,
    verificationId: verification.id,
    error,
  });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

function grantClaim(
  req: Request,
  res: NextResponse,
  card: { id: string; customerId: string; ownerToken?: string },
  bId: string
) {
  if (!card.ownerToken) return;
  setClaim(req, res, bId, {
    cardId: card.id,
    customerId: card.customerId,
    token: card.ownerToken,
  });
}
