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
  },
  mkdir: vi.fn(async () => undefined),
  writeFile: vi.fn(async () => undefined),
}));

vi.mock("./select", async () => {
  const { fileStore } = await import("./store-file");
  return { getStore: () => fileStore, hasFirestore: () => false };
});

import { fileStore } from "./store-file";
import { collect } from "./collect";

describe("collect & fast stamp regression checks", () => {
  beforeEach(() => {
    delete (globalThis as { __loyalkardFileDb?: unknown }).__loyalkardFileDb;
  });

  it("auto-approves returning customers with a live counter code and rapid staff stamps", async () => {
    const biz = await fileStore.createBusiness("owner-1", "Bean Counter");
    const t1 = await fileStore.createToken(biz.id);

    // 1. First visit with counter QR code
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

    // 2. Returning customer scans a fresh counter QR (even on another device without cookie) -> auto-approved!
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
    expect(res2.headers.get("set-cookie")).toContain("loyalkard_cards=");

    // 3. Rapid consecutive staff stamps bypass the cooldown
    const rapid = await fileStore.addStamp(biz.id, out1.customerId, { skipCooldown: true });
    expect(typeof rapid).toBe("object");
    if (typeof rapid === "object") {
      expect(rapid.currentStamps).toBe(3);
    }

    // 4. Customer visiting a second cafe for the first time -> auto-approved!
    const biz2 = await fileStore.createBusiness("owner-2", "Roast House");
    const t3 = await fileStore.createToken(biz2.id);
    const res3 = await collect({
      businessId: biz2.id,
      name: "Asha",
      phoneNumber: "9876543210",
      code: t3.code,
      req: new Request("https://stamp.v4stay.com/api/collect", { method: "POST" }),
    });
    const out3 = (await res3.json()) as CollectOutcome;
    expect(out3.status).toBe("stamped");

    // 5. Unrecognized device with NO code and existing card -> requires verification
    const res4 = await collect({
      businessId: biz.id,
      name: "Asha",
      phoneNumber: "9876543210",
      code: null,
      req: new Request("https://stamp.v4stay.com/api/collect", { method: "POST" }),
    });
    const out4 = (await res4.json()) as CollectOutcome;
    expect(out4.status).toBe("pending_verification");
    expect(out4.verificationId).toBeTruthy();

    // 6. Returning customer WITH valid possession cookie and NO code -> opens card directly!
    const cookieHeader = res2.headers.get("set-cookie")?.split(";")[0] ?? "";
    const res5 = await collect({
      businessId: biz.id,
      name: "Asha",
      phoneNumber: "9876543210",
      code: null,
      req: new Request("https://stamp.v4stay.com/api/collect", {
        method: "POST",
        headers: { cookie: cookieHeader },
      }),
    });
    const out5 = (await res5.json()) as CollectOutcome;
    expect(out5.status).toBe("registered");

    // 7. Review right after counter stamp grants 4★+ bonus stamp and records explicit boolean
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
