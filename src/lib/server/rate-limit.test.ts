import { describe, it, expect } from "vitest";
import { clientIp } from "./rate-limit";

describe("clientIp extraction", () => {
  it("prefers Vercel and Cloudflare platform headers over spoofable client headers", () => {
    const req = new Request("https://stamp.v4stay.com", {
      headers: {
        "x-vercel-forwarded-for": "203.0.113.5",
        "x-real-ip": "1.2.3.4",
        "x-forwarded-for": "9.9.9.9, 198.51.100.2",
      },
    });
    expect(clientIp(req)).toBe("203.0.113.5");
  });

  it("picks the rightmost proxy hop from x-forwarded-for and ignores x-real-ip when forwarded is present", () => {
    const req = new Request("https://stamp.v4stay.com", {
      headers: {
        "x-real-ip": "1.2.3.4",
        "x-forwarded-for": "spoofed.client, 198.51.100.8",
      },
    });
    expect(clientIp(req)).toBe("198.51.100.8");
  });

  it("rejects malformed or injection-like IP header values", () => {
    const req = new Request("https://stamp.v4stay.com", {
      headers: { "x-real-ip": "not-an-ip-injection-key" },
    });
    expect(clientIp(req)).toBe("local");
  });
});
