// Central site metadata so the page, JSON-LD, sitemap and robots.txt all agree.
// Set NEXT_PUBLIC_SITE_URL in production to serve a different domain.
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://stamp.v4stay.com").replace(/\/$/, "");

export const SITE_NAME = "Loyalkard";
export const SITE_OWNER = "V4Stay";
export const SITE_OWNER_URL = "https://v4stay.com";

export const SITE_TITLE = "Loyalkard — Digital Loyal Card & Stamp Card App for India";
export const SITE_DESCRIPTION =
  "Loyalkard is India's digital loyal card and QR stamp card app for cafés, restaurants, bakeries and retail shops. One scan to join with no app download — start with a 14-day free trial from ₹4,999.";

export const SITE_LAST_UPDATED = "2026-12-18";
export const SITE_LAST_UPDATED_LABEL = "18 December 2026";

export const SITE_CONTACT_EMAIL = "v4services.in@gmail.com";
export const SITE_PRIVACY_EMAIL = SITE_CONTACT_EMAIL;
