import { describe, it, expect, beforeEach, vi } from "vitest";
import type { CollectOutcome } from "./store";

vi.mock("node:fs", () => ({
  default: { existsSync: () => false, readFileSync: () => "" },
  existsSync: () => false,
  readFileSync: () => "",
}));

vi.mock("node:fs/promises", () => ({
  default: {
    mkdir: vi.fn(async () => undefined),
    writeFile: vi.fn(async () => undefined),
    rename: vi.fn(async () => undefined),
  },
  mkdir: vi.fn(async () => undefined),
  writeFile: vi.fn(async () => undefined),
  rename: vi.fn(async () => undefined),
}));

const { billingRecords } = vi.hoisted(() => ({
  billingRecords: new Map<string, { status: string }>(),
}));

vi.mock("./billing-store", () => ({
  getBillingRecord: vi.fn(async (id: string) => billingRecords.get(id) ?? null),
}));

vi.mock("./select", async () => {
  const { fileStore } = await import("./store-file");
  return { getStore: () => fileStore, hasFirestore: () => false };
});

import { fileStore } from "./store-file";
import { collect } from "./collect";

describe("collect, auto-approval, and reward claim regression checks", () => {
  beforeEach(() => {
    delete (globalThis as { __loyalkardFileDb?: unknown }).__loyalkardFileDb;
    billingRecords.clear();
  });

  it("blocks customer collect when the business has no active subscription", async () => {
    const biz = await fileStore.createBusiness("owner-1", "Unpaid Cafe");
    const res = await collect({
      businessId: biz.id,
      name: "Asha",
      phoneNumber: "9876543210",
      code: null,
      req: new Request("https://stamp.v4stay.com/api/collect", { method: "POST" }),
    });
    expect(res.status).toBe(403);
  });

  it("auto-approves visits without manual verification and supports reward claim + reset", async () => {
    const biz = await fileStore.createBusiness("owner-1", "Bean Counter");
    billingRecords.set(biz.id, { status: "active" });
    await fileStore.saveBusiness(
      { ...biz, loyaltyRule: { requiredStamps: 3, rewardDescription: "Free Latte", expiresAt: null, minSpend: null } },
      "owner-1"
    );

    const t1 = await fileStore.createToken(biz.id);

    // 1. First visit with counter QR code -> stamped + cookie
    const res1 = await collect({
      businessId: biz.id,
      name: "Asha",
      phoneNumber: "9876543210",
      code: t1.code,
      req: new Request("https://stamp.v4stay.com/api/collect", { method: "POST" }),
    });
    const out1 = (await res1.json()) as CollectOutcome;
    expect(out1.status).toBe("stamped");
    expect(res1.headers.get("set-cookie")).toContain("loyalkard_cards=");

    // 2. Returning customer scans a fresh counter QR (no cookie needed) -> auto-approved!
    const t2 = await fileStore.createToken(biz.id);
    const res2 = await collect({
      businessId: biz.id,
      name: "Asha",
      phoneNumber: "9876543210",
      code: t2.code,
      req: new Request("https://stamp.v4stay.com/api/collect", { method: "POST" }),
    });
    const out2 = (await res2.json()) as CollectOutcome;
    expect(out2.status).toBe("stamped");

    // 3. Returning customer without a QR code -> auto-approved straight to card (never pending_verification)
    const res3 = await collect({
      businessId: biz.id,
      name: "Asha",
      phoneNumber: "9876543210",
      code: null,
      req: new Request("https://stamp.v4stay.com/api/collect", { method: "POST" }),
    });
    const out3 = (await res3.json()) as CollectOutcome;
    expect(out3.status).toBe("registered");

    // 4. Third stamp fills the card (3/3)
    const full = await fileStore.addStamp(biz.id, out1.customerId, { skipCooldown: true });
    expect(typeof full).toBe("object");
    if (typeof full === "object") {
      expect(full.currentStamps).toBe(3);
    }

    // 5. Customer appears in ready redemptions; tapping Claim Reward sets claimRequestedAt
    const claimed = await fileStore.requestRewardClaim(biz.id, out1.cardId);
    expect(typeof claimed).toBe("object");
    const queue = await fileStore.listReadyRedemptions(biz.id);
    expect(queue).toHaveLength(1);
    expect(queue[0].name).toBe("Asha");
    expect(queue[0].phone).toBe("9876543210");
    expect(queue[0].claimRequestedAt).toBeTruthy();

    // 6. Owner approves completion -> card resets to 0 stamps & increments redemptions
    const redeemed = await fileStore.redeemReward(biz.id, out1.cardId);
    expect(typeof redeemed).toBe("object");
    if (typeof redeemed === "object") {
      expect(redeemed.currentStamps).toBe(0);
      expect(redeemed.totalRedemptions).toBe(1);
      expect(redeemed.claimRequestedAt).toBeNull();
    }
    expect(await fileStore.listReadyRedemptions(biz.id)).toHaveLength(0);

    // 7. Review right after reset grants bonus stamp (card is now 1/3)
    const reviewRes = await fileStore.addReview(biz.id, {
      rating: 5,
      comment: "Great espresso",
      customerId: out1.customerId,
      grantBonus: true,
    });
    expect(reviewRes.bonus).not.toBeNull();
    expect(typeof reviewRes.bonus).toBe("object");
    expect(reviewRes.review.bonusGranted).toBe(true);
  });
});
