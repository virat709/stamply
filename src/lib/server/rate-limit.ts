import { logServerError } from "./http";

/** Rate limiting for public write endpoints.
 *
 *  On serverless platforms an in-memory counter is per-instance, which makes
 *  it nearly useless. When Upstash Redis REST credentials are present we use a
 *  shared fixed-window counter there; otherwise we fall back to the in-process
 *  map (local dev, single-instance self-hosting). Set:
 *    UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN
 */

interface LimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

const buckets = new Map<string, number[]>();

function memoryRateLimit(key: string, limit: number, windowMs: number): LimitResult {
  const now = Date.now();
  const hits = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);

  if (hits.length >= limit) {
    buckets.set(key, hits);
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((windowMs - (now - hits[0])) / 1000)),
    };
  }

  hits.push(now);
  buckets.set(key, hits);

  // Keep the map from growing without bound under random-key abuse.
  if (buckets.size > 5_000) {
    for (const [k, v] of buckets) {
      if (!v.length || now - v[v.length - 1] >= windowMs) buckets.delete(k);
    }
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

async function redisRateLimit(
  restUrl: string,
  restToken: string,
  key: string,
  limit: number,
  windowMs: number
): Promise<LimitResult> {
  const redisKey = `ratelimit:${key}`;
  const headers = {
    Authorization: `Bearer ${restToken}`,
    "Content-Type": "application/json",
  };
  const res = await fetch(`${restUrl}/pipeline`, {
    method: "POST",
    headers,
    body: JSON.stringify([
      ["INCR", redisKey],
      ["PTTL", redisKey],
    ]),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Upstash rate limit failed: ${res.status}`);
  const data = (await res.json()) as Array<{ result?: number; error?: string }>;
  const count = Number(data[0]?.result ?? 0);
  let ttl = Number(data[1]?.result ?? -1);

  // First hit in this window — start the expiry.
  if (count === 1 || ttl < 0) {
    await fetch(`${restUrl}/pexpire/${encodeURIComponent(redisKey)}/${windowMs}`, {
      method: "POST",
      headers,
      cache: "no-store",
    });
    ttl = windowMs;
  }

  if (count > limit) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(ttl / 1000)) };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export async function rateLimit(key: string, limit: number, windowMs: number): Promise<LimitResult> {
  const restUrl = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/$/, "");
  const restToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (restUrl && restToken) {
    try {
      return await redisRateLimit(restUrl, restToken, key, limit, windowMs);
    } catch (e) {
      // Never take the site down because the limiter is unreachable.
      logServerError("rate-limit", e);
    }
  }
  return memoryRateLimit(key, limit, windowMs);
}

const IP_PATTERN = /^[0-9a-fA-F:.]{3,45}$/;

function validIp(value?: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed || !IP_PATTERN.test(trimmed)) return null;
  return trimmed;
}

/** Best-effort client IP from platform-injected headers. Prefer Vercel /
 *  Cloudflare edge headers (which cannot be spoofed by callers), then the
 *  rightmost proxy hop in x-forwarded-for, and only fall back to x-real-ip
 *  when x-forwarded-for is absent (and never accept malformed strings). */
export function clientIp(req: Request): string {
  const vercel = validIp(req.headers.get("x-vercel-forwarded-for")?.split(",")[0]);
  if (vercel) return vercel;
  const cf = validIp(req.headers.get("cf-connecting-ip"));
  if (cf) return cf;
  const forwarded = req.headers.get("x-forwarded-for")?.split(",") ?? [];
  for (let i = forwarded.length - 1; i >= 0; i--) {
    const hop = validIp(forwarded[i]);
    if (hop) return hop;
  }
  // Only trust x-real-ip when x-forwarded-for is absent (direct proxy setup).
  if (forwarded.length === 0) {
    const real = validIp(req.headers.get("x-real-ip"));
    if (real) return real;
  }
  return "local";
}
