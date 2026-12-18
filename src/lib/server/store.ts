import { createHash, randomBytes } from "node:crypto";
import type {
  Business,
  BusinessStats,
  Customer,
  ReadyRedemption,
  Review,
  StampCard,
  StampToken,
  VerificationRequest,
} from "@/lib/types";

// ---------------------------------------------------------------------------
// Server-side trust layer. Every loyalty mutation (stamps, tokens, redemptions,
// verification approvals) happens here — never in the browser — so security
// rules and client checks cannot be bypassed from DevTools.
//
// Two store backends:
//  - "firestore": Firebase Admin SDK (requires FIREBASE_ADMIN_* service-account
//    env vars). Production mode. Admin bypasses rules by design.
//  - "file": single JSON file (.data/db.json). Zero-config local mode so the
//    app runs fully through THIS code even without a service account.
// ---------------------------------------------------------------------------

export const STAMP_COOLDOWN_MS = 3_000;
export const COOLDOWN_MSG = "Stamp already added recently. Please wait a few seconds before adding another.";
export const CARD_FULL_MSG = "Reward already unlocked — redeem it first!";
export const OFFER_EXPIRED_MSG = "This loyalty offer has expired.";
export const VERIFICATION_TTL_MS = 5 * 60_000;
export const TOKEN_TTL_MS = 5 * 60_000;

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Six-character counter code from a CSPRNG (32^6 ≈ 1.07 billion). */
export function newStampCode(): string {
  return Array.from(randomBytes(6), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

export function cardIdFor(businessId: string, customerId: string): string {
  return `${businessId}__${customerId}`;
}

/** One canonical form for a business id. Used for token documents so a
 *  capitalised dashboard URL can never mint a code the join flow can't read. */
export function businessKey(businessId: string): string {
  return (businessId ?? "").trim().toLowerCase();
}

/** Document id for a counter code. Always canonical so mint/read/consume all
 *  agree on the same key. */
export function tokenDocId(businessId: string, code: string): string {
  return `${(code ?? "").trim().toUpperCase()}_${businessKey(businessId)}`;
}

/** Canonical digit string for matching Indian 10-digit, 0-prefixed, and
 *  +91-prefixed numbers identically while keeping other international formats
 *  distinct. */
export function canonicalPhoneDigits(phone?: string): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return digits;
}

/** Known equivalent representations for looking up existing customer records. */
export function phoneVariants(phone?: string): string[] {
  const normalized = normalizePhone(phone);
  const digits = (phone ?? "").replace(/\D/g, "");
  const out = new Set<string>();
  if (normalized) out.add(normalized);
  if (digits.length >= 7) {
    out.add(digits);
    out.add(`+${digits}`);
  }
  if (digits.length === 10) {
    out.add(`91${digits}`);
    out.add(`+91${digits}`);
    out.add(`0${digits}`);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    const ten = digits.slice(1);
    out.add(ten);
    out.add(`91${ten}`);
    out.add(`+91${ten}`);
  } else if (digits.length === 12 && digits.startsWith("91")) {
    const ten = digits.slice(2);
    out.add(ten);
    out.add(`0${ten}`);
  }
  return [...out];
}

/** Deterministic customer id derived from the canonical phone digits. Two
 *  concurrent joins (or +91 / 0 / 10-digit variants) therefore resolve to the
 *  same document instead of creating duplicates. */
export function customerIdForPhone(phone: string): string {
  const canonical = canonicalPhoneDigits(phone) || normalizePhone(phone);
  const digest = createHash("sha256").update(canonical).digest("hex");
  return `c_${digest.slice(0, 24)}`;
}

/** Whether a business loyalty rule's optional `expiresAt` date has passed.
 *  Date-only strings (`YYYY-MM-DD`) remain valid until 23:59:59.999 UTC of that day. */
export function ruleExpired(rule?: { expiresAt?: string | null } | null): boolean {
  const raw = rule?.expiresAt?.trim();
  if (!raw) return false;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T23:59:59.999Z` : raw;
  const ms = +new Date(iso);
  return Number.isFinite(ms) && ms < Date.now();
}

/** decodeURIComponent that never throws on a malformed route param. */
export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function normalizePhone(phone?: string): string {
  return (phone ?? "").replace(/[^0-9+]/g, "");
}

export interface StampOptions {
  skipCooldown?: boolean;
  maxStamps?: number;
}

/** Shared preconditions for granting a stamp. Thrown inside transactions. */
export function stampGuard(
  c: { currentStamps: number; lastStampAt?: string },
  max: number,
  opts?: { skipCooldown?: boolean }
): void {
  if (c.currentStamps >= max) throw new Error(CARD_FULL_MSG);
  if (!opts?.skipCooldown && c.lastStampAt && Date.now() - +new Date(c.lastStampAt) < STAMP_COOLDOWN_MS) {
    throw new Error(COOLDOWN_MSG);
  }
}

export interface CollectOutcome {
  status: "registered" | "stamped" | "pending_verification";
  cardId: string;
  customerId: string;
  verificationId?: string;
  error?: string; // e.g. token expired/used — stamp didn't land
}

export interface Store {
  mode: "file" | "firestore";
  // businesses (owned by owners; identity info is visible to customers on /b)
  getBusiness(id: string): Promise<Business | null>;
  listBusinesses(): Promise<Business[]>;
  listBusinessesByOwner(ownerId: string): Promise<Business[]>;
  createBusiness(ownerId: string, name: string): Promise<Business>;
  saveBusiness(b: Business, ownerId: string): Promise<void>;
  // customers (server-only, never exposed to clients)
  findCustomerByPhone(phone: string): Promise<Customer | null>;
  findCustomerByEmail(email: string): Promise<Customer | null>;
  createCustomer(input: { name?: string; phoneNumber: string }): Promise<Customer>;
  /** Create only if the phone number is unknown. `created: false` means a
   *  concurrent request won the race — the caller must use the returning-
   *  customer (verification) flow, never grant a claim. */
  registerCustomer(input: { name?: string; phoneNumber: string }): Promise<{ customer: Customer; created: boolean }>;
  updateCustomerName?(customerId: string, name: string): Promise<void>;
  // cards + stamps (all mutations atomic server-side)
  getCard(cardId: string): Promise<StampCard | null>;
  getCardFor(businessId: string, customerId: string): Promise<StampCard | null>;
  getOrCreateCard(businessId: string, customerId: string): Promise<StampCard>;
  /** Validate + consume a counter code and apply the stamp in one atomic op. */
  stampWithToken(businessId: string, code: string, customerId: string, maxStamps?: number): Promise<StampCard | string>;
  addStamp(businessId: string, customerId: string, opts?: StampOptions): Promise<StampCard | string>;
  requestRewardClaim(businessId: string, cardId: string): Promise<StampCard | string>;
  listReadyRedemptions(businessId: string): Promise<ReadyRedemption[]>;
  redeemReward(businessId: string, cardId: string): Promise<StampCard | string>;
  // counter tokens
  createToken(businessId: string): Promise<StampToken>;
  getToken(businessId: string, code: string): Promise<StampToken | null>;
  // staff verification of returning customers
  createVerification(businessId: string, customerId: string, name: string, phone: string): Promise<VerificationRequest>;
  getVerification(id: string): Promise<VerificationRequest | null>;
  listPendingVerifications(businessId: string): Promise<VerificationRequest[]>;
  /** Approve + stamp; returns error string when the request/stamp is invalid. */
  approveVerification(businessId: string, id: string): Promise<StampCard | string>;
  // stats + reviews
  getStats(businessId: string): Promise<BusinessStats>;
  /** Review rate limits are enforced by the caller (route). */
  addReview(businessId: string, input: { rating: number; comment?: string; customerId: string; grantBonus?: boolean }): Promise<{ review: Review; bonus: StampCard | string | null }>;
  listReviews(businessId: string): Promise<Review[]>;
  /** Most recent review this customer left for this business. */
  getLastReviewFor(businessId: string, customerId: string): Promise<Review | null>;
  /** Bonus stamps actually granted to this customer at this business inside
   *  the window. Failed bonus attempts must not consume the allowance. */
  countRecentBonuses(businessId: string, customerId: string, sinceISO: string): Promise<number>;
}
