import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import type { Business, BusinessStats, Customer, ReadyRedemption, Review, StampCard, StampToken, VerificationRequest } from "@/lib/types";
import { autoFeedback } from "@/lib/review-feedback";
import {
  businessKey, canonicalPhoneDigits, cardIdFor, customerIdForPhone, newStampCode, normalizePhone,
  OFFER_EXPIRED_MSG, phoneVariants, ruleExpired, safeDecode, stampGuard, tokenDocId,
  TOKEN_TTL_MS, VERIFICATION_TTL_MS, type StampOptions, type Store,
} from "./store";

// Single-file store used when no Firebase service account is configured
// (local development / demo). Serializes writes through Node's event loop,
// so stamp/token mutations are effectively race-free within one process.

const DATA_DIR = path.join(process.cwd(), ".data");
const DATA_FILE = path.join(DATA_DIR, "db.json");

function blank() {
  return {
    businesses: [] as Business[],
    customers: [] as Customer[],
    cards: [] as StampCard[],
    visits: [] as { id: string; customerId: string; businessId: string; timestamp: string; type: "stamp_added" | "reward_redeemed" }[],
    tokens: {} as Record<string, StampToken>,
    reviews: [] as Review[],
    verifications: {} as Record<string, VerificationRequest>,
  };
}

type FileDB = ReturnType<typeof blank>;

function uid(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function now(): string {
  return new Date().toISOString();
}

function read(): FileDB {
  if (globalThis.__loyalkardFileDb) return globalThis.__loyalkardFileDb;
  try {
    if (fsSync.existsSync(DATA_FILE)) {
      const content = fsSync.readFileSync(DATA_FILE, "utf-8");
      if (content.trim()) {
        const parsed = JSON.parse(content);
        globalThis.__loyalkardFileDb = {
          ...blank(),
          ...parsed,
          businesses: Array.isArray(parsed.businesses) ? parsed.businesses : [],
          customers: Array.isArray(parsed.customers) ? parsed.customers : [],
          cards: Array.isArray(parsed.cards) ? parsed.cards : [],
          visits: Array.isArray(parsed.visits) ? parsed.visits : [],
          tokens: parsed.tokens && typeof parsed.tokens === "object" ? parsed.tokens : {},
          reviews: Array.isArray(parsed.reviews) ? parsed.reviews : [],
          verifications: parsed.verifications && typeof parsed.verifications === "object" ? parsed.verifications : {},
        };
        return globalThis.__loyalkardFileDb!;
      }
    }
  } catch (err) {
    console.error("Error reading db.json:", err);
  }
  return (globalThis.__loyalkardFileDb = blank());
}

let writeChain: Promise<void> = Promise.resolve();

function persist(db: FileDB): Promise<void> {
  globalThis.__loyalkardFileDb = db;
  const payload = JSON.stringify(db, null, 2);
  const run = async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const temp = `${DATA_FILE}.${process.pid}.tmp`;
    await fs.writeFile(temp, payload, "utf-8");
    if (typeof fs.rename === "function") {
      await fs.rename(temp, DATA_FILE);
    } else {
      await fs.writeFile(DATA_FILE, payload, "utf-8");
    }
  };
  writeChain = writeChain.then(run, run);
  return writeChain.catch((err) => {
    console.error("Error writing db.json:", err);
  });
}

declare global {
  var __loyalkardFileDb: FileDB | undefined;
}

function maxStamps(b?: Business | null): number {
  return b?.loyaltyRule.requiredStamps ?? 10;
}

function newOwnerToken(): string {
  return randomBytes(24).toString("hex");
}

async function stampLog(d: FileDB, businessId: string, customerId: string, card: StampCard): Promise<StampCard> {
  const t = now();
  card.currentStamps += 1;
  card.updatedAt = t;
  card.lastStampAt = t;
  d.visits.push({ id: uid(), customerId, businessId, timestamp: t, type: "stamp_added" });
  const c = d.customers.find((x) => x.id === customerId);
  if (c) c.lastVisitedAt = t;
  await persist(d);
  return { ...card };
}

class FileStore implements Store {
  mode = "file" as const;

  async getBusiness(id: string): Promise<Business | null> {
    const lower = (id ?? "").toLowerCase();
    return read().businesses.find((b) => b.id === id || b.id.toLowerCase() === lower) ?? null;
  }
  async listBusinesses(): Promise<Business[]> {
    return read().businesses;
  }
  async listBusinessesByOwner(ownerId: string): Promise<Business[]> {
    return read().businesses.filter((b) => b.ownerId === ownerId);
  }
  async createBusiness(ownerId: string, name: string): Promise<Business> {
    const db = read();
    let id = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "venue";
    while (db.businesses.some((b) => b.id === id)) {
      id = `${name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").slice(0, 24) || "venue"}-${Math.random().toString(36).slice(2, 6)}`;
    }
    const b: Business = {
      id,
      name: name.trim(),
      ownerId,
      loyaltyRule: { requiredStamps: 10, rewardDescription: "Free coffee of your choice", expiresAt: null, minSpend: null },
      profile: { reservationsEnabled: false },
      createdAt: now(),
    };
    db.businesses.push(b);
    await persist(db);
    return b;
  }
  async saveBusiness(b: Business, ownerId: string): Promise<void> {
    const db = read();
    const existing = db.businesses.find((x) => businessKey(x.id) === businessKey(b.id));
    if (!existing) throw new Error("Business not found.");
    if (existing.ownerId && existing.ownerId !== ownerId) throw new Error("Not your business console.");
    // Only update safe mutable fields — never allow mass-assignment of ownerId,
    // id, or createdAt (would let a caller steal or destroy the business).
    existing.name = b.name ?? existing.name;
    const rule = b.loyaltyRule ?? existing.loyaltyRule;
    existing.loyaltyRule = {
      requiredStamps: rule.requiredStamps,
      rewardDescription: rule.rewardDescription,
      expiresAt: rule.expiresAt ?? null,
      minSpend: rule.minSpend ?? null,
    };
    existing.profile = b.profile ?? existing.profile;
    if (b.logoUrl !== undefined) existing.logoUrl = b.logoUrl;
    await persist(db);
  }

  async findCustomerByPhone(phone: string): Promise<Customer | null> {
    const targetCanonical = canonicalPhoneDigits(phone);
    const variants = new Set(phoneVariants(phone));
    const customers = read().customers;
    const idMatch = customers.find((c) => c.id === customerIdForPhone(phone));
    if (idMatch) return idMatch;
    if (targetCanonical.length >= 7) {
      const canonicalMatch = customers.find((c) => canonicalPhoneDigits(c.phoneNumber) === targetCanonical);
      if (canonicalMatch) return canonicalMatch;
    }
    return customers.find((c) => c.phoneNumber && variants.has(normalizePhone(c.phoneNumber))) ?? null;
  }
  async findCustomerByEmail(email: string): Promise<Customer | null> {
    return read().customers.find((c) => (c.email ?? "").toLowerCase() === email.toLowerCase()) ?? null;
  }
  async createCustomer(input: { name?: string; phoneNumber: string }): Promise<Customer> {
    return (await this.registerCustomer(input)).customer;
  }
  async registerCustomer(input: { name?: string; phoneNumber: string }): Promise<{ customer: Customer; created: boolean }> {
    const db = read();
    const phoneNumber = normalizePhone(input.phoneNumber);
    const existing = await this.findCustomerByPhone(phoneNumber);
    if (existing) return { customer: existing, created: false };
    const c: Customer = {
      id: customerIdForPhone(phoneNumber),
      name: input.name || undefined,
      phoneNumber,
      email: "",
      createdAt: now(),
      lastVisitedAt: now(),
    };
    const duplicate = db.customers.find((x) => x.id === c.id);
    if (duplicate) return { customer: duplicate, created: false };
    db.customers.push(c);
    await persist(db);
    return { customer: c, created: true };
  }

  async updateCustomerName(customerId: string, name: string): Promise<void> {
    const trimmed = name.trim();
    if (!trimmed) return;
    const db = read();
    const c = db.customers.find((x) => x.id === customerId);
    if (c) {
      c.name = trimmed;
      await persist(db);
    }
  }

  async getCard(cardId: string): Promise<StampCard | null> {
    const cards = read().cards;
    const direct = cards.find((c) => c.id === cardId);
    if (direct) return direct;
    const decoded = safeDecode(cardId);
    const normalized = decoded.includes("__")
      ? `${decoded.split("__")[0].toLowerCase()}__${decoded.split("__").slice(1).join("__")}`
      : decoded;
    return cards.find((c) => c.id === decoded || c.id === normalized) ?? null;
  }
  async getCardFor(businessId: string, customerId: string): Promise<StampCard | null> {
    const bId = businessKey(businessId);
    return read().cards.find((c) => businessKey(c.businessId) === bId && c.customerId === customerId) ?? null;
  }
  async getOrCreateCard(businessId: string, customerId: string): Promise<StampCard> {
    const db = read();
    const bId = businessKey(businessId);
    let card = db.cards.find((c) => c.id === cardIdFor(bId, customerId));
    if (!card) {
      card = { id: cardIdFor(bId, customerId), businessId: bId, customerId, currentStamps: 0, totalRedemptions: 0, updatedAt: now(), ownerToken: newOwnerToken() };
      db.cards.push(card);
      await persist(db);
    }
    return card;
  }

  async stampWithToken(businessId: string, code: string, customerId: string, maxOverride?: number): Promise<StampCard | string> {
    const db = read();
    const bId = businessKey(businessId);
    const business = db.businesses.find((b) => businessKey(b.id) === bId);
    if (ruleExpired(business?.loyaltyRule)) return OFFER_EXPIRED_MSG;
    const t = db.tokens[tokenDocId(bId, code)];
    if (!t) return "Invalid code. Ask staff for the current code.";
    if (t.used || t.invalidated) return "This code has already been used.";
    if (+new Date(t.expiresAt) < Date.now()) return "This code has expired.";
    const max = maxOverride ?? maxStamps(business);
    let card = db.cards.find((c) => c.id === cardIdFor(bId, customerId));
    if (!card) {
      card = { id: cardIdFor(bId, customerId), businessId: bId, customerId, currentStamps: 0, totalRedemptions: 0, updatedAt: now(), ownerToken: newOwnerToken() };
      db.cards.push(card);
    }
    try {
      // Single-use token is checked above, so duplicate submits can't double-stamp.
      stampGuard(card, max, { skipCooldown: true });
    } catch (e) {
      return (e as Error).message;
    }
    // Consume the token before persisting inside stampLog so the card stamp
    // and token consumption land in one atomic write.
    t.used = true;
    t.usedByCustomerId = customerId;
    return await stampLog(db, bId, customerId, card);
  }

  async addStamp(businessId: string, customerId: string, opts?: StampOptions): Promise<StampCard | string> {
    const db = read();
    const bId = businessKey(businessId);
    const business = db.businesses.find((b) => businessKey(b.id) === bId);
    if (ruleExpired(business?.loyaltyRule)) return OFFER_EXPIRED_MSG;
    const max = opts?.maxStamps ?? maxStamps(business);
    const card = db.cards.find((c) => c.id === cardIdFor(bId, customerId));
    if (!card) return "This customer hasn't joined your stamp card yet — ask them to scan your counter QR first.";
    try {
      stampGuard(card, max, { skipCooldown: opts?.skipCooldown });
    } catch (e) {
      return (e as Error).message;
    }
    return await stampLog(db, bId, customerId, card);
  }

  async requestRewardClaim(businessId: string, cardId: string): Promise<StampCard | string> {
    const db = read();
    const bId = businessKey(businessId);
    const card = db.cards.find((c) => c.id === cardId || businessKey(c.businessId) === bId && c.id === safeDecode(cardId));
    if (!card) return "No stamp card found for this customer.";
    if (businessKey(card.businessId) !== bId) return "This card belongs to a different restaurant.";
    const business = db.businesses.find((b) => businessKey(b.id) === bId);
    if (ruleExpired(business?.loyaltyRule)) return OFFER_EXPIRED_MSG;
    const max = maxStamps(business);
    if (card.currentStamps < max) return `Not enough stamps yet (${card.currentStamps}/${max}).`;
    const t = now();
    card.claimRequestedAt = card.claimRequestedAt ?? t;
    card.updatedAt = t;
    await persist(db);
    return { ...card };
  }

  async listReadyRedemptions(businessId: string): Promise<ReadyRedemption[]> {
    const db = read();
    const bId = businessKey(businessId);
    const business = db.businesses.find((b) => businessKey(b.id) === bId);
    const max = maxStamps(business);
    return db.cards
      .filter((c) => businessKey(c.businessId) === bId && c.currentStamps >= max)
      .map((c): ReadyRedemption => {
        const cust = db.customers.find((x) => x.id === c.customerId);
        return {
          cardId: c.id,
          customerId: c.customerId,
          name: cust?.name || "Loyal Customer",
          phone: cust?.phoneNumber || undefined,
          currentStamps: c.currentStamps,
          totalRedemptions: c.totalRedemptions,
          claimRequestedAt: c.claimRequestedAt ?? null,
          updatedAt: c.updatedAt,
        };
      })
      .sort((a, b) => {
        if (a.claimRequestedAt && !b.claimRequestedAt) return -1;
        if (!a.claimRequestedAt && b.claimRequestedAt) return 1;
        if (a.claimRequestedAt && b.claimRequestedAt) return b.claimRequestedAt.localeCompare(a.claimRequestedAt);
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }

  async redeemReward(businessId: string, cardId: string): Promise<StampCard | string> {
    const db = read();
    const bId = businessKey(businessId);
    const card = await this.getCard(cardId);
    if (!card) return "No stamp card found for this customer.";
    if (businessKey(card.businessId) !== bId) return "This card belongs to a different restaurant.";
    const business = db.businesses.find((b) => businessKey(b.id) === bId);
    if (!business) return "Business not found.";
    if (ruleExpired(business.loyaltyRule)) return OFFER_EXPIRED_MSG;
    const max = maxStamps(business);
    if (card.currentStamps < max) return `Not enough stamps yet (${card.currentStamps}/${max}).`;
    card.currentStamps = 0;
    card.totalRedemptions += 1;
    card.claimRequestedAt = null;
    card.updatedAt = now();
    db.visits.push({ id: uid(), customerId: card.customerId, businessId: bId, timestamp: now(), type: "reward_redeemed" });
    await persist(db);
    return card;
  }

  async createToken(businessId: string): Promise<StampToken> {
    const db = read();
    const bId = businessKey(businessId);
    // Rotate: only the newest unused code may be valid. `invalidated` is not
    // `used` — nobody scanned these, so the console must not say they did.
    for (const [key, t] of Object.entries(db.tokens)) {
      if (businessKey(t.businessId) === bId && !t.used && !t.invalidated) {
        t.invalidated = true;
        db.tokens[key] = t;
      }
    }
    let code = newStampCode();
    while (db.tokens[tokenDocId(bId, code)]) {
      code = newStampCode();
    }
    const t: StampToken = { code, businessId: bId, expiresAt: new Date(Date.now() + TOKEN_TTL_MS).toISOString(), used: false };
    db.tokens[tokenDocId(bId, code)] = t;
    await persist(db);
    return t;
  }
  async getToken(businessId: string, code: string): Promise<StampToken | null> {
    return read().tokens[tokenDocId(businessId, code)] ?? null;
  }

  async createVerification(businessId: string, customerId: string, name: string, phone: string): Promise<VerificationRequest> {
    const db = read();
    const v: VerificationRequest = {
      id: uid(),
      businessId: businessKey(businessId),
      customerId,
      name: name || "Guest",
      phone,
      status: "pending",
      createdAt: now(),
      expiresAt: new Date(Date.now() + VERIFICATION_TTL_MS).toISOString(),
    };
    db.verifications[v.id] = v;
    await persist(db);
    return v;
  }
  async getVerification(id: string): Promise<VerificationRequest | null> {
    return read().verifications[id] ?? null;
  }
  async listPendingVerifications(businessId: string): Promise<VerificationRequest[]> {
    const cutoff = Date.now();
    const bId = businessKey(businessId);
    return Object.values(read().verifications)
      .filter((v) => businessKey(v.businessId) === bId && v.status === "pending" && +new Date(v.expiresAt) >= cutoff)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async approveVerification(businessId: string, id: string): Promise<StampCard | string> {
    const db = read();
    const bId = businessKey(businessId);
    const v = db.verifications[id];
    if (!v || businessKey(v.businessId) !== bId) return "Verification request not found.";
    if (v.status !== "pending") return "This request was already handled.";
    if (+new Date(v.expiresAt) < Date.now()) {
      v.status = "rejected";
      await persist(db);
      return "This request has expired — ask the customer to scan again.";
    }
    // addStamp runs synchronously here and re-checks the cooldown, so a double
    // click cannot grant two stamps.
    const res = await this.addStamp(bId, v.customerId);
    if (typeof res === "string") return res;
    v.status = "approved";
    await persist(db);
    return res;
  }

  async getStats(businessId: string): Promise<BusinessStats> {
    const db = read();
    const bId = businessKey(businessId);
    const cards = db.cards.filter((c) => businessKey(c.businessId) === bId);
    const visits = db.visits.filter((v) => businessKey(v.businessId) === bId);
    const stamps = visits.filter((v) => v.type === "stamp_added").length;
    const redemptions = visits.filter((v) => v.type === "reward_redeemed").length;
    const business = db.businesses.find((b) => businessKey(b.id) === bId);
    const required = maxStamps(business);

    const visitsByCustomer = new Map<string, typeof visits>();
    for (const v of visits) {
      const list = visitsByCustomer.get(v.customerId);
      if (list) list.push(v);
      else visitsByCustomer.set(v.customerId, [v]);
    }

    const customers: Customer[] = [];
    for (const c of db.customers) {
      const card = cards.find((card) => card.customerId === c.id);
      if (card) {
        const customerVisits = (visitsByCustomer.get(c.id) ?? []).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
        const totalStamps = customerVisits.filter((v) => v.type === "stamp_added").length;
        customers.push({
          ...c,
          currentStamps: card.currentStamps,
          totalStamps,
          totalRedemptions: card.totalRedemptions,
          history: customerVisits.map((v) => ({ id: v.id, timestamp: v.timestamp, type: v.type })),
        });
      }
    }
    customers.sort((a, b) => (b.lastVisitedAt ?? "").localeCompare(a.lastVisitedAt ?? ""));
    return {
      totalCustomers: customers.length,
      totalVisits: stamps,
      totalRedemptions: redemptions,
      redemptionRate: Math.min(100, Math.round((redemptions / Math.max(1, stamps / required)) * 100)),
      customers,
    };
  }

  async addReview(businessId: string, input: { rating: number; comment?: string; customerId: string; grantBonus?: boolean }): Promise<{ review: Review; bonus: StampCard | string | null }> {
    const db = read();
    const bId = businessKey(businessId);
    const business = db.businesses.find((b) => businessKey(b.id) === bId);
    const rating = Math.min(5, Math.max(1, Math.round(input.rating)));
    const customer = db.customers.find((c) => c.id === input.customerId) ?? null;
    // Bonus first so the review records whether it actually landed.
    let bonus: StampCard | string | null = null;
    if (rating >= 4 && input.grantBonus !== false) {
      bonus = await this.addStamp(bId, input.customerId, {
        skipCooldown: true,
        maxStamps: business?.loyaltyRule.requiredStamps,
      });
    }
    const review: Review = {
      id: uid(),
      businessId: bId,
      customerId: input.customerId,
      customerName: customer?.name,
      customerContact: (customer?.phoneNumber || customer?.email) || undefined,
      rating,
      comment: input.comment || undefined,
      autoReply: autoFeedback(business?.name ?? "us", rating),
      bonusGranted: bonus !== null && typeof bonus === "object",
      createdAt: now(),
    };
    db.reviews.push(review);
    await persist(db);
    return { review, bonus };
  }
  async listReviews(businessId: string): Promise<Review[]> {
    const bId = businessKey(businessId);
    return read().reviews
      .filter((r) => businessKey(r.businessId) === bId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async getLastReviewFor(businessId: string, customerId: string): Promise<Review | null> {
    const bId = businessKey(businessId);
    return read().reviews
      .filter((r) => businessKey(r.businessId) === bId && r.customerId === customerId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
  }
  async countRecentBonuses(businessId: string, customerId: string, sinceISO: string): Promise<number> {
    const bId = businessKey(businessId);
    return read().reviews.filter(
      (r) => businessKey(r.businessId) === bId && r.customerId === customerId &&
        (r.bonusGranted ?? r.rating >= 4) && r.createdAt >= sinceISO
    ).length;
  }
}

export const fileStore = new FileStore();
