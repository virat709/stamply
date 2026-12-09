"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { motion, AnimatePresence } from "framer-motion";
import { getCardWithBusiness, getBusiness, submitReview, getVerificationRequest, claimAfterVerification, requestRewardClaim } from "@/lib/db";
import { celebrate } from "@/lib/confetti";
import { downloadQrPng } from "@/lib/qr";
import { safeUrl } from "@/lib/url";
import { BusinessAvatar, IconSparkle } from "@/components/ui";
import type { SubmitReviewResult, VerificationRequest } from "@/lib/types";
import type { StampCard, Business } from "@/lib/types";
import { detectRestaurantType } from "@/lib/types";
import { StampGrid } from "@/components/StampGrid";

function CardInner() {
  const params = useParams<{ cardId: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const [card, setCard] = useState<StampCard | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [justStamped, setJustStamped] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [initialRating, setInitialRating] = useState(0);
  const [reviewResult, setReviewResult] = useState<SubmitReviewResult | null>(null);
  const [pendingVerification, setPendingVerification] = useState<VerificationRequest | null>(null);
  const [rewardQrEl, setRewardQrEl] = useState<SVGSVGElement | null>(null);
  const [unclaimed, setUnclaimed] = useState(false);
  const [unclaimedBusiness, setUnclaimedBusiness] = useState<Business | null>(null);
  const [businessError, setBusinessError] = useState(false);
  const [claimingReward, setClaimingReward] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [justRedeemed, setJustRedeemed] = useState(false);
  const verifyId = search.get("verify");
  const notice = search.get("notice");

  const loadCard = useCallback(async () => {
    try {
      const data = await getCardWithBusiness(params.cardId);
      if (!data) {
        setNotFound(true);
        return;
      }
      setCard(data.card);
      setBusiness(data.business);
      setBusinessError(false);
      setUnclaimed(false);
      setNotFound(false);
    } catch (e) {
      const status = (e as Error & { status?: number }).status;
      if (status === 404) {
        setNotFound(true);
      } else if (status === 401) {
        setCard(null);
        setUnclaimed(true);
      }
    }
  }, [params.cardId]);

  useEffect(() => {
    let alive = true;
    let notFoundRetries = 0;
    async function load() {
      if (document.visibilityState === "hidden") return;
      try {
        const data = await getCardWithBusiness(params.cardId);
        if (!alive) return;
        if (!data) {
          if (notFoundRetries < 4) {
            notFoundRetries++;
            return;
          }
          setNotFound(true);
          return;
        }
        setCard(data.card);
        setBusiness(data.business);
        setBusinessError(false);
        setUnclaimed(false);
        setNotFound(false);
      } catch (e) {
        if (!alive) return;
        const status = (e as Error & { status?: number }).status;
        if (status === 404) {
          // Grace period: retry 4 times (8s) before declaring 404 in case database write is settling
          if (notFoundRetries < 4) {
            notFoundRetries++;
            return;
          }
          setNotFound(true);
        } else if (status === 401) {
          setCard(null);
          setUnclaimed(true);
        }
      }
    }
    load();
    const t = setInterval(load, 2_000);
    // Refresh immediately when the customer returns to the tab.
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [params.cardId]);

  // If the card is unclaimed on this device, still fetch the café's public info
  // so the customer sees the café name & details rather than a generic screen.
  useEffect(() => {
    if (!unclaimed || unclaimedBusiness || !params.cardId?.includes("__")) return;
    const bId = params.cardId.split("__")[0];
    if (!bId) return;
    getBusiness(bId).then((b) => { if (b) setUnclaimedBusiness(b); }).catch(() => {});
  }, [unclaimed, unclaimedBusiness, params.cardId]);

  useEffect(() => {
    if (!justStamped) return;
    const t = setTimeout(() => setJustStamped(false), 1200);
    return () => clearTimeout(t);
  }, [justStamped]);

  // detect stamp growth and live reward completion between polls
  const prevStamps = useRef<number | null>(null);
  const prevRedemptions = useRef<number | null>(null);
  useEffect(() => {
    if (card) {
      if (prevStamps.current !== null && card.currentStamps > prevStamps.current) setJustStamped(true);
      if (prevRedemptions.current !== null && card.totalRedemptions > prevRedemptions.current && card.currentStamps === 0) {
        setJustRedeemed(true);
        celebrate();
      }
      prevStamps.current = card.currentStamps;
      prevRedemptions.current = card.totalRedemptions;
    }
  }, [card]);

  // poll the staff verification request: while pending show the approval
  // banner; once approved the stamp appears automatically via card polling
  useEffect(() => {
    if (!verifyId) return;
    let cancelled = false;
    async function poll() {
      if (document.visibilityState === "hidden") return;
      try {
        const req = await getVerificationRequest(verifyId!);
        if (cancelled) return;
        if (!req || req.status === "rejected") setPendingVerification(null);
        else if (req.status === "pending") setPendingVerification(req);
        else {
          setPendingVerification(null);
          // Ask the server for our possession cookie — this device now gets
          // its card back (new rules: access only via cookie or owner).
          try {
            const claimed = await claimAfterVerification(verifyId!);
            if (claimed.cardId) {
              setUnclaimed(false);
              await loadCard();
            }
          } catch {
            /* handled by cards-cookie/claim route */
          }
          router.replace(`/card/${params.cardId}`);
        }
      } catch {
        // Network hiccup — keep the current banner and retry on the next tick
        // instead of surfacing an unhandled rejection.
      }
    }
    poll();
    const t = setInterval(poll, 1_500);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [verifyId, params.cardId, router, loadCard]);

  // celebrate once when the reward unlocks live (hook kept BEFORE any early
  // returns so hook order stays stable across renders)
  const wasUnlocked = useRef(false);
  useEffect(() => {
    if (!card) return;
    const unlockedNow = !!business && card.currentStamps >= business.loyaltyRule.requiredStamps;
    if (unlockedNow && !wasUnlocked.current) {
      wasUnlocked.current = true;
      celebrate();
    }
    if (!unlockedNow) wasUnlocked.current = false;
  }, [card, business]);

  if (notFound)
    return (
      <main className="p-8 text-center">
        <p className="text-neutral-400">Stamp card not found.</p>
        <Link href="/" className="mt-3 inline-block text-sm text-[#d4af37] hover:underline">← Back home</Link>
      </main>
    );
  if (!card || !business) {
    if (card && businessError) {
      return (
        <main className="p-8 text-center">
          <p className="text-2xl">📡</p>
          <p className="mt-2 text-sm text-neutral-300 max-w-xs mx-auto">
            We couldn&apos;t load the restaurant details. Your card is safe — check your connection and try again.
          </p>
          <button
            type="button"
            onClick={async () => {
              setBusinessError(false);
              try {
                const b = await getBusiness(card.businessId);
                setBusiness(b);
                setBusinessError(!b);
              } catch {
                setBusinessError(true);
              }
            }}
            className="btn-gold mt-4 rounded-full px-5 py-2 text-xs font-bold"
          >
            Try again
          </button>
        </main>
      );
    }
    if (unclaimed) {
      return (
        <main className="p-8 text-center flex flex-col items-center">
          {unclaimedBusiness && (
            <div className="mb-5 flex flex-col items-center gap-2">
              <BusinessAvatar name={unclaimedBusiness.name} logoUrl={unclaimedBusiness.logoUrl} size={52} />
              <p className="text-[10px] tracking-[0.35em] uppercase text-[#d4af37]">Members Club</p>
              <h1 className="text-xl font-bold" style={{ fontFamily: "var(--font-display)" }}>
                {unclaimedBusiness.name}
              </h1>
              {unclaimedBusiness.profile?.address && (
                <p className="text-xs text-neutral-400">📍 {unclaimedBusiness.profile.address}</p>
              )}
            </div>
          )}
          {pendingVerification ? (
            <>
              <p className="text-2xl">⏳</p>
              <p className="mt-2 text-sm font-semibold text-[#f0d98c]">Waiting for staff approval…</p>
              <p className="mt-1 text-xs text-neutral-400">Your card will open here the moment staff accepts you.</p>
            </>
          ) : (
            <>
              <p className="text-2xl">🔒</p>
              <p className="mt-2 text-sm text-neutral-400 max-w-xs mx-auto">
                This card is private. It opens automatically on the device where you joined — or scan the counter
                code and enter your phone number to open it.
              </p>
              <p className="mt-1 text-xs text-neutral-400">Stamps visible here would let anyone claim your reward — that&apos;s why it&apos;s locked.</p>
              {params.cardId?.includes("__") && (
                <div className="mt-5">
                  <Link
                    href={`/b/${params.cardId.split("__")[0]}`}
                    className="btn-gold inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-bold active:scale-[0.98] transition-transform touch-manipulation cursor-pointer select-none"
                  >
                    📱 Enter phone number to open
                  </Link>
                </div>
              )}
            </>
          )}
        </main>
      );
    }
    return <main className="p-8 text-center text-neutral-400">Loading your card…</main>;
  }

  const max = business.loyaltyRule.requiredStamps;
  const unlocked = card.currentStamps >= max;
  const pct = Math.min(100, Math.round((card.currentStamps / max) * 100));
  const profile = business.profile ?? {};
  const restaurantType = detectRestaurantType(
    business.name,
    business.loyaltyRule?.rewardDescription,
    business.profile?.restaurantType
  );

  const directionsUrl = profile.address
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(profile.address)}`
    : null;

  const whatsappUrl = profile.phone
    ? `https://wa.me/${profile.phone.replace(/\D/g, "")}`
    : null;

  async function handleReviewSubmitted(result: SubmitReviewResult) {
    setReviewOpen(false);
    setReviewResult(result);
    // bonus stamp was applied server-side — refresh the card immediately
    if (result.bonusStamp?.card) setCard((prev) => (prev ? { ...prev, ...result.bonusStamp!.card } : prev));
  }

  const services = [
    safeUrl(profile.communityUrl) && { href: safeUrl(profile.communityUrl)!, label: "Join community", emoji: "👥" },
    safeUrl(profile.websiteUrl) && { href: safeUrl(profile.websiteUrl)!, label: "Website", emoji: "🌐" },
    directionsUrl && { href: directionsUrl, label: "Directions", emoji: "📍" },
    whatsappUrl && { href: whatsappUrl, label: "WhatsApp", emoji: "💬" },
    safeUrl(profile.menuUrl) && { href: safeUrl(profile.menuUrl)!, label: "View menu", emoji: "🍽️" },
  ].filter(Boolean) as { href: string; label: string; emoji: string }[];

  return (
    <main className="flex-1 px-4 py-10 flex flex-col items-center">
      {notice && (
        <div className="w-full max-w-sm mb-5 rounded-2xl border border-amber-300/25 bg-amber-300/10 px-4 py-3 text-center text-xs text-amber-100">
          {notice}
        </div>
      )}
      {justRedeemed && (
        <motion.div
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-sm mb-5 rounded-2xl border border-emerald-400/35 bg-emerald-400/15 px-4 py-3.5 text-center"
        >
          <p className="text-sm font-bold text-emerald-200">🎉 Reward claimed! Enjoy your {business.loyaltyRule.rewardDescription}.</p>
          <p className="mt-1 text-xs text-emerald-100/80">Your card has started fresh from 0 stamps.</p>
          <button type="button" onClick={() => setJustRedeemed(false)} className="mt-2 text-[11px] text-emerald-200/80 underline">
            Dismiss
          </button>
        </motion.div>
      )}
      {/* waiting-for-staff ribbon */}
      <AnimatePresence>
        {pendingVerification && (
          <motion.div
            initial={{ opacity: 0, y: -18, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -12, scale: 0.96 }}
            className="w-full max-w-sm mb-5 lux-card rounded-3xl p-5 text-center relative overflow-hidden"
          >
            <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#d4af37] to-transparent" />
            <div className="flex justify-center gap-1.5">
              {[0, 1, 2].map((d) => (
                <motion.span
                  key={d}
                  className="w-2 h-2 rounded-full bg-[#d4af37]"
                  animate={{ scale: [1, 1.35, 1], opacity: [0.5, 1, 0.5] }}
                  transition={{ duration: 1.1, repeat: Infinity, delay: d * 0.22 }}
                />
              ))}
            </div>
            <p className="mt-2 text-sm font-semibold text-[#f0d98c]">Waiting for staff approval</p>
            <p className="mt-1 text-xs text-neutral-400">
              Tell our staff your name — once they accept at the counter, your stamp appears here automatically.
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* the card */}
      <motion.div
        initial={{ opacity: 0, y: 30, rotateX: 8 }}
        animate={{ opacity: 1, y: 0, rotateX: 0 }}
        transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
        className={`w-full max-w-sm lux-card rounded-[30px] p-7 ${unlocked ? "glow-frame" : ""}`}
      >
        <div className="flex items-center gap-4">
          <BusinessAvatar name={business.name} logoUrl={business.logoUrl} size={54} />
          <div className="min-w-0">
            <p className="text-[10px] tracking-[0.35em] uppercase text-[#d4af37]">Members Club</p>
            <h1 className="mt-0.5 text-xl font-bold truncate" style={{ fontFamily: "var(--font-display)" }}>
              {business.name}
            </h1>
          </div>
        </div>

        <div className="gold-line my-6" />

        <div className="flex items-end justify-between">
          <div>
            <div className="flex items-baseline gap-1.5">
              <motion.span
                key={card.currentStamps}
                initial={{ scale: 1.7, opacity: 0.2 }} animate={{ scale: 1, opacity: 1 }}
                transition={{ type: "spring", stiffness: 380, damping: 15 }}
                className="text-5xl font-black text-gold-grad"
                style={{ fontFamily: "var(--font-display)" }}
              >
                {card.currentStamps}
              </motion.span>
              <span className="text-lg font-bold text-neutral-400">/{max}</span>
            </div>
            <p className="text-[11px] tracking-[0.25em] uppercase text-neutral-400 mt-1">Stamps collected</p>
          </div>
          <IconSparkle size={22} className="text-[#d4af37]/70" />
        </div>

        <div className="mt-4 h-2 w-full rounded-full bg-white/8 overflow-hidden bar-shimmer">
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-[#b8952c] via-[#d4af37] to-[#f7e7ae]"
            animate={{ width: `${pct}%` }}
            transition={{ type: "spring", stiffness: 90, damping: 18 }}
          />
        </div>
        <p className="mt-2.5 text-sm text-neutral-300">
          {unlocked
            ? "Your reward is waiting — no more stamps needed 🎉"
            : (
              <span>
                {max - card.currentStamps} more stamp{max - card.currentStamps === 1 ? "" : "s"} until{" "}
                <span className="text-[#f0d98c]">{business.loyaltyRule.rewardDescription}</span>
              </span>
            )}
        </p>

        <div className="mt-7">
          <StampGrid
            current={card.currentStamps}
            total={max}
            justStamped={justStamped}
            restaurantType={restaurantType}
          />
        </div>

        <AnimatePresence>
          {unlocked && (
            <motion.div
              initial={{ opacity: 0, scale: 0.85, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ type: "spring", stiffness: 240, damping: 20, delay: 0.15 }}
              className="mt-8 rounded-3xl p-[1px] bg-gradient-to-br from-[#f7e7ae] via-[#8a6d1f] to-[#6366f1]"
            >
              <div className="rounded-[23px] bg-[#0d0c14]/95 p-6 text-center relative overflow-hidden">
                <div className="absolute -top-20 left-1/2 -translate-x-1/2 w-64 h-40 rounded-full bg-[#d4af37]/25 blur-[70px]" />
                <div className="text-3xl relative">🎉</div>
                <p className="mt-2 text-[10px] tracking-[0.35em] uppercase text-[#d4af37] font-semibold">
                  You are a loyal customer
                </p>
                <h2 className="mt-1 font-bold text-xl relative" style={{ fontFamily: "var(--font-display)" }}>
                  <span className="text-gold-grad">{business.loyaltyRule.rewardDescription}</span> unlocked!
                </h2>
                <p className="text-sm text-neutral-300 mt-2 leading-relaxed">
                  Reach out to the managing staff to claim your reward. Once the manager approves, your card resets to 0 to start again!
                </p>

                {card.claimRequestedAt ? (
                  <div className="mt-5 rounded-2xl border border-emerald-400/35 bg-emerald-400/15 px-4 py-3.5 text-center">
                    <p className="text-sm font-bold text-emerald-200 flex items-center justify-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      Claim sent to managing staff
                    </p>
                    <p className="mt-1 text-xs text-emerald-100/80">
                      Show this screen to our staff — your card will reset to 0 as soon as they approve.
                    </p>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={claimingReward}
                    onClick={async () => {
                      setClaimingReward(true);
                      setClaimError(null);
                      try {
                        const res = await requestRewardClaim(card.id);
                        if (!res.ok || !res.card) {
                          setClaimError(res.error ?? "Could not send claim request.");
                        } else {
                          setCard((prev) => (prev ? { ...prev, ...res.card } : prev));
                        }
                      } catch (e) {
                        setClaimError((e as Error).message || "Could not send claim request.");
                      } finally {
                        setClaimingReward(false);
                      }
                    }}
                    className="btn-gold mt-5 w-full rounded-full py-3.5 px-6 text-sm font-bold cursor-pointer disabled:opacity-60 active:scale-[0.98] transition-transform"
                  >
                    {claimingReward ? "Sending to staff…" : "🎁 Claim reward with staff"}
                  </button>
                )}
                {claimError && <p className="mt-2 text-xs text-red-400">{claimError}</p>}

                <details className="mt-4 text-left">
                  <summary className="text-[11px] text-neutral-400 hover:text-[#f0d98c] cursor-pointer text-center list-none">
                    Need reward QR code? Tap to view
                  </summary>
                  <div className="mt-3 flex flex-col items-center">
                    <div className="bg-white rounded-2xl p-3">
                      <QRCodeSVG ref={setRewardQrEl} value={JSON.stringify({ redeem: true, cardId: card.id, businessId: business.id })} size={120} />
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!rewardQrEl) return;
                        try {
                          await downloadQrPng(rewardQrEl, `loyalkard-reward-qr-${business.name.replace(/\W+/g, "-").toLowerCase()}`);
                        } catch {
                          /* silent */
                        }
                      }}
                      className="mt-2 text-[11px] text-neutral-400 hover:text-[#f0d98c] underline underline-offset-4"
                    >
                      ⬇ Save QR image
                    </button>
                  </div>
                </details>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* quick review prompt */}
      {!reviewResult && (
        <motion.div
          initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.18 }}
          className="w-full max-w-sm mt-4 lux-card rounded-3xl p-5 text-center"
        >
          <p className="text-[10px] tracking-[0.35em] uppercase text-[#d4af37]">Rate {business.name}</p>
          <p className="mt-1.5 text-sm font-semibold text-neutral-100">How was your visit today?</p>
          <div className="mt-3 flex justify-center gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => { setInitialRating(n); setReviewOpen(true); }}
                aria-label={`Rate ${n} star${n > 1 ? "s" : ""}`}
                className="w-10 h-10 rounded-full border border-white/10 bg-white/[0.04] text-2xl text-neutral-400 hover:text-[#d4af37] hover:border-[#d4af37]/50 active:scale-90 transition-all cursor-pointer"
              >
                ★
              </button>
            ))}
          </div>
          <p className="mt-2.5 text-[11px] text-neutral-400">
            Tap a star for a quick review{card.currentStamps < max ? " — 4★+ earns a bonus stamp" : ""}
          </p>
        </motion.div>
      )}

      {/* café details & links */}
      <motion.div
        initial={{ opacity: 0, y: 22 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }}
        className="w-full max-w-sm mt-4 lux-card rounded-3xl p-5"
      >
        <p className="text-[10px] tracking-[0.35em] uppercase text-[#d4af37]">About {business.name}</p>
        <p className="mt-2 text-sm text-neutral-200 font-medium">
          Reward: <span className="text-[#f0d98c]">{business.loyaltyRule.rewardDescription}</span> ({max} stamps)
        </p>
        {business.loyaltyRule.minSpend ? (
          <p className="mt-1 text-xs text-neutral-400">Minimum spend per stamp: {business.loyaltyRule.minSpend}</p>
        ) : null}
        {business.loyaltyRule.expiresAt ? (
          <p className="mt-1 text-xs text-neutral-400">Offer valid until {business.loyaltyRule.expiresAt}</p>
        ) : null}
        {profile.openingHours && <p className="mt-2 text-sm text-neutral-300">🕒 {profile.openingHours}</p>}
        {profile.address && <p className="mt-1.5 text-sm text-neutral-300">📍 {profile.address}</p>}
        {profile.phone && <p className="mt-1.5 text-sm text-neutral-300">📞 {profile.phone}</p>}
        <p className="mt-2 text-xs text-neutral-400">Stamps are collected at the counter — scan the counter QR or ask our staff.</p>
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => { setInitialRating(0); setReviewOpen(true); }}
            className={`btn-gold rounded-xl px-4 py-3 font-bold cursor-pointer ${services.length === 0 && !safeUrl(profile.googleReviewUrl) ? "col-span-2" : ""}`}
          >
            ⭐ Leave a review
          </button>
          {services.map((s) => (
            <motion.a
              key={s.label}
              href={s.href}
              target="_blank"
              rel="noopener noreferrer"
              whileHover={{ y: -3 }}
              className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 font-semibold text-center hover:border-[#d4af37]/30 transition-colors"
            >
              {s.emoji} {s.label}
            </motion.a>
          ))}
          {safeUrl(profile.googleReviewUrl) && (
            <motion.a
              href={safeUrl(profile.googleReviewUrl)!}
              target="_blank"
              rel="noopener noreferrer"
              whileHover={{ y: -3 }}
              className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 font-semibold text-center hover:border-[#d4af37]/30 transition-colors"
            >
              🗺️ Google Maps
            </motion.a>
          )}
        </div>
      </motion.div>

      {/* automated feedback after a review */}
      <AnimatePresence>
        {reviewResult && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="w-full max-w-sm mt-4 lux-card rounded-3xl p-5 relative overflow-hidden"
          >
            <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#d4af37] to-transparent" />
            <p className="text-[10px] tracking-[0.35em] uppercase text-[#f0d98c]">Message from {business.name}</p>
            <p className="mt-2 text-sm text-neutral-200">{reviewResult.feedback}</p>
            {reviewResult.bonusStamp && !reviewResult.bonusStamp.error && (
              <p className="mt-2 text-sm text-[#f0d98c] font-semibold">🎉 Bonus stamp added for your review!</p>
            )}
            {reviewResult.googleUrl && (
              <a
                href={reviewResult.googleUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 inline-flex items-center gap-2 rounded-full bg-white text-black px-5 py-2.5 text-sm font-semibold hover:bg-neutral-200 active:scale-[0.98] transition-all touch-manipulation cursor-pointer"
              >
                Post your review on Google Maps →
              </a>
            )}
            <div className="mt-4">
              <button onClick={() => setReviewResult(null)} className="text-xs text-neutral-400 hover:text-neutral-300">
                dismiss
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {reviewOpen && (
        <ReviewModal
          business={business}
          card={card}
          initialRating={initialRating}
          onClose={() => setReviewOpen(false)}
          onSubmitted={handleReviewSubmitted}
        />
      )}

      <div className="mt-6 flex items-center gap-3 text-[10px] tracking-[0.3em] uppercase text-neutral-400">
        <span>lifetime rewards · {card.totalRedemptions}</span>
        <span className="w-10 h-px bg-white/10" />
        <span>verified in person</span>
      </div>
    </main>
  );
}

const RATING_LABELS: Record<number, string> = {
  1: "Needs work",
  2: "Fair",
  3: "Good",
  4: "Very good!",
  5: "Loved it!",
};

const QUICK_TAGS = ["Great quality", "Friendly staff", "Fast service", "Cozy atmosphere"];

function ReviewModal({
  business,
  card,
  initialRating = 0,
  onClose,
  onSubmitted,
}: {
  business: Business;
  card: StampCard;
  initialRating?: number;
  onClose: () => void;
  onSubmitted: (result: SubmitReviewResult) => void;
}) {
  const [rating, setRating] = useState(initialRating);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Dialog behaviour: Escape closes, focus moves into the panel, and focus
  // returns to the trigger afterwards.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    document.addEventListener("keydown", onKey);
    const focusTimer = setTimeout(() => panelRef.current?.focus(), 40);
    return () => {
      document.removeEventListener("keydown", onKey);
      clearTimeout(focusTimer);
      previous?.focus?.();
    };
  }, [busy, onClose]);

  async function submit() {
    if (rating < 1) {
      setError("Pick a star rating first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await submitReview(business.id, { rating, comment, cardId: card.id, customerId: card.customerId });
      onSubmitted(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function addTag(tag: string) {
    setComment((prev) => {
      const trimmed = prev.trim();
      if (trimmed.toLowerCase().includes(tag.toLowerCase())) return prev;
      const next = trimmed ? `${trimmed}, ${tag}` : tag;
      return next.slice(0, 500);
    });
  }

  const activeRating = hover || rating;

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-md px-4 pb-4 sm:pb-0" onClick={onClose}
    >
      <motion.div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-title"
        tabIndex={-1}
        initial={{ y: 60, scale: 0.96, opacity: 0 }}
        animate={{ y: 0, scale: 1, opacity: 1 }}
        exit={{ y: 40, opacity: 0 }}
        transition={{ type: "spring", stiffness: 320, damping: 26 }}
        className="w-full max-w-sm rounded-[28px] bg-[#12121a] border border-white/10 p-6 shadow-2xl relative overflow-hidden outline-none" onClick={(e) => e.stopPropagation()}
      >
        <div className="absolute -top-16 left-1/2 -translate-x-1/2 w-64 h-32 rounded-full bg-[#d4af37]/15 blur-[60px]" />
        <p className="text-[10px] tracking-[0.35em] uppercase text-[#d4af37]">Review</p>
        <h2 id="review-title" className="mt-1 text-xl font-bold relative" style={{ fontFamily: "var(--font-display)" }}>
          How was {business.name}?
        </h2>
        <div className="mt-4 flex justify-center gap-2.5" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((n) => {
            const lit = n <= activeRating;
            return (
              <motion.button
                key={n}
                type="button"
                disabled={busy}
                aria-pressed={rating === n}
                onMouseEnter={() => setHover(n)}
                onClick={() => { setRating(n); setHover(0); setError(null); }}
                whileHover={{ scale: 1.15 }}
                whileTap={{ scale: 0.9 }}
                className={`text-4xl p-1 transition-colors cursor-pointer touch-manipulation ${lit ? "text-[#d4af37] drop-shadow-[0_0_10px_rgba(212,175,55,0.5)]" : "text-neutral-500"}`}
                aria-label={`${n} star${n > 1 ? "s" : ""}`}
              >
                ★
              </motion.button>
            );
          })}
        </div>
        <p className="mt-1.5 text-center text-xs font-medium text-[#f0d98c] min-h-[1rem]">
          {activeRating > 0 ? RATING_LABELS[activeRating] : "Tap a star"}
        </p>

        <div className="mt-3 flex flex-wrap justify-center gap-1.5">
          {QUICK_TAGS.map((tag) => (
            <button
              key={tag}
              type="button"
              disabled={busy}
              onClick={() => addTag(tag)}
              className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-neutral-300 hover:border-[#d4af37]/50 hover:text-[#f0d98c] active:scale-95 transition-all cursor-pointer"
            >
              + {tag}
            </button>
          ))}
        </div>

        <div className="mt-3 relative">
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Tell us more (optional)"
            rows={2}
            maxLength={500}
            className="input-lux w-full rounded-xl px-4 py-3 text-base touch-manipulation cursor-text"
          />
        </div>
        {error && <p className="mt-2 text-sm text-red-400">{error}</p>}
        <p className="mt-3 text-[11px] text-neutral-400 flex items-center gap-1.5">
          <span className="text-neutral-400">⭐</span>
          {safeUrl(business.profile?.googleReviewUrl)
            ? "4★ or more earns a bonus stamp and gives you a direct Google Maps link."
            : "4★ or more earns a bonus stamp on your card."}
        </p>
        <div className="mt-4 flex gap-2.5">
          <button type="button" onClick={onClose} disabled={busy} className="flex-1 btn-ghost rounded-full py-3 text-sm font-semibold cursor-pointer">
            Cancel
          </button>
          <button type="button" onClick={submit} disabled={busy} className="flex-1 btn-gold rounded-full py-3 text-sm font-bold disabled:opacity-50 cursor-pointer">
            {busy ? "Sending…" : rating > 0 ? `Send ${rating}★ review` : "Send review"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

// useSearchParams needs a Suspense boundary when the page is statically rendered
export default function CardPage() {
  return (
    <Suspense fallback={<main className="p-8 text-center text-neutral-400">Loading your card…</main>}>
      <CardInner />
    </Suspense>
  );
}
