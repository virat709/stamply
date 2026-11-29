"use client";

import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  GoogleAuthProvider,
  onAuthStateChanged,
  signOut,
  sendPasswordResetEmail,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  type User,
} from "@firebase/auth";
import { auth, isFirebaseConfigured, isDemoMode } from "@/lib/firebase";
import { createBusiness, getOwnerBusinesses } from "@/lib/db";
import { firstBusinessPath } from "@/lib/businesses";
import type { Business } from "@/lib/types";

// One auth layer for both worlds:
//  - Firebase configured  -> real accounts via Firebase Auth
//  - demo (no keys)       -> accounts in localStorage (fine for demos, NOT production)

const SESSION_KEY = "loyalkard_session";

const DEMO_KEY = "loyalkard_demo_users_v1";

interface DemoUser {
  id: string;
  email: string;
  /** Legacy demo records stored the password in plain text; they are migrated
   *  to a hash on the next successful sign-in. */
  password?: string;
  passwordHash?: string;
}

function demoUsers(): DemoUser[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(DEMO_KEY) ?? "[]");
    return Array.isArray(parsed) ? (parsed as DemoUser[]) : [];
  } catch {
    return [];
  }
}

/** Demo-only credential hash. This is not a substitute for Firebase Auth (the
 *  hash lives on the same device), but it keeps plain-text passwords out of
 *  localStorage. */
async function hashDemoPassword(email: string, password: string): Promise<string> {
  const data = new TextEncoder().encode(`${email}:${password}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

const DEMO_BLOCKED_ERROR = "Owner sign-in is not configured on this deployment. Add the Firebase environment variables.";

function demoWrite(users: DemoUser[]) {
  window.localStorage.setItem(DEMO_KEY, JSON.stringify(users));
}

// LocalStorage session so the dashboard can guard itself after reloads.
// In Firebase mode the auth user is the source of truth; the session caches
// their uid for the splash frames while auth restores.
function setSession(uid: string) {
  window.localStorage.setItem(SESSION_KEY, JSON.stringify({ uid, ts: Date.now() }));
}

function clearSession() {
  window.localStorage.removeItem(SESSION_KEY);
}

/** Resolve the signed-in owner's uid, or null. A persistent auth listener
 *  keeps the cache live, so sign-in/out at any point in the SPA session is
 *  always reflected (a stale null here used to lock owners out of their own
 *  console and break post-Google-popup routing). */
let cachedOwner: { uid: string } | null | undefined;
let listenerStarted = false;

/** Firebase can finish a sign-in before every onAuthStateChanged listener has
 *  published the new user. During that window a route change (login ->
 *  onboarding -> login) used to read currentOwner() as null and bounce the
 *  freshly signed-in owner back to /login. Remember a successful sign-in for a
 *  short grace period so the cached uid stays authoritative until Auth catches
 *  up. Module state survives client-side navigation but resets on full reload,
 *  where Auth's own persisted session is the source of truth. */
const SIGN_IN_GRACE_MS = 30_000;
let signedInAt = 0;

function markSignedIn(uid: string): void {
  cachedOwner = { uid };
  signedInAt = Date.now();
  setSession(uid);
}

function startAuthListener(): void {
  if (listenerStarted || !auth) return;
  listenerStarted = true;
  onAuthStateChanged(auth, (user) => {
    if (user) {
      markSignedIn(user.uid);
    } else if (Date.now() - signedInAt >= SIGN_IN_GRACE_MS) {
      // Ignore a stale "signed out" event right after a successful sign-in.
      cachedOwner = null;
      clearSession();
    }
  });
}

export async function currentOwner(): Promise<string | null> {
  if (isFirebaseConfigured && auth) {
    startAuthListener();
    if (auth.currentUser) {
      markSignedIn(auth.currentUser.uid);
      return auth.currentUser.uid;
    }
    if (typeof auth.authStateReady === "function") {
      await auth.authStateReady();
      const u = auth.currentUser as User | null;
      if (u) {
        markSignedIn(u.uid);
        return u.uid;
      }
      // Auth reports no user, but a sign-in completed moments ago in this SPA
      // session. Trust the handoff instead of sending the owner back to login.
      if (cachedOwner?.uid && Date.now() - signedInAt < SIGN_IN_GRACE_MS) {
        return cachedOwner.uid;
      }
      cachedOwner = null;
      clearSession();
      return null;
    }
    if (cachedOwner !== undefined) return cachedOwner ? cachedOwner.uid : null;
    const authInstance = auth;
    // First call on this page load — await the listener's first event
    // (falls back to currentUser after 4s if devtools/network stalls).
    const user = await new Promise<User | null>((resolve) => {
      const unsub = onAuthStateChanged(authInstance, (u) => {
        unsub();
        resolve(u);
      });
      setTimeout(() => {
        unsub();
        resolve(authInstance.currentUser);
      }, 4000);
    });
    if (user) {
      markSignedIn(user.uid);
      return user.uid;
    }
    cachedOwner = null;
    return null;
  }
  if (!isDemoMode) return null;
  try {
    const raw = window.localStorage.getItem(SESSION_KEY) as string | null;
    if (!raw) return null;
    const { uid } = JSON.parse(raw) as { uid: string };
    if (!demoUsers().some((u) => u.id === uid)) {
      clearSession();
      return null;
    }
    return uid;
  } catch {
    return null;
  }
}

export async function signOutOwner(): Promise<void> {
  cachedOwner = null;
  signedInAt = 0;
  clearSession();
  if (isFirebaseConfigured && auth) await signOut(auth);
}

function friendlyAuthError(e: unknown): string {
  const code = (e as { code?: string }).code ?? "";
  switch (code) {
    case "auth/email-already-in-use": return "That email already has an account — sign in instead.";
    case "auth/invalid-email": return "That email doesn't look right.";
    case "auth/weak-password": return "Choose a password with at least 6 characters.";
    case "auth/wrong-password":
    case "auth/invalid-credential":
    case "auth/user-not-found": return "Wrong email or password.";
    case "auth/too-many-requests": return "Too many tries — wait a moment and try again.";
    case "auth/popup-closed-by-user": return "Google sign-in was cancelled.";
    case "auth/cancelled-popup-request": return "Google sign-in was cancelled.";
    case "auth/operation-not-allowed": return "Google sign-in isn't enabled for this project yet in Firebase Console.";
    case "auth/unauthorized-domain": {
      const host = typeof window !== "undefined" ? window.location.hostname : "";
      return `Domain '${host || "current"}' is not authorized for Google sign-in in Firebase Console.`;
    }
    case "auth/account-exists-with-different-credential": return "This email is registered with email and password — use that sign-in instead.";
    default: return (e as Error).message?.replace("Firebase: ", "") ?? "Something went wrong.";
  }
}

export interface AuthResult {
  ok: boolean;
  error?: string;
  uid?: string;
  business?: Business;
  redirecting?: boolean;
  /** Account was created but the business record was not; send to /onboarding. */
  needsOnboarding?: boolean;
  /** Root cause of a business-creation failure, shown to the owner. */
  setupError?: string;
}

async function applyPersistence(remember: boolean): Promise<void> {
  if (!auth) return;
  try {
    await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
  } catch {
    /* fall back to Firebase's default persistence */
  }
}

export async function signUpOwner(restaurantName: string, email: string, password: string, remember = true): Promise<AuthResult> {
  email = email.trim().toLowerCase();
  const name = restaurantName.trim();
  if (!name) return { ok: false, error: "Enter your restaurant's name." };
  if (password.length < 8) return { ok: false, error: "Choose a password with at least 8 characters." };
  try {
    let uid: string;
    if (isFirebaseConfigured && auth) {
      await applyPersistence(remember);
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      uid = cred.user.uid;
      markSignedIn(uid);
    } else {
      if (!isDemoMode) return { ok: false, error: DEMO_BLOCKED_ERROR };
      const users = demoUsers();
      if (users.some((u) => u.email === email)) {
        return { ok: false, error: "That email already has an account — sign in instead." };
      }
      uid = crypto.randomUUID();
      users.push({ id: uid, email, passwordHash: await hashDemoPassword(email, password) });
      demoWrite(users);
      markSignedIn(uid);
    }
    // The account exists at this point. A business-creation failure must not
    // strand the user on "email already in use" — send them to onboarding.
    try {
      const business = await createBusiness(uid, name);
      return { ok: true, uid, business };
    } catch (e) {
      // The Firebase account already exists at this point. Keep the sign-in
      // successful, but tell the owner exactly why the console wasn't created
      // instead of silently dropping them into an endless naming step.
      return { ok: true, uid, needsOnboarding: true, setupError: friendlyAuthError(e) };
    }
  } catch (e) {
    return { ok: false, error: friendlyAuthError(e) };
  }
}

export function isMobileBrowser(): boolean {
  if (typeof window === "undefined") return false;
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 0 && /Macintosh/.test(navigator.userAgent));
}

/** Google / Gmail one-tap sign-in for owners. Uses direct redirect on mobile
 *  browsers for guaranteed reliability, and popup with auto-redirect fallback
 *  on desktop. */
export async function signInOwnerWithGoogle(remember = true): Promise<AuthResult> {
  if (!isFirebaseConfigured || !auth) {
    return { ok: false, error: "Google sign-in needs the connected Firebase project." };
  }
  await applyPersistence(remember);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  // On mobile browsers, popups fail or get blocked — redirect directly
  if (isMobileBrowser()) {
    try {
      await signInWithRedirect(auth, provider);
      return { ok: false, redirecting: true, error: "Redirecting to Google…" };
    } catch (e) {
      return { ok: false, error: friendlyAuthError(e) };
    }
  }

  // On desktop browsers, try popup first
  try {
    const cred = await signInWithPopup(auth, provider);
    markSignedIn(cred.user.uid);
    return { ok: true, uid: cred.user.uid };
  } catch (e: unknown) {
    const code = (e as { code?: string }).code ?? "";
    if (code === "auth/popup-closed-by-user") {
      return { ok: false, error: "Google sign-in was cancelled." };
    }
    // Any other failure (popup blocked, cross-origin isolation, internal error, etc.): fall back to redirect
    try {
      await signInWithRedirect(auth, provider);
      return { ok: false, redirecting: true, error: "Redirecting to Google…" };
    } catch (redirectErr) {
      return { ok: false, error: friendlyAuthError(redirectErr) };
    }
  }
}

/** Called once on page load to collect the result of a signInWithRedirect()
 *  that may have happened on a previous page load. Returns null if there was
 *  no pending redirect. */
export async function handleGoogleRedirectResult(): Promise<AuthResult | null> {
  if (!isFirebaseConfigured || !auth) return null;
  try {
    const { getRedirectResult } = await import("@firebase/auth");
    const result = await getRedirectResult(auth);
    if (!result) return null;
    markSignedIn(result.user.uid);
    return { ok: true, uid: result.user.uid };
  } catch (e) {
    return { ok: false, error: friendlyAuthError(e) };
  }
}

export async function signInOwner(email: string, password: string, remember = true): Promise<AuthResult> {
  email = email.trim().toLowerCase();
  try {
    if (isFirebaseConfigured && auth) {
      await applyPersistence(remember);
      const cred = await signInWithEmailAndPassword(auth, email, password);
      markSignedIn(cred.user.uid);
      return { ok: true, uid: cred.user.uid };
    }
    if (!isDemoMode) return { ok: false, error: DEMO_BLOCKED_ERROR };
    const users = demoUsers();
    const user = users.find((u) => u.email === email);
    if (!user) return { ok: false, error: "Wrong email or password." };
    const hash = await hashDemoPassword(email, password);
    if (user.passwordHash) {
      if (user.passwordHash !== hash) return { ok: false, error: "Wrong email or password." };
    } else if (user.password === password) {
      // Migrate a legacy plain-text record to a hash.
      user.passwordHash = hash;
      delete user.password;
      demoWrite(users);
    } else {
      return { ok: false, error: "Wrong email or password." };
    }
    markSignedIn(user.id);
    return { ok: true, uid: user.id };
  } catch (e) {
    return { ok: false, error: friendlyAuthError(e) };
  }
}

export async function resetOwnerPassword(email: string): Promise<AuthResult> {
  email = email.trim().toLowerCase();
  if (!email) return { ok: false, error: "Please enter your email address." };
  try {
    if (isFirebaseConfigured && auth) {
      await sendPasswordResetEmail(auth, email);
      return { ok: true };
    }
    if (isDemoMode) {
      const user = demoUsers().find((u) => u.email === email);
      if (!user) return { ok: false, error: "No account found with that email." };
      return { ok: true };
    }
    return { ok: false, error: DEMO_BLOCKED_ERROR };
  } catch (e) {
    return { ok: false, error: friendlyAuthError(e) };
  }
}

/** Where should this owner land after sign-in?
 *  Only routes to /onboarding when the store confirms 0 businesses;
 *  errors propagate so the UI shows them instead of looping into onboarding. */
export async function firstDashboardPath(uid: string): Promise<string> {
  const path = firstBusinessPath(await getOwnerBusinesses(uid));
  return path ?? "/onboarding";
}

/** Used by /onboarding: create a business for an owner who somehow has none. */
export async function createRestaurantForOwner(uid: string, name: string): Promise<Business> {
  return createBusiness(uid, name);
}
