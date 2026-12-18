import { describe, it, expect } from "vitest";
import { PLANS, TRIAL_DAYS, formatINR, toPaise } from "./plans";

describe("plan catalog", () => {
  it("uses the agreed INR prices for the single-owner plan within the ₹15k UPI autopay limit", () => {
    expect(TRIAL_DAYS).toBe(14);
    expect(PLANS.map((p) => [p.id, p.prices])).toEqual([
      ["counter", { "6m": 4999, "12m": 8999 }],
    ]);
    for (const plan of PLANS) {
      expect(plan.prices["6m"]).toBeLessThanOrEqual(15000);
      expect(plan.prices["12m"]).toBeLessThanOrEqual(15000);
    }
  });

  it("formats INR with Indian digit grouping", () => {
    expect(formatINR(8999)).toBe("₹8,999");
  });

  it("converts INR to paise without floating point drift", () => {
    expect(toPaise(4999)).toBe(499900);
    expect(toPaise(8999)).toBe(899900);
  });
});
