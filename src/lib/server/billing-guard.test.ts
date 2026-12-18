import { afterEach, describe, it, expect, vi } from "vitest";
import { billingAllows, billingEnforced } from "./billing-guard";

vi.mock("./billing-store", () => ({
  getBillingRecord: vi.fn(async (businessId: string) => {
    if (businessId === "paid-cafe") return { status: "active" };
    if (businessId === "paused-cafe") return { status: "paused" };
    if (businessId === "cancelling-future") {
      return { status: "active", cancelAtPeriodEnd: true, currentEnd: new Date(Date.now() + 86_400_000).toISOString() };
    }
    if (businessId === "cancelling-past") {
      return { status: "active", cancelAtPeriodEnd: true, currentEnd: new Date(Date.now() - 86_400_000).toISOString() };
    }
    return null;
  }),
}));

const original = { ...process.env };

afterEach(() => {
  vi.unstubAllEnvs();
  process.env = { ...original };
});

describe("billing guard", () => {
  it("enforces billing by default and blocks unpaid, paused, or expired-cancelling businesses", async () => {
    expect(billingEnforced()).toBe(true);
    await expect(billingAllows("demo-cafe")).resolves.toBe(false);
    await expect(billingAllows("unpaid-cafe")).resolves.toBe(false);
    await expect(billingAllows("paused-cafe")).resolves.toBe(false);
    await expect(billingAllows("cancelling-past")).resolves.toBe(false);
    await expect(billingAllows("cancelling-future")).resolves.toBe(true);
    await expect(billingAllows("paid-cafe")).resolves.toBe(true);
  });

  it("allows disabling enforcement explicitly with BILLING_ENFORCE=0", async () => {
    vi.stubEnv("BILLING_ENFORCE", "0");
    expect(billingEnforced()).toBe(false);
    await expect(billingAllows("unpaid-cafe")).resolves.toBe(true);
  });
});
