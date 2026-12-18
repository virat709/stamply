import { afterEach, describe, it, expect, vi } from "vitest";
import { createHmac } from "node:crypto";
import { verifySubscriptionPaymentSignature, verifyWebhookSignature } from "./razorpay";

const original = { ...process.env };

afterEach(() => {
  vi.unstubAllEnvs();
  process.env = { ...original };
});

function stubConfig() {
  vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_key");
  vi.stubEnv("RAZORPAY_KEY_SECRET", "test_secret");
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "webhook_secret");
}

describe("verifyWebhookSignature", () => {
  it("accepts a correctly signed raw body", () => {
    stubConfig();
    const raw = '{"event":"subscription.charged"}';
    const signature = createHmac("sha256", "webhook_secret").update(raw).digest("hex");
    expect(verifyWebhookSignature(raw, signature)).toBe(true);
  });

  it("rejects a tampered body with the old signature", () => {
    stubConfig();
    const signature = createHmac("sha256", "webhook_secret").update("{}").digest("hex");
    expect(verifyWebhookSignature('{"event":"subscription.charged"}', signature)).toBe(false);
  });

  it("rejects a missing signature or missing webhook secret", () => {
    stubConfig();
    expect(verifyWebhookSignature("{}", null)).toBe(false);
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "");
    expect(verifyWebhookSignature("{}", "anything")).toBe(false);
  });
});

describe("verifySubscriptionPaymentSignature", () => {
  it("accepts a valid payment|subscription HMAC signature", () => {
    stubConfig();
    const paymentId = "pay_123";
    const subscriptionId = "sub_456";
    const signature = createHmac("sha256", "test_secret")
      .update(`${paymentId}|${subscriptionId}`)
      .digest("hex");
    expect(verifySubscriptionPaymentSignature({ paymentId, subscriptionId, signature })).toBe(true);
  });

  it("rejects mismatched payment or subscription ids", () => {
    stubConfig();
    const signature = createHmac("sha256", "test_secret")
      .update("pay_123|sub_456")
      .digest("hex");
    expect(
      verifySubscriptionPaymentSignature({
        paymentId: "pay_999",
        subscriptionId: "sub_456",
        signature,
      })
    ).toBe(false);
  });
});
