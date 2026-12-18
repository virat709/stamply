import { getBillingRecord } from "./billing-store";

/** Require an active subscription (including an autopay-authenticated 14-day
 *  trial) for console and customer actions. Set BILLING_ENFORCE=0 only to
 *  disable enforcement explicitly. */
export function billingEnforced(): boolean {
  return process.env.BILLING_ENFORCE !== "0";
}

export async function billingAllows(businessId: string): Promise<boolean> {
  if (!billingEnforced()) return true;
  const record = await getBillingRecord(businessId);
  if (record?.status !== "active") return false;
  if (record.cancelAtPeriodEnd && record.currentEnd && +new Date(record.currentEnd) <= Date.now()) {
    return false;
  }
  return true;
}
