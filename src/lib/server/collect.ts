import { NextResponse } from "next/server";
import { billingAllows } from "./billing-guard";
import { getStore } from "./select";
import { mergeAndSetClaim as setClaim } from "./cards-cookie";
import { businessKey, normalizePhone, ruleExpired, type CollectOutcome } from "./store";

/** The single entry point for the customer join/collect flow:
 *  Auto-approves after details are entered — stamps immediately when a live
 *  single-use counter QR code was scanned, or opens the customer's card
 *  directly. Reward claims are verified by staff when the card is redeemed. */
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
  if (!(await billingAllows(bId))) {
    return NextResponse.json({ error: "This loyalty program is currently inactive." }, { status: 403 });
  }
  const max = business.loyaltyRule.requiredStamps ?? 10;
  const phone = normalizePhone(input.phoneNumber);
  let customer = await store.findCustomerByPhone(phone);
  let created = false;

  if (!customer) {
    if (ruleExpired(business.loyaltyRule)) {
      return NextResponse.json({ error: "This loyalty offer has expired." }, { status: 400 });
    }
    const registered = await store.registerCustomer({ name: input.name, phoneNumber: phone });
    customer = registered.customer;
    created = registered.created;
  }

  let error: string | undefined;
  let status: CollectOutcome["status"] = "registered";
  let card;

  if (input.code) {
    const stamped = await store.stampWithToken(bId, input.code, customer.id, max);
    if (typeof stamped !== "string") {
      card = stamped;
      status = "stamped";
    } else {
      error = stamped;
    }
  }

  if (!card) {
    card = await store.getOrCreateCard(bId, customer.id);
  }

  if (!created && input.name.trim() && (!customer.name || customer.name === "Guest")) {
    await store.updateCustomerName?.(customer.id, input.name.trim());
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
