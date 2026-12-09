import { describe, it, expect } from "vitest";
import { businessSaveSchema } from "./schemas";

describe("businessSaveSchema", () => {
  it("normalizes blank and null minSpend to null (never undefined)", () => {
    const parsedBlank = businessSaveSchema.parse({
      id: "cafe-one",
      name: "Cafe One",
      logoUrl: "",
      loyaltyRule: {
        requiredStamps: 10,
        rewardDescription: "Free coffee",
        expiresAt: "",
        minSpend: "",
      },
      profile: {
        address: "12 Main St",
        websiteUrl: "example.com",
      },
    });
    expect(parsedBlank.loyaltyRule.minSpend).toBeNull();
    expect(parsedBlank.loyaltyRule.expiresAt).toBeNull();
    expect(parsedBlank.profile?.websiteUrl).toBe("https://example.com");

    const parsedNull = businessSaveSchema.parse({
      id: "cafe-one",
      name: "Cafe One",
      loyaltyRule: {
        requiredStamps: 8,
        rewardDescription: "Free pastry",
        minSpend: null,
      },
    });
    expect(parsedNull.loyaltyRule.minSpend).toBeNull();
  });
});
