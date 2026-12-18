import type { SubscriptionStatus } from "./billing-store";

/** Razorpay webhook events we understand, mapped to our local status.
 *  - Authorizing autopay (14-day trial) fires subscription.authenticated -> active.
 *  - Temporary payment failures / pauses map to "paused" so subscription.resumed
 *    or subscription.charged can recover access automatically. */
export const STATUS_BY_EVENT: Record<string, SubscriptionStatus> = {
  "subscription.created": "created",
  "subscription.authenticated": "active",
  "subscription.activated": "active",
  "subscription.charged": "active",
  "subscription.resumed": "active",
  "subscription.pending": "created",
  "subscription.halted": "paused",
  "subscription.paused": "paused",
  "subscription.cancelled": "cancelled",
  "subscription.completed": "expired",
  "subscription.expired": "expired",
};

/** Webhooks can arrive out of order. Never let a late event resurrect an
 *  explicitly cancelled/expired subscription, never downgrade an active or
 *  paused subscription back to created/pending, and allow paused -> active. */
export function canTransition(
  current: SubscriptionStatus | undefined,
  next: SubscriptionStatus
): boolean {
  if (!current) return true;
  if (current === "pending") return next !== "pending";
  if (current === "expired") return false;
  if (current === "cancelled") return next === "expired";
  if (current === "created") return next !== "created";
  if (current === "paused") return next === "active" || next === "cancelled" || next === "expired";
  // Active can stay active (renewal / authenticated -> activated -> charged), pause, cancel, or expire.
  return next !== "pending" && next !== "created";
}

/** A stable key for one webhook delivery. The provider event id is best; when
 *  absent, include the period end so each renewal is distinct. */
export function dedupeKey(input: {
  eventIdHeader?: string | null;
  subscriptionId: string;
  event: string;
  status: SubscriptionStatus;
  currentEnd?: string;
}): string {
  if (input.eventIdHeader && /^[A-Za-z0-9_-]{1,120}$/.test(input.eventIdHeader)) {
    return input.eventIdHeader;
  }
  return `${input.subscriptionId}:${input.event}:${input.status}:${input.currentEnd ?? ""}`;
}
