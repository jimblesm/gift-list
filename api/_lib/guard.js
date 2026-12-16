// Checks every write (POST, PATCH, DELETE) goes through before it reaches the gift list.
// - Only this site's own pages: writes must be JSON, and a browser on another site can't send one
//   (cross-site Origin / Sec-Fetch-Site are refused, and there are no CORS headers, so preflights fail).
// - Only from Washington state (Vercel's IP geolocation headers), unless it's Jimmy's key.
// - A size cap on the body and a per-IP rate limit, so nobody can flood Notion.
// Reads stay open to everyone.
"use strict";

const { GiftError } = require("./gifts");

const FAMILY_MAX_BYTES = 300 * 1024; // old cached pages may still send a photo; the server ignores it
const LIMIT = 30; // writes per IP per window, per running copy of the function
const WINDOW_MS = 10 * 60 * 1000;
const hits = new Map();

const header = (req, name) => String((req.headers && req.headers[name]) || "");

/**
 * Where writes are allowed: ALLOWED_REGIONS, default "US-WA" (comma-separated "US-WA" or "US" entries).
 * On by default on Vercel; GEO_LOCK=0 turns it off, GEO_LOCK=1 turns it on anywhere (for tests).
 */
function placeAllowed(req) {
  // on whenever this runs on Vercel (its env var, or the x-vercel-id header Vercel adds to every request)
  const lock = process.env.GEO_LOCK ? process.env.GEO_LOCK !== "0" : !!process.env.VERCEL || !!header(req, "x-vercel-id");
  if (!lock) return true;
  const allowed = String(process.env.ALLOWED_REGIONS || "US-WA").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  const country = header(req, "x-vercel-ip-country").toUpperCase();
  const region = header(req, "x-vercel-ip-country-region").toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) return false; // unknown location: no
  return allowed.some((a) => a === country || (/^[A-Z0-9]{1,3}$/.test(region) && a === country + "-" + region));
}

function clientIp(req) {
  return header(req, "x-real-ip") || header(req, "x-forwarded-for").split(",")[0].trim() || "unknown";
}

function rateOk(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= LIMIT) {
    hits.set(ip, recent);
    return false;
  }
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear(); // keep memory bounded
  return true;
}

/** Throws a GiftError if this write shouldn't go through. rawSize is the body's length in bytes. */
function checkWrite(req, { admin = false, rawSize = 0 } = {}) {
  const type = header(req, "content-type").toLowerCase();
  if (!type.startsWith("application/json")) throw new GiftError("bad_input", "Changes have to come from the wish list page.");
  const site = header(req, "sec-fetch-site").toLowerCase();
  if (site === "cross-site") throw new GiftError("forbidden", "Changes have to come from the wish list page.");
  const origin = header(req, "origin");
  if (origin) {
    let ok = false;
    try {
      const host = header(req, "x-forwarded-host") || header(req, "host");
      ok = new URL(origin).host === host;
    } catch {}
    if (!ok) throw new GiftError("forbidden", "Changes have to come from the wish list page.");
  }
  if (admin) return;
  if (rawSize > FAMILY_MAX_BYTES) throw new GiftError("bad_input", "That request is too big.");
  if (!placeAllowed(req))
    throw new GiftError(
      "out_of_area",
      "Claiming only works from Washington state. If you're in Washington, try Wi-Fi instead of cell data or turn off a VPN. Otherwise ask Jimmy."
    );
  if (!rateOk(clientIp(req))) throw new GiftError("too_many", "That's a lot of changes at once. Wait a few minutes and try again.");
}

/** The hit counter counts a browser at most once per half hour, so reloads and refresh-spam don't pump it up. */
const visits = new Map();
function visitOk(req) {
  const who = clientIp(req) + "|" + header(req, "user-agent").slice(0, 200);
  const now = Date.now();
  if (now - (visits.get(who) || 0) < 30 * 60 * 1000) return false;
  visits.set(who, now);
  if (visits.size > 5000) visits.clear();
  return true;
}

module.exports = { checkWrite, placeAllowed, visitOk, _reset: () => (hits.clear(), visits.clear()) };
