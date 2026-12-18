"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { QrDownloadButtons } from "@/components/QrDownloadButtons";
import BillingBanner from "@/components/BillingBanner";
import { BILLING_PERIODS, PERIOD_LABELS, PLANS, TRIAL_DAYS, formatINR, type BillingPeriod } from "@/lib/plans";
import { getOwnerIdToken, startTrialCheckout } from "@/lib/razorpay-checkout";
import { escapeCsvField } from "@/lib/csv";
import {
  getBusiness, saveBusiness, addStamp, addStampByContact, redeemReward,
  createStampToken, getStampToken, getBusinessStats, lookupCard,
  listReviews, listReadyRedemptions, getOwnerBusinesses,
} from "@/lib/db";
import { loyaltyRuleSchema, profileSchema } from "@/lib/schemas";
import { whatsappLink } from "@/lib/whatsapp";
import { currentOwner, signOutOwner } from "@/lib/auth";
import { CountUp, Skeleton, Toast, IconChart, IconTicket, IconSparkle, IconWhatsapp, BusinessAvatar } from "@/components/ui";
import { motion, AnimatePresence } from "framer-motion";
import { z } from "zod";
import type { Business, BusinessStats, ReadyRedemption, Review, StampCard, StampToken, Customer, RestaurantType } from "@/lib/types";
import { detectRestaurantType } from "@/lib/types";
import { StampIcon } from "@/components/StampGrid";

// ─── layout constants ─────────────────────────────────────────────────────────
type Tab = "home" | "redeem" | "overview" | "settings";

const inputCls = "w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-base focus:outline-none focus:border-[#d4af37]/60 focus:ring-1 focus:ring-[#d4af37]/40 input-lux touch-manipulation cursor-text";
const cardCls = "lux-card rounded-2xl p-5";

function WhatsappButton({ phone, label = "Chat on WhatsApp", className = "" }: { phone?: string; label?: string; className?: string }) {
  const href = phone ? whatsappLink(phone) : null;
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={phone}
      className={`inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-4 py-2.5 text-sm font-bold text-emerald-200 hover:bg-emerald-500/25 active:scale-[0.98] transition-all touch-manipulation ${className}`}
    >
      <IconWhatsapp size={18} />
      <span>{label}</span>
    </a>
  );
}

// Bottom-nav items
const NAV: { t: Tab; label: string; emoji: string }[] = [
  { t: "home", label: "Home", emoji: "🏠" },
  { t: "redeem", label: "Redeem", emoji: "🎁" },
  { t: "overview", label: "Overview", emoji: "📊" },
  { t: "settings", label: "Settings", emoji: "⚙️" },
];

// ─── Root dashboard ───────────────────────────────────────────────────────────
export default function Dashboard() {
  const params = useParams<{ businessId: string }>();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("home");
  const [business, setBusiness] = useState<Business | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [denied, setDenied] = useState(false);
  const [stats, setStats] = useState<BusinessStats | null>(null);
  const [ownerUid, setOwnerUid] = useState<string | null>(null);
  const [pendingRedeemCount, setPendingRedeemCount] = useState(0);
  const [billing, setBilling] = useState<{
    checked: boolean;
    enforced: boolean;
    status: string;
    period: string | null;
    cancelAtPeriodEnd: boolean;
    currentEnd: string | null;
  }>({ checked: false, enforced: false, status: "none", period: null, cancelAtPeriodEnd: false, currentEnd: null });

  useEffect(() => {
    getBusiness(params.businessId)
      .then((b) => { if (!b) setNotFound(true); setBusiness(b); })
      .catch(() => setNotFound(true));
  }, [params.businessId]);

  useEffect(() => { currentOwner().then(setOwnerUid).catch(() => { }); }, []);

  useEffect(() => {
    if (!business) return;
    let alive = true;
    (async () => {
      const owner = await currentOwner();
      if (!alive) return;
      setOwnerUid(owner);
      // The public API withholds ownerId unless the requester is the owner, so
      // anonymous/other-owner visitors must be checked against the owned list.
      if (!owner || (!business.hasOwner && !business.ownerId)) { setDenied(true); return; }
      let ownedMatch = false;
      if (business.ownerId) {
        if (owner !== business.ownerId) { setDenied(true); return; }
        ownedMatch = true;
      } else {
        try {
          const owned = await getOwnerBusinesses(owner);
          ownedMatch = owned.some((b) => b.id === business.id);
          if (!ownedMatch) { setDenied(true); return; }
        } catch {
          setDenied(true);
          return;
        }
      }

      if (!ownedMatch || !alive) return;
      try {
        const token = await getOwnerIdToken();
        if (!token || !alive) {
          if (alive) setBilling((prev) => ({ ...prev, checked: true }));
          return;
        }
        const res = await fetch("/api/billing/status", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (!res.ok || !alive) {
          if (alive) setBilling((prev) => ({ ...prev, checked: true }));
          return;
        }
        const data = (await res.json()) as {
          enforced?: boolean;
          subscriptions: Array<{
            businessId: string;
            status: string;
            period: string | null;
            cancelAtPeriodEnd?: boolean;
            currentEnd: string | null;
          }>;
        };
        const sub = data.subscriptions.find((s) => s.businessId === business.id);
        if (alive) {
          setBilling({
            checked: true,
            enforced: Boolean(data.enforced),
            status: sub?.status ?? "none",
            period: sub?.period ?? null,
            cancelAtPeriodEnd: Boolean(sub?.cancelAtPeriodEnd),
            currentEnd: sub?.currentEnd ?? null,
          });
        }
      } catch {
        if (alive) setBilling((prev) => ({ ...prev, checked: true }));
      }
    })();
    return () => { alive = false; };
  }, [business]);

  const billingLocked = billing.checked && billing.enforced && billing.status !== "active";

  useEffect(() => {
    if (tab === "overview" && billing.checked && !billingLocked) {
      getBusinessStats(params.businessId).then(setStats).catch(() => setStats(null));
    }
  }, [tab, params.businessId, billing.checked, billingLocked]);

  useEffect(() => {
    if (!business || !billing.checked || billingLocked) return;
    let alive = true;
    const refreshBadge = () => {
      if (document.visibilityState === "hidden") return;
      listReadyRedemptions(business.id)
        .then((items) => { if (alive) setPendingRedeemCount(items.length); })
        .catch(() => {});
    };
    refreshBadge();
    const t = setInterval(refreshBadge, 4_000);
    return () => { alive = false; clearInterval(t); };
  }, [business, billing.checked, billingLocked]);

  // ── error states ──
  if (notFound) return (
    <main className="p-8 text-center">
      <p className="text-neutral-400">Business not found.</p>
      <Link href="/" className="mt-3 inline-block text-sm text-[#d4af37] hover:underline">← Back home</Link>
    </main>
  );
  if (denied) return (
    <main className="flex-1 flex items-center justify-center px-4">
      <div className="lux-card rounded-[30px] p-8 max-w-sm text-center">
        <div className="text-4xl">🔒</div>
        <h1 className="mt-3 text-xl font-bold" style={{ fontFamily: "var(--font-display)" }}>
          This console belongs to another restaurant
        </h1>
        <p className="mt-2 text-sm text-neutral-400">Sign in with the account that owns it.</p>
        <button onClick={async () => { await signOutOwner(); router.push("/login"); }}
          className="btn-gold mt-6 rounded-full px-6 py-3 font-bold w-full">
          Sign in to my console
        </button>
        <Link href="/" className="mt-4 inline-block text-sm text-neutral-400 hover:text-neutral-300">← Back home</Link>
      </div>
    </main>
  );
  if (!business || !billing.checked) return <main className="p-8 text-center text-neutral-400">Loading your console…</main>;

  return (
    // pb-20 leaves room for the fixed bottom nav bar
    <main className="flex-1 flex flex-col pb-20">
      {/* ── top header ── */}
      <header className="sticky top-0 z-30 flex items-center gap-3 px-4 py-3
                         bg-[#0d0c14]/90 backdrop-blur border-b border-white/[0.06]">
        <BusinessAvatar name={business.name} logoUrl={business.logoUrl} size={36} />
        <div className="min-w-0 flex-1">
          <p className="text-[9px] tracking-[0.35em] uppercase text-[#d4af37] leading-none">Owner Console</p>
          <h1 className="mt-0.5 text-base font-extrabold tracking-tight truncate"
            style={{ fontFamily: "var(--font-display)" }}>{business.name}</h1>
        </div>
        <button
          type="button"
          onClick={async () => { if (ownerUid) await signOutOwner(); router.push("/login"); }}
          className="btn-ghost shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold text-neutral-400">
          {ownerUid ? "Sign out" : "Sign in"}
        </button>
      </header>

      {/* ── page content ── */}
      <div className="flex-1 px-4 pt-4 max-w-lg mx-auto w-full">
        {billingLocked ? (
          <TrialActivationGate
            businessId={business.id}
            businessName={business.name}
            currentStatus={billing.status}
            onActivated={(currentEnd) =>
              setBilling((prev) => ({
                ...prev,
                checked: true,
                enforced: true,
                status: "active",
                cancelAtPeriodEnd: false,
                currentEnd,
              }))
            }
          />
        ) : (
          <>
            <BillingBanner businessId={params.businessId} />
            <AnimatePresence mode="wait">
              <motion.div
                key={tab}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: "easeOut" }}
              >
                {tab === "home" && <HomeTab business={business} onSaved={setBusiness} />}
                {tab === "redeem" && (
                  <RedeemPanel
                    business={business}
                    onCountChange={setPendingRedeemCount}
                  />
                )}
                {tab === "overview" && (
                  <Overview
                    stats={stats}
                    business={business}
                    onRefreshStats={() => {
                      getBusinessStats(params.businessId).then(setStats).catch(() => {});
                    }}
                  />
                )}
                {tab === "settings" && (
                  <section className="space-y-5 pt-2">
                    <RulesForm business={business} onSaved={setBusiness} />
                    <ProfileForm business={business} onSaved={setBusiness} />
                    <ManualStamp businessId={params.businessId} />
                    <ReviewsPanel businessId={params.businessId} />
                    <SubscriptionPanel
                      businessId={params.businessId}
                      billing={billing}
                      onUpdated={(next) => setBilling((prev) => ({ ...prev, ...next }))}
                    />
                  </section>
                )}
              </motion.div>
            </AnimatePresence>
          </>
        )}
      </div>

      {/* ── bottom navigation bar ── */}
      {!billingLocked && (
        <nav className="fixed bottom-0 inset-x-0 z-40 flex
                        bg-[#111019]/95 backdrop-blur border-t border-white/[0.08]
                        safe-bottom">
          {NAV.map(({ t, label, emoji }) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`relative flex-1 flex flex-col items-center justify-center gap-0.5 py-3
                          text-[10px] font-semibold tracking-wide transition-colors
                          active:scale-95 ${tab === t ? "text-[#d4af37]" : "text-neutral-400"}`}
            >
              <span className="relative text-xl leading-none">
                {emoji}
                {t === "redeem" && pendingRedeemCount > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-emerald-500 text-black text-[10px] font-extrabold grid place-items-center">
                    {pendingRedeemCount}
                  </span>
                )}
              </span>
              {label}
            </button>
          ))}
        </nav>
      )}
    </main>
  );
}

function TrialActivationGate({
  businessId,
  businessName,
  currentStatus,
  onActivated,
}: {
  businessId: string;
  businessName: string;
  currentStatus: string;
  onActivated: (currentEnd: string | null) => void;
}) {
  const [period, setPeriod] = useState<BillingPeriod>("12m");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const plan = PLANS[0];
  const savings = formatINR(plan.prices["6m"] * 2 - plan.prices["12m"]);

  async function activate() {
    setBusy(true);
    setMessage(null);
    try {
      await startTrialCheckout({
        plan,
        period,
        businessId,
        onVerified: ({ currentEnd }) => {
          onActivated(currentEnd);
        },
        onPendingActivation: (msg) => setMessage(msg),
        onError: (msg) => setMessage(msg),
      });
    } catch {
      setMessage("Could not start checkout. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lux-card glow-frame rounded-[28px] p-6 mt-4 text-center">
      <p className="text-[10px] uppercase tracking-[0.35em] text-[#d4af37]">
        {currentStatus === "paused"
          ? "Subscription paused"
          : currentStatus === "cancelled" || currentStatus === "expired"
            ? "Subscription inactive"
            : `${TRIAL_DAYS}-day free trial`}
      </p>
      <h2 className="mt-2 text-2xl font-bold" style={{ fontFamily: "var(--font-display)" }}>
        Activate {businessName}
      </h2>
      <p className="mt-2 text-sm text-neutral-400">
        {currentStatus === "paused"
          ? "Your autopay mandate was paused or a renewal failed. Update your payment method in Razorpay or start a new subscription below."
          : `Authorize Razorpay autopay to unlock your owner console with a ${TRIAL_DAYS}-day free trial. You are not charged until day ${TRIAL_DAYS + 1}, and you can cancel anytime.`}
      </p>

      <div className="mt-6 inline-flex rounded-full border border-white/15 bg-white/5 p-1" role="group" aria-label="Billing period">
        {BILLING_PERIODS.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setPeriod(option)}
            aria-pressed={period === option}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
              period === option ? "btn-gold" : "text-neutral-400 hover:text-neutral-100"
            }`}
          >
            {PERIOD_LABELS[option]}
            {option === "12m" && <span className="ml-1.5 text-[11px]">Save {savings}</span>}
          </button>
        ))}
      </div>

      <p className="mt-5 text-3xl font-black text-neutral-100">{formatINR(plan.prices[period])}</p>
      <p className="mt-1 text-xs text-neutral-400">
        billed {PERIOD_LABELS[period].toLowerCase()} after {TRIAL_DAYS}-day trial · UPI Autopay, card or eMandate
      </p>

      <button
        type="button"
        onClick={activate}
        disabled={busy}
        className="btn-gold mt-6 w-full rounded-full px-5 py-3.5 text-sm font-bold transition disabled:opacity-60"
      >
        {busy ? "Starting checkout…" : `Start ${TRIAL_DAYS}-day free trial`}
      </button>

      {message && (
        <p role="status" className="mt-4 rounded-xl border border-[#d4af37]/25 bg-[#d4af37]/[0.08] px-4 py-3 text-xs text-neutral-200">
          {message}
        </p>
      )}

      <p className="mt-4 text-xs text-neutral-400">
        <Link href="/pricing" className="text-[#d4af37] underline underline-offset-2">
          View full plan details
        </Link>
      </p>
    </div>
  );
}

// ─── Home tab: Counter QR + Join in our Community ─────────────────────────────
function HomeTab({ business, onSaved }: { business: Business; onSaved: (b: Business) => void }) {
  return (
    <div className="space-y-5 pt-2">
      <CounterQrCard businessId={business.id} size={260} prominent />
      <CommunityQrCard business={business} onSaved={onSaved} />
    </div>
  );
}

// ─── Counter QR card ──────────────────────────────────────────────────────────
function CounterQrCard({ businessId, size = 220, prominent = false }: {
  businessId: string; size?: number; prominent?: boolean;
}) {
  const [token, setToken] = useState<StampToken | null>(null);
  const [busy, setBusy] = useState(false);
  const [counterQrEl, setCounterQrEl] = useState<SVGSVGElement | null>(null);
  const [toast, setToast] = useState<{ msg: string; kind?: "ok" | "error" } | null>(null);
  const [origin] = useState(() => (typeof window !== "undefined" ? window.location.origin : ""));

  const generate = useCallback(async () => {
    setBusy(true);
    try {
      const freshToken = await createStampToken(businessId);
      if (!freshToken || !freshToken.code) {
        throw new Error("Could not mint new token. Try again.");
      }
      setToken(freshToken);
      setToast({ msg: `Fresh QR code ready: ${freshToken.code}` });
    } catch (e) {
      setToast({ msg: (e as Error).message || "Could not generate code", kind: "error" });
    } finally {
      setBusy(false);
    }
  }, [businessId]);

  // Auto-generate code on mount so the cashier never sees an empty box.
  // Deferred to a timeout so the effect does not synchronously set state.
  useEffect(() => {
    const id = setTimeout(() => { void generate(); }, 0);
    return () => clearTimeout(id);
  }, [generate]);

  // Poll for token usage (detect when a customer scans and collects a stamp).
  // Slower while the tab is hidden, and never rotate a code the cashier isn't
  // looking at — that only creates codes that can expire unseen.
  const tokenCode = token?.code;
  const tokenUsed = !!token?.used;
  const tokenInactive = tokenUsed || !!token?.invalidated;
  useEffect(() => {
    if (!tokenCode || tokenInactive) return;
    let stopped = false;
    const tick = async () => {
      if (stopped || document.visibilityState === "hidden") return;
      try {
        const fresh = await getStampToken(businessId, tokenCode);
        if (fresh?.used) {
          setToken({ ...fresh });
          setToast({ msg: "✓ Customer collected stamp! Rotating QR code…" });
          // Automatically rotate the QR code immediately after scan completes
          setTimeout(() => {
            void generate();
          }, 250);
        } else if (fresh?.invalidated) {
          setToken({ ...fresh });
          setToast({ msg: "Code refreshed — this one was retired." });
        } else if (fresh && +new Date(fresh.expiresAt) <= Date.now()) {
          // A counter code is only valid for five minutes. Rotate it before a
          // customer scans a dead QR.
          setToast({ msg: "Code expired — minting a fresh one…" });
          void generate();
        }
      } catch {
        /* ignore network poll glitches */
      }
    };
    const t = setInterval(tick, 2_000);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [businessId, tokenCode, tokenInactive, generate]);

  const qrUrl = token?.code ? `${origin || ""}/b/${businessId}?collect=${token.code}` : "";

  return (
    <div className={prominent
      ? "lux-card rounded-3xl p-6 flex flex-col items-center text-center"
      : `${cardCls} flex flex-col items-center text-center`}>

      {/* header row */}
      <div className="w-full flex items-center justify-between mb-3">
        <div className="text-left">
          <p className="text-[9px] tracking-[0.3em] uppercase text-[#d4af37]">Counter QR</p>
          <p className="text-xs text-neutral-400 mt-0.5">Single-use · Changes every refresh</p>
        </div>
        <button
          type="button"
          onClick={generate}
          disabled={busy}
          className="btn-gold rounded-full px-4 py-2 text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-60 shadow-md transition-all active:scale-95"
        >
          <span className={busy ? "animate-spin" : ""}>🔁</span> {busy ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {!token ? (
        <div className="py-12 flex flex-col items-center">
          <div className="h-44 w-44 rounded-2xl bg-white/5 animate-pulse flex items-center justify-center">
            <span className="text-2xl animate-spin">⏳</span>
          </div>
          <p className="text-xs text-neutral-400 mt-3">Minting fresh counter QR code…</p>
        </div>
      ) : (
        <>
          <div className={`bg-white rounded-2xl p-4 transition-all duration-300 ${tokenInactive ? "opacity-35 grayscale scale-95" : "pulse-ring"}`}>
            <QRCodeSVG
              ref={setCounterQrEl}
              value={qrUrl}
              size={size}
            />
          </div>

          <p className={`mt-4 font-mono text-2xl tracking-[0.35em] font-bold
                         ${tokenInactive ? "text-neutral-400 line-through" : "text-[#f0d98c]"}`}>
            {token.code}
          </p>

          {tokenInactive ? (
            <div className="mt-2.5 space-y-2">
              {tokenUsed ? (
                <p className="text-sm text-emerald-300 font-semibold flex items-center justify-center gap-1.5">
                  <span>✓</span> Stamp collected by customer!
                </p>
              ) : (
                <p className="text-sm text-neutral-300 font-semibold flex items-center justify-center gap-1.5">
                  <span>↻</span> Code refreshed — no stamp was collected.
                </p>
              )}
              <button
                type="button"
                onClick={generate}
                className="btn-gold rounded-full px-5 py-2 text-xs font-bold mt-1 shadow-lg inline-flex items-center gap-1.5"
              >
                <span>🔁</span> Generate Next QR Code
              </button>
            </div>
          ) : (
            <div className="mt-1.5 flex items-center justify-center gap-2 text-xs text-neutral-400">
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>Ready for customer scan · Tap Refresh to change code</span>
            </div>
          )}

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                if (!qrUrl) return;
                try {
                  await navigator.clipboard.writeText(qrUrl);
                  setToast({ msg: "Customer scan link copied!" });
                } catch {
                  setToast({ msg: "Could not copy", kind: "error" });
                }
              }}
              className="btn-ghost rounded-full px-3 py-1.5 text-[11px] font-semibold text-neutral-300 flex items-center gap-1"
            >
              📋 Copy scan link
            </button>
            <a
              href={qrUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-ghost rounded-full px-3 py-1.5 text-[11px] font-semibold text-neutral-300 flex items-center gap-1"
            >
              ↗ Test scan
            </a>
          </div>

          <QrDownloadButtons
            svg={counterQrEl}
            filenameBase={`loyalkard-counter-qr-${businessId}`}
            onDone={(m, k) => setToast({ msg: m, kind: k })}
          />
        </>
      )}
      <Toast toast={toast} onDone={() => setToast(null)} />
    </div>
  );
}

// ─── Join in our Community QR Card ───────────────────────────────────────────
function CommunityQrCard({ business, onSaved }: { business: Business; onSaved: (b: Business) => void }) {
  const currentLink = business.profile?.communityUrl || "";
  const [linkInput, setLinkInput] = useState(currentLink);
  const [editing, setEditing] = useState(!currentLink);
  const [saving, setSaving] = useState(false);
  const [qrEl, setQrEl] = useState<SVGSVGElement | null>(null);
  const [toast, setToast] = useState<{ msg: string; kind?: "ok" | "error" } | null>(null);

  // Auto-prepend https:// if missing
  function formatLink(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed) return "";
    return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  }

  async function saveLink(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const formatted = formatLink(linkInput);
    if (!formatted) {
      setToast({ msg: "Please enter a valid link", kind: "error" });
      return;
    }
    setSaving(true);
    try {
      const updated: Business = {
        ...business,
        profile: {
          ...(business.profile ?? {}),
          communityUrl: formatted,
        },
      };
      await saveBusiness(updated);
      onSaved(updated);
      setEditing(false);
      setToast({ msg: "Community link saved! QR generated ✓" });
    } catch (err) {
      setToast({ msg: (err as Error).message || "Could not save link", kind: "error" });
    } finally {
      setSaving(false);
    }
  }

  async function copyLink() {
    if (!currentLink) return;
    try {
      await navigator.clipboard.writeText(currentLink);
      setToast({ msg: "Link copied to clipboard!" });
    } catch {
      setToast({ msg: "Failed to copy", kind: "error" });
    }
  }

  return (
    <div className={cardCls}>
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <span className="text-xl">👥</span>
          <div>
            <h2 className="font-bold text-sm">Join in our Community</h2>
            <p className="text-[11px] text-neutral-400">WhatsApp, Instagram, Telegram, or any social link</p>
          </div>
        </div>
        {currentLink && !editing && (
          <button
            type="button"
            onClick={() => { setLinkInput(currentLink); setEditing(true); }}
            className="btn-ghost rounded-full px-3 py-1 text-xs font-semibold text-neutral-400"
          >
            Edit link
          </button>
        )}
      </div>

      {editing ? (
        <form onSubmit={saveLink} className="mt-3 space-y-3">
          <p className="text-xs text-neutral-400">
            Paste your community or social link below to generate a QR code for posters and tables:
          </p>
          <input
            value={linkInput}
            onChange={(e) => setLinkInput(e.target.value)}
            placeholder="e.g. https://chat.whatsapp.com/... or https://instagram.com/..."
            className={inputCls}
          />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving || !linkInput.trim()}
              className="btn-gold flex-1 rounded-full py-2.5 font-bold text-xs disabled:opacity-50"
            >
              {saving ? "Saving…" : "Generate Community QR"}
            </button>
            {currentLink && (
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="btn-ghost rounded-full px-4 py-2.5 text-xs font-semibold"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      ) : (
        <div className="mt-4 flex flex-col items-center">
          <div className="bg-white rounded-2xl p-3 shadow-md">
            <QRCodeSVG ref={setQrEl} value={currentLink} size={180} />
          </div>

          <p className="mt-3 text-xs text-[#f0d98c] font-medium max-w-[260px] truncate text-center">
            {currentLink}
          </p>

          <div className="mt-2.5 flex gap-2">
            <button
              type="button"
              onClick={copyLink}
              className="btn-ghost rounded-full px-3.5 py-1.5 text-xs font-semibold flex items-center gap-1.5"
            >
              📋 Copy link
            </button>
            <a
              href={currentLink}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-ghost rounded-full px-3.5 py-1.5 text-xs font-semibold flex items-center gap-1.5"
            >
              ↗ Open
            </a>
          </div>

          <QrDownloadButtons
            svg={qrEl}
            filenameBase={`loyalkard-community-qr-${business.id}`}
            onDone={(m, k) => setToast({ msg: m, kind: k })}
          />
          <p className="text-[10px] text-neutral-400 mt-2">Print for table tents or entrance posters</p>
        </div>
      )}

      <Toast toast={toast} onDone={() => setToast(null)} />
    </div>
  );
}

// ─── Manual stamp (shared by Overview & Settings) ───────────────────────────
function ManualStamp({ businessId, onStamped }: { businessId: string; onStamped?: () => void }) {
  const [lookup, setLookup] = useState("");
  const [msg, setMsg] = useState<{ text: string; kind: "ok" | "error" } | null>(null);
  const [busy, setBusy] = useState(false);

  async function doStamp() {
    if (!lookup.trim()) { setMsg({ text: "Enter a phone number or email.", kind: "error" }); return; }
    setBusy(true);
    setMsg(null);
    try {
      const res = await addStampByContact(businessId,
        lookup.includes("@") ? { email: lookup.trim() } : { phone: lookup.trim() });
      const isErr = /not found|hasn't joined|already|wait|redeem|enter/i.test(res.message);
      setMsg({ text: res.message, kind: isErr ? "error" : "ok" });
      if (!isErr) onStamped?.();
    } catch (e) {
      setMsg({ text: (e as Error).message || "Could not add stamp. Try again.", kind: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cardCls}>
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-bold">Quick manual stamp</h2>
          <p className="text-sm text-neutral-400 mt-0.5">Look up a customer by phone or email and tap to stamp instantly.</p>
        </div>
        {lookup && (
          <button
            type="button"
            onClick={() => { setLookup(""); setMsg(null); }}
            className="text-xs text-neutral-400 hover:text-neutral-200 shrink-0"
          >
            Clear
          </button>
        )}
      </div>
      <div className="mt-3 flex gap-2">
        <input
          value={lookup}
          onChange={(e) => setLookup(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); doStamp(); } }}
          placeholder="Phone or email"
          className={`${inputCls} flex-1`}
          disabled={busy}
        />
        <button
          type="button"
          className="btn-gold shrink-0 rounded-full px-5 py-3 font-bold text-sm disabled:opacity-50 active:scale-95 transition-transform"
          onClick={doStamp}
          disabled={busy}
        >
          {busy ? "Adding…" : "+1 Stamp"}
        </button>
      </div>
      {msg && (
        <p className={`mt-3 text-sm font-medium ${msg.kind === "error" ? "text-red-400" : "text-emerald-300"}`}>
          {msg.text}
        </p>
      )}
    </div>
  );
}

// ─── Customer History Item Card ───────────────────────────────────────────────
function CustomerCardItem({
  customer,
  requiredStamps,
  onQuickStamp,
  stamping,
}: {
  customer: Customer;
  requiredStamps: number;
  onQuickStamp: (customerId: string) => Promise<void>;
  stamping: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const history = customer.history || [];
  const curStamps = customer.currentStamps ?? 0;
  const totalStamps = customer.totalStamps ?? curStamps;
  const totalRedeemed = customer.totalRedemptions ?? 0;
  const cardFull = curStamps >= requiredStamps;

  return (
    <li className="py-4 space-y-2.5">
      {/* top row: name, contact, +1 stamp */}
      <div className="flex justify-between items-start gap-2">
        <div className="min-w-0">
          <span className="font-semibold text-base text-white block truncate">{customer.name || "Guest"}</span>
          <p className="text-xs text-neutral-400 mt-0.5">{customer.phoneNumber || customer.email || "No contact"}</p>
        </div>
        <div className="flex flex-col items-end gap-1.5 shrink-0">
          <button
            type="button"
            disabled={stamping || cardFull}
            onClick={() => void onQuickStamp(customer.id)}
            className="btn-gold rounded-full px-3.5 py-1.5 text-xs font-bold disabled:opacity-45 active:scale-95 transition-transform"
          >
            {stamping ? "Adding…" : cardFull ? "Reward ready" : "+1 Stamp"}
          </button>
          <span className="text-[11px] text-neutral-400">
            Last: {new Date(customer.lastVisitedAt).toLocaleDateString()}
          </span>
        </div>
      </div>

      {/* big WhatsApp button */}
      {customer.phoneNumber && (
        <WhatsappButton
          phone={customer.phoneNumber}
          label={`WhatsApp · ${customer.phoneNumber}`}
          className="w-full"
        />
      )}

      {/* loyalty metrics row */}
      <div className="flex items-center gap-2 flex-wrap text-xs">
        <span className="rounded-lg bg-[#d4af37]/15 text-[#f0d98c] px-2.5 py-1 font-semibold border border-[#d4af37]/30">
          🎯 {curStamps}/{requiredStamps} stamps
        </span>
        <span className="rounded-lg bg-white/5 text-neutral-300 px-2.5 py-1 border border-white/10">
          ⭐ {totalStamps} lifetime stamps
        </span>
        {totalRedeemed > 0 && (
          <span className="rounded-lg bg-emerald-400/15 text-emerald-300 px-2.5 py-1 font-semibold border border-emerald-400/30">
            🎁 {totalRedeemed} redeemed
          </span>
        )}
      </div>

      {/* toggle history */}
      <div className="pt-1">
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="text-xs text-[#d4af37] hover:underline flex items-center gap-1 font-medium"
        >
          <span>{expanded ? "▾ Hide history" : `▸ View history (${history.length || totalStamps} visits)`}</span>
        </button>

        <AnimatePresence>
          {expanded && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="mt-2.5 rounded-xl bg-white/[0.03] border border-white/10 p-3 overflow-hidden text-xs space-y-2"
            >
              <div className="flex justify-between text-[10px] uppercase tracking-wider text-neutral-400 pb-1 border-b border-white/10">
                <span>Member since {new Date(customer.createdAt).toLocaleDateString()}</span>
                <span>{history.length} events</span>
              </div>
              {history.length === 0 ? (
                <p className="text-neutral-400 py-1">
                  Active card has {curStamps} stamps ({totalStamps} lifetime stamps earned).
                </p>
              ) : (
                <ul className="divide-y divide-white/5 max-h-48 overflow-y-auto pr-1">
                  {history.map((h, idx) => (
                    <li key={h.id || idx} className="py-1.5 flex justify-between items-center gap-2">
                      <span className={h.type === "reward_redeemed" ? "text-emerald-300 font-medium" : "text-neutral-200"}>
                        {h.type === "reward_redeemed" ? "🎁 Free Reward Redeemed" : "⭐ +1 Stamp Collected"}
                      </span>
                      <span className="text-neutral-400 text-[11px] shrink-0">
                        {new Date(h.timestamp).toLocaleString(undefined, {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </li>
  );
}

// ─── Overview tab ─────────────────────────────────────────────────────────────
function Overview({ stats, business, onRefreshStats }: { stats: BusinessStats | null; business: Business; onRefreshStats: () => void }) {
  const reqStamps = business.loyaltyRule.requiredStamps;
  const [stampingId, setStampingId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; kind?: "ok" | "error" } | null>(null);

  async function handleQuickStamp(customerId: string) {
    setStampingId(customerId);
    try {
      const res = await addStamp(business.id, customerId);
      if (res.error || !res.card) {
        setToast({ msg: res.error ?? "Could not add stamp.", kind: "error" });
      } else {
        setToast({ msg: `Stamp added — ${res.card.currentStamps}/${reqStamps}` });
        onRefreshStats();
      }
    } catch (e) {
      setToast({ msg: (e as Error).message || "Could not add stamp.", kind: "error" });
    } finally {
      setStampingId(null);
    }
  }

  return (
    <section className="pt-2 space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Total Customers" value={stats?.totalCustomers ?? 0} />
        <Stat label="Total Stamps" value={stats?.totalVisits ?? 0} />
        <Stat label="Rewards Claimed" value={stats?.totalRedemptions ?? 0} />
        <Stat label="Redemption Rate" value={stats ? `${stats.redemptionRate}%` : "0%"} />
      </div>

      <ManualStamp businessId={business.id} onStamped={onRefreshStats} />

      <div className={cardCls}>
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-bold flex items-center gap-2 text-base">
              <span className="text-[#d4af37]"><IconChart size={17} /></span> Customers &amp; History
            </h2>
            <p className="text-xs text-neutral-400 mt-0.5">
              {stats?.totalCustomers ?? 0} registered members
            </p>
          </div>
          <button
            type="button"
            disabled={!stats || stats.customers.length === 0}
            onClick={() => {
              if (!stats) return;
              const csv = [
                "id,name,phone,email,currentStamps,totalStamps,totalRedemptions,createdAt,lastVisitedAt",
                ...stats.customers.map((c) =>
                  [
                    escapeCsvField(c.id),
                    escapeCsvField(c.name ?? ""),
                    escapeCsvField(c.phoneNumber ?? ""),
                    escapeCsvField(c.email ?? ""),
                    escapeCsvField(c.currentStamps ?? 0),
                    escapeCsvField(c.totalStamps ?? (c.currentStamps ?? 0)),
                    escapeCsvField(c.totalRedemptions ?? 0),
                    escapeCsvField(c.createdAt),
                    escapeCsvField(c.lastVisitedAt),
                  ].join(",")
                ),
              ].join("\r\n");
              const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
              const a = document.createElement("a");
              a.href = url;
              a.download = `customers-${business.id}.csv`;
              document.body.appendChild(a);
              a.click();
              a.remove();
              setTimeout(() => URL.revokeObjectURL(url), 4000);
            }}
            className="btn-gold rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Export CSV
          </button>
        </div>

        <ul className="mt-4 divide-y divide-white/10 text-sm max-h-[500px] overflow-auto">
          {stats === null ? (
            [0, 1, 2, 3].map((i) => (
              <li key={i} className="py-3 flex justify-between">
                <Skeleton className="h-4 w-36" /><Skeleton className="h-4 w-16" />
              </li>
            ))
          ) : stats.customers.length === 0 ? (
            <li className="py-6 text-center text-neutral-400 text-sm">
              No customers yet — the first stamp brings their profile and stamp count here.
            </li>
          ) : (
            stats.customers.map((c) => (
              <CustomerCardItem
                key={c.id}
                customer={c}
                requiredStamps={reqStamps}
                stamping={stampingId === c.id}
                onQuickStamp={handleQuickStamp}
              />
            ))
          )}
        </ul>
      </div>
      <Toast toast={toast} onDone={() => setToast(null)} />
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className={cardCls + " hover-lift"}>
      <div className="text-2xl font-extrabold text-gold-grad" style={{ fontFamily: "var(--font-display)" }}>
        {typeof value === "number" ? <CountUp value={value} /> : value}
      </div>
      <div className="flex items-center gap-2 mt-1">
        <span className="text-[10px] text-neutral-400 uppercase tracking-[0.2em]">{label}</span>
      </div>
    </div>
  );
}

// ─── Redeem tab: 1-tap completion approval + collapsed manual fallback ────────
function RedeemPanel({
  business,
  onCountChange,
}: {
  business: Business;
  onCountChange: (count: number) => void;
}) {
  const businessId = business.id;
  const reward = business.loyaltyRule.rewardDescription || "the free reward";
  const requiredStamps = business.loyaltyRule.requiredStamps ?? 10;

  const [claims, setClaims] = useState<ReadyRedemption[] | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [contact, setContact] = useState("");
  const [manualCard, setManualCard] = useState<StampCard | null>(null);
  const [checking, setChecking] = useState(false);
  const [msg, setMsg] = useState<{ text: string; kind: "ok" | "error" } | null>(null);

  const loadClaims = useCallback(async () => {
    try {
      const items = await listReadyRedemptions(businessId);
      setClaims(items);
      onCountChange(items.length);
    } catch (e) {
      setClaims([]);
      setMsg({ text: (e as Error).message || "Could not load reward claims.", kind: "error" });
    }
  }, [businessId, onCountChange]);

  useEffect(() => {
    const first = setTimeout(() => { void loadClaims(); }, 0);
    const t = setInterval(() => {
      if (document.visibilityState !== "hidden") void loadClaims();
    }, 2_500);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [loadClaims]);

  async function approveReward(item: ReadyRedemption) {
    setApprovingId(item.customerId);
    setMsg(null);
    try {
      const res = await redeemReward(businessId, item.customerId);
      if (res.error) {
        setMsg({ text: res.error, kind: "error" });
        return;
      }
      setMsg({
        text: `🎉 Reward completed for ${item.name}! ${reward} given — card reset to 0/${requiredStamps}.`,
        kind: "ok",
      });
      await loadClaims();
    } catch (e) {
      setMsg({ text: (e as Error).message || "Could not approve reward. Try again.", kind: "error" });
    } finally {
      setApprovingId(null);
    }
  }

  async function checkManual(query: string) {
    if (!query.trim()) return;
    setManualCard(null);
    setMsg(null);
    setChecking(true);
    try {
      const c = await lookupCard(businessId, query.trim());
      if (c.currentStamps < requiredStamps) {
        setMsg({ text: `Only ${c.currentStamps}/${requiredStamps} stamps — reward not ready yet.`, kind: "error" });
        return;
      }
      setManualCard(c);
      setMsg({ text: `✓ Card verified — ${c.currentStamps}/${requiredStamps} stamps. Tap below to approve.`, kind: "ok" });
    } catch (e) {
      setMsg({ text: (e as Error).message, kind: "error" });
    } finally {
      setChecking(false);
    }
  }

  async function confirmManual() {
    if (!manualCard) return;
    setChecking(true);
    try {
      const res = await redeemReward(businessId, manualCard.customerId);
      if (res.error) {
        setMsg({ text: res.error, kind: "error" });
        return;
      }
      setMsg({ text: `🎉 Done! ${reward} given. Card reset to 0/${requiredStamps}.`, kind: "ok" });
      setManualCard(null);
      setContact("");
      await loadClaims();
    } catch (e) {
      setMsg({ text: (e as Error).message || "Could not redeem. Try again.", kind: "error" });
    } finally {
      setChecking(false);
    }
  }

  return (
    <section className="pt-2 space-y-4">
      <div className={cardCls}>
        <p className="text-[10px] tracking-[0.3em] uppercase text-[#d4af37]">Manager approval</p>
        <h2 className="mt-1 font-bold flex items-center gap-2 text-lg">
          <span className="text-[#d4af37]"><IconTicket size={18} /></span> Reward claims
        </h2>
        <p className="text-sm text-neutral-400 mt-1">
          Customers who completed <strong className="text-[#f0d98c]">{requiredStamps} stamps</strong> appear here automatically. Approve to hand over <strong className="text-[#f0d98c]">{reward}</strong> and reset their card to 0.
        </p>
      </div>

      {msg && (
        <motion.p
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className={`text-sm font-medium rounded-xl px-4 py-3 ${
            msg.kind === "ok" ? "bg-emerald-400/15 text-emerald-200 border border-emerald-400/30" : "bg-red-400/10 text-red-400"
          }`}
        >
          {msg.text}
        </motion.p>
      )}

      {claims === null ? (
        <div className={cardCls + " text-sm text-neutral-400"}>Checking for reward claims…</div>
      ) : claims.length === 0 ? (
        <div className={cardCls + " text-center py-8"}>
          <div className="text-3xl">🎁</div>
          <p className="mt-2 font-semibold">No rewards waiting right now</p>
          <p className="mt-1 text-sm text-neutral-400">
            When a customer fills {requiredStamps}/{requiredStamps} stamps or taps &ldquo;Claim reward&rdquo;, they appear here for 1-tap approval.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {claims.map((item) => (
            <div
              key={item.cardId}
              className={`lux-card rounded-2xl p-5 space-y-3 ${
                item.claimRequestedAt ? "border border-[#d4af37]/50 bg-[#d4af37]/[0.06]" : ""
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-bold text-base text-white truncate">{item.name}</p>
                    {item.claimRequestedAt ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#d4af37]/20 border border-[#d4af37]/40 px-2.5 py-0.5 text-[11px] font-bold text-[#f0d98c]">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#f0d98c] animate-pulse" />
                        Waiting to claim
                      </span>
                    ) : (
                      <span className="rounded-full bg-emerald-400/15 border border-emerald-400/30 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                        Card full
                      </span>
                    )}
                  </div>
                  {item.phone && <p className="text-sm text-neutral-300 mt-0.5">{item.phone}</p>}
                  <p className="text-xs text-neutral-400 mt-1">
                    {item.currentStamps}/{requiredStamps} stamps · {item.totalRedemptions} reward{item.totalRedemptions === 1 ? "" : "s"} claimed before
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  disabled={approvingId === item.customerId}
                  onClick={() => void approveReward(item)}
                  className="w-full rounded-full bg-emerald-500 text-black px-5 py-3.5 font-bold text-sm hover:bg-emerald-400 active:scale-[0.98] transition-all disabled:opacity-50 cursor-pointer touch-manipulation"
                >
                  {approvingId === item.customerId
                    ? "Approving & resetting…"
                    : `✓ Approve reward & reset to 0/${requiredStamps}`}
                </button>
                {item.phone && (
                  <WhatsappButton
                    phone={item.phone}
                    label={`WhatsApp · ${item.phone}`}
                    className="w-full"
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* collapsed manual fallback */}
      <details className={cardCls}>
        <summary className="cursor-pointer text-xs font-semibold text-neutral-400 hover:text-neutral-200 select-none">
          Search customer manually by phone or link (optional)
        </summary>
        <div className="mt-4 space-y-3">
          <div className="flex gap-2">
            <input
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void checkManual(contact); } }}
              placeholder="Phone number, email, or card link"
              className={`${inputCls} flex-1`}
            />
            <button
              type="button"
              onClick={() => void checkManual(contact)}
              disabled={checking}
              className="shrink-0 rounded-full border border-white/15 bg-white/10 px-4 py-3 text-sm font-semibold disabled:opacity-50"
            >
              {checking ? "…" : "Find"}
            </button>
          </div>
          {manualCard && (
            <div className="rounded-2xl border border-emerald-400/30 bg-emerald-400/10 p-4">
              <p className="text-sm text-neutral-200">
                Give them <strong className="text-[#f0d98c]">{reward}</strong> then approve.
              </p>
              <button
                type="button"
                onClick={() => void confirmManual()}
                disabled={checking}
                className="mt-3 w-full rounded-full bg-emerald-500 text-black px-5 py-3 font-bold text-sm hover:bg-emerald-400 active:scale-[0.98] transition-all disabled:opacity-50"
              >
                {checking ? "Confirming…" : `✓ Approve — ${reward} given`}
              </button>
            </div>
          )}
        </div>
      </details>
    </section>
  );
}

// ─── Settings tab contents ────────────────────────────────────────────────────
function RulesForm({ business, onSaved }: { business: Business; onSaved: (b: Business) => void }) {
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; kind?: "ok" | "error" } | null>(null);
  const { register, handleSubmit, formState: { errors } } = useForm<
    z.input<typeof loyaltyRuleSchema>, unknown, z.output<typeof loyaltyRuleSchema>
  >({
    resolver: zodResolver(loyaltyRuleSchema),
    defaultValues: {
      requiredStamps: business.loyaltyRule.requiredStamps,
      rewardDescription: business.loyaltyRule.rewardDescription,
      expiresAt: business.loyaltyRule.expiresAt ?? "",
      minSpend: business.loyaltyRule.minSpend ?? "",
    },
  });
  return (
    <form className={cardCls + " space-y-4"}
      onSubmit={handleSubmit(async (v) => {
        setSaving(true); setToast(null);
        try {
          const updated: Business = {
            ...business,
            loyaltyRule: {
              requiredStamps: Number(v.requiredStamps),
              rewardDescription: v.rewardDescription,
              expiresAt: v.expiresAt || null,
              minSpend: v.minSpend ?? null,
            },
          };
          await saveBusiness(updated);
          onSaved(updated);
          setToast({ msg: "Loyalty rules saved" });
        } catch (e) {
          setToast({ msg: (e as Error).message || "Could not save", kind: "error" });
        } finally { setSaving(false); }
      })}>
      <h2 className="font-bold">Loyalty rules</h2>
      <label className="block text-sm text-neutral-300">
        Required stamps
        <input type="number" {...register("requiredStamps")} className={`${inputCls} mt-1`} />
      </label>
      <label className="block text-sm text-neutral-300">
        Reward description
        <input {...register("rewardDescription")} className={`${inputCls} mt-1`} />
      </label>
      <label className="block text-sm text-neutral-300">
        Expiration date (optional)
        <input type="date" {...register("expiresAt")} className={`${inputCls} mt-1`} />
      </label>
      <label className="block text-sm text-neutral-300">
        Minimum spend (optional · shown at counter)
        <input type="number" step="0.01" {...register("minSpend")} className={`${inputCls} mt-1`} />
      </label>
      {Object.values(errors)[0] && <p className="text-sm text-red-400">{String(Object.values(errors)[0]?.message ?? "")}</p>}
      <Toast toast={toast} onDone={() => setToast(null)} />
      <button disabled={saving} className="btn-gold rounded-full px-6 py-3 font-bold w-full">
        {saving ? "Saving…" : "Save rules"}
      </button>
    </form>
  );
}

const RESTAURANT_TYPES: { type: RestaurantType; label: string; iconLabel: string }[] = [
  { type: "coffee", label: "Café & Coffee", iconLabel: "☕" },
  { type: "pizza", label: "Pizzeria", iconLabel: "🍕" },
  { type: "food", label: "Food & Burgers", iconLabel: "🍔" },
  { type: "juice", label: "Juice & Smoothies", iconLabel: "🧃" },
  { type: "dessert", label: "Bakery & Desserts", iconLabel: "🧁" },
  { type: "bar", label: "Bar & Pub", iconLabel: "🍺" },
  { type: "star", label: "VIP / Star", iconLabel: "⭐" },
];

/** Resize an uploaded logo to a small square PNG data URL. Keeping the logo
 *  in the business record means it works on the public card, the join page and
 *  generated link-preview images without a separate storage bucket. */
async function logoFileToDataUrl(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
    throw new Error("Use a PNG, JPG or WebP image.");
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error("Keep the logo under 5 MB.");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Could not read that image."));
      image.src = objectUrl;
    });

    if (!img.naturalWidth || !img.naturalHeight) {
      throw new Error("Could not read that image.");
    }

    const size = 256;
    const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not process that image.");
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(
      img,
      Math.round((size - width) / 2),
      Math.round((size - height) / 2),
      width,
      height,
    );
    const webp = canvas.toDataURL("image/webp", 0.88);
    return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function ProfileForm({ business, onSaved }: { business: Business; onSaved: (b: Business) => void }) {
  const p = business.profile ?? {};
  const [businessName, setBusinessName] = useState(business.name);
  const [nameError, setNameError] = useState<string | null>(null);
  const [selectedType, setSelectedType] = useState<RestaurantType>(
    p.restaurantType ?? detectRestaurantType(business.name, business.loyaltyRule?.rewardDescription)
  );
  const [logoUrl, setLogoUrl] = useState(business.logoUrl ?? "");
  const [logoError, setLogoError] = useState<string | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; kind?: "ok" | "error" } | null>(null);
  const { register, handleSubmit, setValue, formState: { errors } } = useForm<
    z.input<typeof profileSchema>, unknown, z.output<typeof profileSchema>
  >({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      phone: p.phone ?? "",
      address: p.address ?? "",
      openingHours: p.openingHours ?? "",
      communityUrl: p.communityUrl ?? "",
      websiteUrl: p.websiteUrl ?? "",
      menuUrl: p.menuUrl ?? "",
      googleReviewUrl: p.googleReviewUrl ?? "",
    },
  });
  // The community QR card can save a URL from another part of the dashboard;
  // keep this controlled field in sync instead of showing a stale value.
  useEffect(() => {
    setValue("communityUrl", p.communityUrl ?? "");
  }, [p.communityUrl, setValue]);
  const cleanStr = (s: string | undefined) => (s ? s.trim() : "");

  async function handleLogoFile(file?: File) {
    if (!file) return;
    setLogoError(null);
    setLogoBusy(true);
    try {
      setLogoUrl(await logoFileToDataUrl(file));
    } catch (e) {
      setLogoError((e as Error).message || "Could not process that logo.");
    } finally {
      setLogoBusy(false);
    }
  }

  return (
    <form className={cardCls + " space-y-4"}
      onSubmit={handleSubmit(async (v) => {
        const cleanName = businessName.trim();
        if (!cleanName) {
          setNameError("Enter your café or restaurant name.");
          return;
        }
        setNameError(null);
        setSaving(true); setToast(null);
        try {
          const trimmedLogo = logoUrl.trim();
          const normalizedLogo =
            trimmedLogo && !/^(https?:\/\/|data:image\/)/i.test(trimmedLogo)
              ? `https://${trimmedLogo}`
              : trimmedLogo;
          const updated: Business = {
            ...business,
            name: cleanName,
            logoUrl: normalizedLogo,
            profile: {
              phone: cleanStr(v.phone),
              address: cleanStr(v.address),
              openingHours: cleanStr(v.openingHours),
              communityUrl: cleanStr(v.communityUrl),
              websiteUrl: cleanStr(v.websiteUrl),
              menuUrl: cleanStr(v.menuUrl),
              googleReviewUrl: cleanStr(v.googleReviewUrl),
              restaurantType: selectedType,
              reservationsEnabled: p.reservationsEnabled ?? false,
            },
          };
          await saveBusiness(updated);
          setLogoUrl(normalizedLogo);
          onSaved(updated);
          setToast({ msg: "Profile, logo and stamp style saved" });
        } catch (e) {
          setToast({ msg: (e as Error).message || "Could not save profile", kind: "error" });
        } finally { setSaving(false); }
      })}>
      <h2 className="font-bold">Restaurant profile</h2>
      <p className="text-sm text-neutral-400">Shown on customer stamp cards, join page and community invites.</p>

      <label className="block text-sm text-neutral-300">
        Café / Restaurant name
        <input
          value={businessName}
          onChange={(e) => { setBusinessName(e.target.value); setNameError(null); }}
          maxLength={80}
          placeholder="Ember & Oak Café"
          className={`${inputCls} mt-1`}
        />
        {nameError && <span className="mt-1 block text-xs text-red-400">{nameError}</span>}
      </label>

      {/* Restaurant stamp logo picker */}
      <div className="space-y-2 pt-1">
        <label className="block text-sm font-semibold text-neutral-200">
          Stamp Logo & Venue Type
        </label>
        <p className="text-xs text-neutral-400">
          Choose the custom stamp design displayed on your customer cards:
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
          {RESTAURANT_TYPES.map(({ type, label }) => {
            const isSelected = selectedType === type;
            return (
              <button
                key={type}
                type="button"
                onClick={() => setSelectedType(type)}
                className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold transition-all ${
                  isSelected
                    ? "border-[#d4af37] bg-[#d4af37]/15 text-[#f0d98c] shadow-[0_0_15px_rgba(212,175,55,0.2)]"
                    : "border-white/10 bg-white/5 text-neutral-300 hover:bg-white/10"
                }`}
              >
                <span className="p-1.5 rounded-lg bg-black/40 text-[#f0d98c]">
                  <StampIcon type={type} size={18} />
                </span>
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Business logo — shown on the public card, join page and link previews */}
      <div className="space-y-2 pt-1">
        <label className="block text-sm font-semibold text-neutral-200">Business logo</label>
        <p className="text-xs text-neutral-400">
          Shown on your customer card, join page and shared link previews. A square PNG, JPG or WebP works best.
        </p>
        <div className="flex items-center gap-3">
          <BusinessAvatar name={business.name} logoUrl={logoUrl} size={64} />
          <div className="flex flex-wrap items-center gap-2">
            <label
              className={`cursor-pointer rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-semibold text-neutral-300 transition hover:bg-white/10 ${
                logoBusy ? "pointer-events-none opacity-60" : ""
              }`}
            >
              {logoBusy ? "Processing…" : "Upload logo"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                disabled={logoBusy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  void handleLogoFile(file);
                }}
              />
            </label>
            {logoUrl && (
              <button
                type="button"
                onClick={() => {
                  setLogoUrl("");
                  setLogoError(null);
                }}
                className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-semibold text-neutral-400 transition hover:bg-white/10"
              >
                Remove
              </button>
            )}
          </div>
        </div>
        <input
          value={logoUrl.startsWith("data:") ? "" : logoUrl}
          onChange={(e) => {
            setLogoUrl(e.target.value);
            setLogoError(null);
          }}
          placeholder={logoUrl.startsWith("data:") ? "Uploaded logo in use" : "or paste a logo URL (page display only)"}
          className={`${inputCls} mt-1 text-sm`}
        />
        {logoError && <p className="text-xs text-red-400">{logoError}</p>}
        <p className="text-[11px] text-neutral-400">
          Uploads are resized to 256×256 and used on your page and link previews. Pasted URLs display on the page;
          upload the file for the best preview.
        </p>
      </div>

      <label className="block text-sm text-neutral-300">
        Community / Social link (WhatsApp group, Instagram, etc.)
        <input
          {...register("communityUrl")}
          placeholder="https://chat.whatsapp.com/... or https://instagram.com/..."
          className={`${inputCls} mt-1`}
        />
        <span className="text-[11px] text-neutral-400 mt-1 block">
          Generates the &ldquo;Join in our Community&rdquo; QR code and button.
        </span>
      </label>

      <label className="block text-sm text-neutral-300">
        WhatsApp number
        <input {...register("phone")} placeholder="+1 555 010 2233" className={`${inputCls} mt-1`} />
      </label>
      <label className="block text-sm text-neutral-300">
        Address
        <input {...register("address")} placeholder="12 Bean Street" className={`${inputCls} mt-1`} />
      </label>
      <label className="block text-sm text-neutral-300">
        Opening hours
        <input {...register("openingHours")} placeholder="Mon–Fri 7am–7pm" className={`${inputCls} mt-1`} />
      </label>
      <label className="block text-sm text-neutral-300">
        Website URL (optional)
        <input {...register("websiteUrl")} placeholder="https://…" className={`${inputCls} mt-1`} />
      </label>
      <label className="block text-sm text-neutral-300">
        Menu URL (optional)
        <input {...register("menuUrl")} placeholder="https://…/menu.pdf" className={`${inputCls} mt-1`} />
      </label>
      <label className="block text-sm text-neutral-300">
        Google Maps review link
        <input {...register("googleReviewUrl")}
          placeholder="https://search.google.com/local/writereview?placeid=…"
          className={`${inputCls} mt-1`} />
      </label>
      {Object.values(errors)[0] && <p className="text-sm text-red-400">{String(Object.values(errors)[0]?.message ?? "")}</p>}
      <Toast toast={toast} onDone={() => setToast(null)} />
      <button disabled={saving} className="btn-gold rounded-full px-6 py-3 font-bold w-full">
        {saving ? "Saving…" : "Save profile"}
      </button>
    </form>
  );
}

// ─── Reviews (inside Settings) ────────────────────────────────────────────────
function Stars({ value }: { value: number }) {
  return (
    <span aria-label={`${value} out of 5 stars`}>
      <span className="text-[#d4af37]">{"★".repeat(value)}</span>
      <span className="text-neutral-400">{"★".repeat(5 - value)}</span>
    </span>
  );
}

function ReviewsPanel({ businessId }: { businessId: string }) {
  const [reviews, setReviews] = useState<Review[] | null>(null);
  useEffect(() => {
    listReviews(businessId).then(setReviews).catch(() => setReviews([]));
  }, [businessId]);

  const average = reviews && reviews.length > 0
    ? Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10
    : null;

  return (
    <div className={cardCls}>
      <div className="flex items-center justify-between">
        <h2 className="font-bold flex items-center gap-2">
          <span className="text-[#d4af37]"><IconSparkle size={15} /></span> Reviews
        </h2>
        {average !== null && (
          <div className="text-right">
            <Stars value={Math.round(average)} />
            <p className="text-xs text-neutral-400">{average}/5 · {reviews!.length} review{reviews!.length === 1 ? "" : "s"}</p>
          </div>
        )}
      </div>
      {reviews === null ? (
        <p className="mt-4 text-sm text-neutral-400">Loading…</p>
      ) : reviews.length === 0 ? (
        <p className="mt-4 text-sm text-neutral-400">No reviews yet. Customers leave them from their stamp card.</p>
      ) : (
        <ul className="mt-4 divide-y divide-white/5 text-sm max-h-72 overflow-auto">
          {reviews.map((r) => (
            <li key={r.id} className="py-3">
              <div className="flex justify-between items-start gap-3">
                <div className="min-w-0">
                  <Stars value={r.rating} />
                  <p className="text-xs text-neutral-400 mt-0.5">
                    {[r.customerName, r.customerContact].filter(Boolean).join(" · ") || "Guest"} · {new Date(r.createdAt).toLocaleDateString()}
                  </p>
                </div>
                <span className="text-[10px] uppercase tracking-widest text-neutral-400 shrink-0 mt-1">auto-reply ✓</span>
              </div>
              {r.comment && <p className="mt-2 text-neutral-200">&ldquo;{r.comment}&rdquo;</p>}
              <p className="mt-1.5 text-xs text-[#f0d98c]">↩︎ {r.autoReply}</p>
              {r.customerContact && !r.customerContact.includes("@") && (
                <div className="mt-2.5">
                  <WhatsappButton
                    phone={r.customerContact}
                    label={`WhatsApp · ${r.customerContact}`}
                    className="w-full"
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SubscriptionPanel({
  businessId,
  billing,
  onUpdated,
}: {
  businessId: string;
  billing: { status: string; period: string | null; cancelAtPeriodEnd: boolean; currentEnd: string | null };
  onUpdated: (next: { status: string; cancelAtPeriodEnd: boolean; currentEnd: string | null }) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; kind: "ok" | "error" } | null>(null);

  if (billing.status === "none") return null;

  const periodLabel = billing.period === "6m" ? "6 months" : billing.period === "12m" ? "Yearly" : "Single Owner";
  const dateLabel = billing.currentEnd ? new Date(billing.currentEnd).toLocaleDateString("en-IN") : null;

  async function handleCancel() {
    setBusy(true);
    setMsg(null);
    try {
      const token = await getOwnerIdToken();
      if (!token) {
        setMsg({ text: "Sign in again to manage your subscription.", kind: "error" });
        return;
      }
      const res = await fetch("/api/billing/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ businessId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: string;
        cancelAtPeriodEnd?: boolean;
        currentEnd?: string | null;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setMsg({ text: data.error ?? "Could not cancel subscription.", kind: "error" });
        return;
      }
      onUpdated({
        status: data.status ?? "cancelled",
        cancelAtPeriodEnd: Boolean(data.cancelAtPeriodEnd),
        currentEnd: data.currentEnd ?? billing.currentEnd,
      });
      setConfirming(false);
      setMsg({
        text: data.cancelAtPeriodEnd
          ? "Auto-renewal cancelled. You keep access until the end of your current period."
          : "Subscription cancelled. You will not be charged again.",
        kind: "ok",
      });
    } catch {
      setMsg({ text: "Could not cancel subscription. Try again.", kind: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cardCls + " space-y-3"}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold">Subscription &amp; autopay</h2>
        <span className="rounded-full border border-[#d4af37]/30 bg-[#d4af37]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#f0d98c] capitalize">
          {billing.cancelAtPeriodEnd ? "Cancelling" : billing.status}
        </span>
      </div>
      <p className="text-xs text-neutral-400">
        Plan: <span className="text-neutral-200 font-medium">{periodLabel}</span>
        {dateLabel
          ? billing.cancelAtPeriodEnd
            ? ` · access ends ${dateLabel}`
            : ` · next billing ${dateLabel}`
          : ""}
      </p>

      {billing.status === "active" && !billing.cancelAtPeriodEnd && (
        confirming ? (
          <div className="rounded-xl border border-red-400/30 bg-red-400/10 p-3 space-y-2.5">
            <p className="text-xs text-red-200">
              Cancel Razorpay autopay? You will not be charged on the next renewal date.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleCancel}
                className="flex-1 rounded-full bg-red-500/90 px-4 py-2 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-50"
              >
                {busy ? "Cancelling…" : "Confirm cancel"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirming(false)}
                className="btn-ghost rounded-full px-4 py-2 text-xs font-semibold"
              >
                Keep plan
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-neutral-300 hover:border-red-400/40 hover:text-red-300 transition"
          >
            Cancel subscription
          </button>
        )
      )}

      {msg && (
        <p className={`text-xs font-medium ${msg.kind === "error" ? "text-red-400" : "text-emerald-300"}`}>
          {msg.text}
        </p>
      )}
    </div>
  );
}
