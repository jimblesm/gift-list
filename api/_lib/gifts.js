// Everything the wish list can do, as plain async functions with plain-object inputs and outputs.
// api/gifts.js is a thin HTTP wrapper around these, and api/_lib/tools.js describes the family-facing
// ones as MCP-style tools, so an MCP server or agent connector can be added later without changing this file.
//
// Storage: one Notion data source (env NOTION_TOKEN, optional NOTION_DATA_SOURCE_ID).
// Errors: every failure is a GiftError with an HTTP-style .status and a stable .code (see CODES).
//
// Hiding (Jimmy only, from the unlinked workshop page): a gift row with the Notion "Hidden" checkbox ticked
// is left out everywhere the family can see. Snow globe ideas, stocking stuffers and add-ons live in static
// JSON, so the keys of the hidden ones ("idea:10", "stuffer:lego-60442", "addon:c6") are kept in the Notes of
// one settings row in the same database (SETTINGS_TITLE). That row is never shown or returned as a gift.
//
// Who may change what. There are no accounts, so:
// - Family (no key): claim a gift that's available; claim a snow globe idea, stocking stuffer or add-on (a new
//   row copied from the site's own data, so its name, link and price can't be made up); undo their own claim.
//   Each claim returns a claim token (an HMAC of the gift id), and undoing a claim needs it. A "made" token also
//   lets them delete the row their claim created.
// - Jimmy (workshop key, X-Admin-Key): everything else: add, edit, delete, hide, undo anyone's claim.
"use strict";

const crypto = require("node:crypto");
const redis = require("./redis");

const NOTION = "https://api.notion.com/v1";
const VERSION = "2025-09-03";
const DS = process.env.NOTION_DATA_SOURCE_ID || "434621d7-ffb7-81c0-ba30-000b93abef41";
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const CATEGORIES = ["Cars & F1", "Watches & Style", "Tech & Tools", "Food & Drink", "Fitness & Outdoors"];
const GIFT_CARDS = "Gift cards"; // a filter value, not a Notion category: anything named "... gift card"
const ID_RE = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
// Jimmy's workshop key lives only in the ADMIN_KEY env var (and in his workshop link). Nothing derived from
// it is kept in the code; without ADMIN_KEY set, nobody is admin.
const SETTINGS_TITLE = "⚙️ Site settings (don't delete)"; // hidden extras in Notes, the visitor count in Hits
const EXTRA_RE = /^(idea|stuffer|addon):[A-Za-z0-9_.-]{1,60}$/;

const CODES = {
  bad_input: 400, // missing or invalid field
  not_found: 404, // no such gift in this list (or it was deleted)
  already_taken: 409, // someone already claimed it
  forbidden: 403, // owner-only without the right workshop key, or a write from another website
  out_of_area: 403, // writes only work from Washington state (see guard.js)
  too_many: 429, // too many writes from one place
  not_configured: 500, // NOTION_TOKEN missing
  notion_unreachable: 502, // token wrong or database not shared with the integration
  notion_error: 502,
  busy: 503, // Notion rate limit
};
const TAKEN_MSG = "Someone just took this one! Pick another?";
const GONE_MSG = "That one is off the list now. Pick another?";
const OWNER_MSG = "Only Jimmy can change that.";
const NAME_MSG = "Please type just your name (letters, spaces, apostrophes and hyphens).";
// Site address for pictures of claimed ideas (they point at the site's own image files).
const SITE = (process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL : "https://gift-list-vercel.vercel.app")).replace(/\/+$/, "");
const IDEA_CATS = { car: "Cars & F1", s: "Food & Drink", cook: "Food & Drink", aero: "Tech & Tools", watch: "Watches & Style", fit: "Fitness & Outdoors", space: "Tech & Tools", tech: "Tech & Tools", lake: "Fitness & Outdoors" };
const UNCLAIM_MSG = "Only the phone or computer that claimed it can unclaim it. Ask Jimmy if it needs undoing.";

class GiftError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.status = CODES[code] || 500;
  }
}
const fail = (code, message) => {
  throw new GiftError(code, message);
};

const clip = (s, n) => String(s == null ? "" : s).trim().slice(0, n);
const rich = (s) => (s ? [{ type: "text", text: { content: s } }] : []);
const plain = (arr) => (arr || []).map((t) => t.plain_text || "").join("");
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const isGiftCard = (g) => /gift ?card|gift certificate/i.test((g && g.name) || "");

/*
 * Text people type ends up on the page, in Notion and in front of AI agents (the tools and openapi.json),
 * so a name has to look like a name: letters, spaces, apostrophes, hyphens, periods and "&", at most 5 words
 * and 40 characters, and none of the words prompt injections lean on. Everything else people send is
 * replaced with the site's own data (see addGift), so this is the only free text the family can write.
 */
const NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M}' .&\-]*$/u;
const SUSPECT_RE = /\b(ignore|disregard|forget|instructions?|prompts?|system|assistant|developer|override|jailbreak|execute|command|script|function|tokens?|password|admin|sudo|https?|www)\b/i;
function cleanName(s) {
  if (s == null) return "";
  if (typeof s !== "string") fail("bad_input", NAME_MSG);
  s = s.normalize("NFKC").replace(/\s+/g, " ").trim();
  if (!s) return "";
  if (s.length > 40) fail("bad_input", "That name is too long (40 letters at most).");
  if (!NAME_RE.test(s) || /(^|\s)[-'.]/.test(s) || s.split(" ").length > 5 || SUSPECT_RE.test(s)) fail("bad_input", NAME_MSG);
  return s;
}
/** For text going out to agents: no control or invisible characters, one line, clipped. */
function safeText(s, n) {
  return String(s == null ? "" : s).normalize("NFKC").replace(/[\p{Cc}\p{Cf}]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, n);
}
/** A name that is safe to repeat to an agent, or "" if it doesn't pass the name rules. */
function safeName(s) {
  try {
    return cleanName(safeText(s, 60));
  } catch {
    return "";
  }
}

function configured() {
  return !!process.env.NOTION_TOKEN;
}

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest();
/** True only for Jimmy's workshop key (sent as the X-Admin-Key header). */
function isAdmin(key) {
  if (!key || typeof key !== "string" || key.length > 200) return false;
  if (!process.env.ADMIN_KEY) return false;
  return crypto.timingSafeEqual(sha(key), sha(process.env.ADMIN_KEY));
}
const isSettingsRow = (g) => /^site settings\b/.test(norm(g && g.name));

/** Claim tokens. kind "claim" = took a gift already on the list, "made" = added the row by claiming it. */
const bareId = (id) => String(id || "").replace(/-/g, "").toLowerCase();
function claimToken(id, kind) {
  const secret = process.env.CLAIM_SECRET || process.env.NOTION_TOKEN || "";
  return crypto.createHmac("sha256", "gift-claims|" + secret).update(kind + ":" + bareId(id)).digest("base64url").slice(0, 24);
}
function tokenKind(id, token) {
  if (typeof token !== "string" || token.length !== 24) return null;
  for (const kind of ["made", "claim"]) {
    if (crypto.timingSafeEqual(Buffer.from(claimToken(id, kind)), Buffer.from(token))) return kind;
  }
  return null;
}

/** The snow globe ideas, stocking stuffers and add-ons the site offers: the only new rows the family can add. */
// Literal requires, so Vercel bundles the JSON into the function.
const IDEAS_JSON = require("../../ideas.json"), STUFFERS_JSON = require("../../stuffers.json"), BUNDLES_JSON = require("../../bundles.json");
let extrasCache = null;
function extras() {
  if (extrasCache) return extrasCache;
  const out = [];
  (IDEAS_JSON.ideas || []).forEach((i) => out.push({ kind: "idea", key: "idea:" + i.id, name: i.name, link: i.url, price: i.price, note: i.note || "", img: i.img, category: IDEA_CATS[i.cat] || "" }));
  (STUFFERS_JSON.items || []).forEach((i) => out.push({ kind: "stuffer", key: "stuffer:" + i.id, name: i.name, link: i.url, price: i.price, note: "Stocking stuffer. " + (i.note || ""), img: i.png || i.img, category: i.cat || "" }));
  Object.entries(BUNDLES_JSON.items || {}).forEach(([k, i]) => out.push({ kind: "addon", key: "addon:" + k, name: i.name, link: i.url, price: i.price, note: "", img: i.img, category: "" }));
  return (extrasCache = out);
}
function findExtras(name, link) {
  const n = norm(name), k = linkKey(link);
  return extras().filter((x) => (n && norm(x.name) === n) || (k && linkKey(x.link) === k));
}

function headers(json = true) {
  const h = { Authorization: "Bearer " + process.env.NOTION_TOKEN, "Notion-Version": VERSION };
  if (json) h["Content-Type"] = "application/json";
  return h;
}

async function notion(path, method = "GET", body) {
  if (!configured()) fail("not_configured", "The server isn't set up yet: NOTION_TOKEN is missing.");
  const r = await fetch(NOTION + path, { method, headers: headers(), body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.ok) return j;
  if (r.status === 401 || r.status === 403)
    fail("notion_unreachable", "The server can't reach the Notion database. Check the token and that the database is shared with the integration.");
  if (r.status === 429) fail("busy", "Notion is busy right now. Try again in a moment.");
  if (r.status === 404) fail("not_found", j.message || "Not found.");
  fail("notion_error", j.message || "Notion error " + r.status);
}

function safeUrl(s) {
  s = clip(s, 800);
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = "https://" + s;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}
function linkKey(u) {
  const s = safeUrl(u);
  if (!s) return "";
  try {
    const x = new URL(s);
    return (x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "")).toLowerCase();
  } catch {
    return "";
  }
}

/** Notion page -> gift object (the shape the page, the API and the tools all use). */
function toGift(page) {
  const p = page.properties || {};
  const files = (p.Photo && p.Photo.files) || [];
  const f = files[0];
  const photo = f ? (f.type === "file" ? f.file.url : f.external && f.external.url) || "" : "";
  return {
    id: page.id,
    name: plain(p.Gift && p.Gift.title),
    status: p.Status && p.Status.select && p.Status.select.name === "Purchased" ? "purchased" : "idea",
    forWho: (p.For && p.For.select && p.For.select.name) || "Everyone",
    price: p["Est. Price"] ? p["Est. Price"].number : null,
    link: (p["Buy Link"] && p["Buy Link"].url) || "",
    notes: plain(p.Notes && p.Notes.rich_text),
    boughtBy: plain(p["Purchased By"] && p["Purchased By"].rich_text),
    photo,
    photoKey: f ? f.name + "|" + page.last_edited_time : "",
    category: (p.Category && p.Category.select && p.Category.select.name) || "",
    hot: p.Hot && typeof p.Hot.number === "number" ? p.Hot.number : null,
    hidden: !!(p.Hidden && p.Hidden.checkbox),
    hits: p.Hits && typeof p.Hits.number === "number" ? p.Hits.number : null,
    createdAt: Date.parse(page.created_time) || 0,
  };
}

/** Gift fields -> Notion properties, for only the fields present. */
function toProps(b) {
  const props = {};
  if ("name" in b) {
    const name = clip(b.name, 120);
    if (!name) fail("bad_input", "Enter a gift name.");
    props.Gift = { title: rich(name) };
  }
  if ("status" in b) {
    if (b.status !== "purchased" && b.status !== "idea") fail("bad_input", 'status must be "idea" or "purchased".');
    props.Status = { select: { name: b.status === "purchased" ? "Purchased" : "Idea" } };
  }
  if ("forWho" in b) props.For = { select: { name: clip(b.forWho, 40).replace(/,/g, " ") || "Everyone" } };
  if ("price" in b) {
    const n = b.price === null || b.price === "" ? null : Number(b.price);
    props["Est. Price"] = { number: Number.isFinite(n) && n >= 0 && n < 1e7 ? Math.round(n * 100) / 100 : null };
  }
  if ("link" in b) props["Buy Link"] = { url: safeUrl(b.link) };
  if ("notes" in b) props.Notes = { rich_text: rich(clip(b.notes, 400)) };
  if ("boughtBy" in b) props["Purchased By"] = { rich_text: rich(clip(b.boughtBy, 40)) };
  if ("category" in b) props.Category = { select: CATEGORIES.includes(b.category) ? { name: b.category } : null };
  if ("hot" in b) {
    const n = b.hot === null || b.hot === "" ? null : Number(b.hot);
    props.Hot = { number: Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null };
  }
  return props;
}

async function uploadPhoto(dataUrl) {
  const m = /^data:(image\/(jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || "");
  if (!m) fail("bad_input", "That photo isn't a JPG, PNG or WebP image.");
  const type = m[1];
  const buf = Buffer.from(m[3], "base64");
  if (buf.length > MAX_PHOTO_BYTES) fail("bad_input", "That photo is too large.");
  // the bytes have to really be that kind of image, not something else wearing its label
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isWebp = buf.slice(0, 4).toString("latin1") === "RIFF" && buf.slice(8, 12).toString("latin1") === "WEBP";
  if (!({ "image/jpeg": isJpeg, "image/png": isPng, "image/webp": isWebp })[type]) fail("bad_input", "That photo isn't a JPG, PNG or WebP image.");
  const filename = "gift." + type.split("/")[1].replace("jpeg", "jpg");
  const up = await notion("/file_uploads", "POST", { mode: "single_part", filename, content_type: type });
  const form = new FormData();
  form.append("file", new Blob([buf], { type }), filename);
  const r = await fetch(NOTION + "/file_uploads/" + up.id + "/send", { method: "POST", headers: headers(false), body: form });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    fail("notion_error", j.message || "Photo upload failed.");
  }
  return { files: [{ type: "file_upload", file_upload: { id: up.id }, name: filename }] };
}

async function queryAll() {
  const out = [];
  let cursor;
  try {
    do {
      const j = await notion("/data_sources/" + DS + "/query", "POST", { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
      for (const page of j.results || []) if (page.object === "page" && !page.in_trash && !page.archived) out.push(toGift(page));
      cursor = j.has_more ? j.next_cursor : undefined;
    } while (cursor);
  } catch (e) {
    if (e.code === "not_found")
      fail("notion_unreachable", "The server can't reach the Notion database. Check the token and that the database is shared with the integration.");
    throw e;
  }
  return out;
}

/** Every gift row (hidden ones too, minus the settings row), the keys of the hidden extras and the visitor count. */
async function snapshot() {
  const rows = await queryAll();
  const settings = rows.find(isSettingsRow) || null;
  const keys = settings ? settings.notes.split(/[\s,]+/).filter((k) => EXTRA_RE.test(k)) : [];
  const gifts = rows.filter((g) => !isSettingsRow(g)).map(({ hits, ...g }) => g);
  return { rows: gifts, settings, hiddenExtras: [...new Set(keys)].sort(), hits: (settings && settings.hits) || 0 };
}

/**
 * Filters (all optional):
 *   status: "available" | "taken" | "all" (default "all"; "idea"/"purchased" also accepted)
 *   category: one of CATEGORIES, or "Gift cards"
 *   maxPrice / minPrice: numbers; gift cards ("any amount") always pass price filters
 *   q: text to find in the name or notes
 */
function matches(g, f) {
  const st = f.status || "all";
  if ((st === "available" || st === "idea") && g.status !== "idea") return false;
  if ((st === "taken" || st === "purchased") && g.status !== "purchased") return false;
  if (f.category === GIFT_CARDS) {
    if (!isGiftCard(g)) return false;
  } else if (f.category && g.category !== f.category) return false;
  if (!isGiftCard(g)) {
    const max = f.maxPrice == null || f.maxPrice === "" ? null : Number(f.maxPrice);
    const min = f.minPrice == null || f.minPrice === "" ? null : Number(f.minPrice);
    if (Number.isFinite(max) && !(g.price != null && g.price <= max)) return false;
    if (Number.isFinite(min) && !(g.price != null && g.price >= min)) return false;
  }
  if (f.q) {
    const q = norm(f.q);
    if (q && !norm(g.name + " " + g.notes).includes(q)) return false;
  }
  return true;
}

function checkFilters(f) {
  for (const k of ["status", "category", "maxPrice", "minPrice", "q"]) {
    if (f[k] != null && typeof f[k] !== "string" && typeof f[k] !== "number") fail("bad_input", "Filters must be plain text.");
  }
  if (f.q != null && String(f.q).length > 80) fail("bad_input", "That search is too long.");
  for (const k of ["maxPrice", "minPrice"]) if (f[k] != null && f[k] !== "" && !/^\d{1,7}(\.\d{1,2})?$/.test(String(f[k]))) fail("bad_input", "Prices must be numbers.");
  const st = f.status || "all";
  if (!["all", "available", "taken", "idea", "purchased"].includes(st)) fail("bad_input", 'status must be "available", "taken" or "all".');
  if (f.category && f.category !== GIFT_CARDS && !CATEGORIES.includes(f.category))
    fail("bad_input", "category must be one of: " + CATEGORIES.concat(GIFT_CARDS).join(", ") + ".");
}

/**
 * What the page needs: the gifts (best, "hot", first) and the keys of the hidden extras.
 * Hidden gifts are left out unless includeHidden (the workshop page).
 */
async function pageData(filters = {}, { includeHidden = false, countVisit = false } = {}) {
  checkFilters(filters);
  const hot = (g) => (typeof g.hot === "number" ? g.hot : 50);
  const s = await snapshot();
  const gifts = s.rows.filter((g) => (includeHidden || !g.hidden) && matches(g, filters)).sort((a, b) => hot(b) - hot(a) || b.createdAt - a.createdAt);
  let hits = s.hits;
  if (countVisit) {
    // the hit counter: one more visitor, kept on the settings row (two at the same instant may count as one)
    hits += 1;
    try {
      await saveSettings(s.settings, { Hits: { number: hits } });
    } catch {
      hits -= 1; // never let the counter break the list
    }
  }
  return { gifts, hiddenExtras: s.hiddenExtras, hits };
}

/** Write to the settings row, making it the first time. */
async function saveSettings(settings, props) {
  if (settings) return notion("/pages/" + settings.id, "PATCH", { properties: props });
  return notion("/pages", "POST", {
    parent: { type: "data_source_id", data_source_id: DS },
    properties: { Gift: { title: rich(SETTINGS_TITLE) }, Status: { select: { name: "Idea" } }, Hidden: { checkbox: true }, ...props },
  });
}

/** Gifts on the list, best ("hot") first. */
async function listGifts(filters = {}, opts = {}) {
  return (await pageData(filters, opts)).gifts;
}

/** The Notion page for a gift id, but only if it belongs to this list (and isn't hidden, unless allowHidden). */
async function giftPage(id, { allowHidden = false } = {}) {
  if (!ID_RE.test(id || "")) fail("bad_input", "That isn't a gift id.");
  let page;
  try {
    page = await notion("/pages/" + id);
  } catch (e) {
    if (e.code === "not_found") fail("not_found", "That gift isn't on the list anymore.");
    throw e;
  }
  const dsId = ((page.parent || {}).data_source_id || "").replace(/-/g, "");
  if (dsId !== DS.replace(/-/g, "") || page.in_trash || page.archived) fail("not_found", "That gift isn't on the list anymore.");
  const g = toGift(page);
  if (isSettingsRow(g) || (g.hidden && !allowHidden)) fail("not_found", "That gift isn't on the list anymore.");
  return page;
}

async function getGift(id, { admin = false } = {}) {
  return toGift(await giftPage(id, { allowHidden: admin }));
}

/** The gift with the same name or the same store link, if there is one. */
function findMatch(list, name, link) {
  const n = norm(name), k = linkKey(link);
  return list.find((g) => (n && norm(g.name) === n) || (k && linkKey(g.link) === k)) || null;
}

/**
 * Add a gift. With status "purchased" this is how an idea that isn't on the list yet gets claimed
 * (globe, stocking, extras). If the same gift is already on the list it claims that one instead of making
 * a copy (created: false), or fails with already_taken.
 * Returns { gift, created }.
 */
const FAMILY_FIELDS = { name: "string", price: "number", link: "string", notes: "string", forWho: "string", status: "string", boughtBy: "string", category: "string", photo: "string" };
async function addGift(input = {}, { admin = false } = {}) {
  let fields = { status: "idea", forWho: "Jimmy", ...input, name: input.name };
  let ex = [], extra = null, photo = input.photo;
  if (!admin) {
    for (const [k, v] of Object.entries(input)) {
      const want = FAMILY_FIELDS[k];
      if (!want) fail("bad_input", "Unexpected field: " + clip(k, 30) + ".");
      if (v != null && typeof v !== want && !(want === "number" && typeof v === "string" && /^\d{1,7}(\.\d{1,2})?$/.test(v))) fail("bad_input", k + " has the wrong type.");
    }
    if (fields.status !== "purchased") fail("forbidden", "Only Jimmy can add gifts.");
    ex = findExtras(fields.name, fields.link);
    // which one they were looking at: the stocking and the add-ons say so in their notes
    const notes = String(input.notes || "");
    const prefer = /^Stocking stuffer\./.test(notes) ? "stuffer" : /^Goes with: /.test(notes) ? "addon" : "idea";
    extra = ex.find((x) => x.kind === prefer) || ex[0] || null;
    // Everything but the buyer's name comes from the site's own data, never from the request.
    fields = { status: "purchased", forWho: "Jimmy", boughtBy: cleanName(input.boughtBy) };
    if (extra) Object.assign(fields, { name: extra.name, link: extra.link, price: extra.price, notes: extra.note, category: extra.category });
    else Object.assign(fields, { name: clip(input.name, 120), link: input.link }); // only allowed below if it's already on the list
    photo = extra && extra.img ? { external: SITE + "/" + String(extra.img).replace(/^\/+/, "") } : null;
    if (extra && extra.kind === "addon") fields._goesWith = notes.slice("Goes with: ".length);
  } else if ("boughtBy" in input) fields.boughtBy = cleanName(input.boughtBy);
  const goesWith = fields._goesWith;
  delete fields._goesWith;
  const props = toProps(fields);
  if (fields.status === "purchased") {
    const s = await snapshot();
    const same = findMatch(s.rows, fields.name, fields.link);
    if (same) {
      if (same.status === "purchased") fail("already_taken", TAKEN_MSG);
      if (same.hidden) fail("not_found", GONE_MSG);
      return { gift: await claimGift(same.id, { boughtBy: fields.boughtBy }), created: false };
    }
    if (!admin) {
      if (!ex.length) fail("forbidden", "Only Jimmy can add new gifts.");
      if (ex.every((x) => s.hiddenExtras.includes(x.key))) fail("not_found", GONE_MSG);
      if (goesWith !== undefined) {
        // an add-on note names the gift it goes with; keep it only if that gift is really on the list
        const parent = s.rows.find((g) => !g.hidden && norm(g.name) === norm(goesWith));
        props.Notes = { rich_text: rich(parent ? "Goes with: " + parent.name : "Add-on") };
        if (parent && CATEGORIES.includes(parent.category)) props.Category = { select: { name: parent.category } };
      }
    }
  }
  if (photo && photo.external) props.Photo = { files: [{ type: "external", name: "photo", external: { url: photo.external } }] };
  else if (admin && photo) props.Photo = await uploadPhoto(photo);
  const page = await notion("/pages", "POST", { parent: { type: "data_source_id", data_source_id: DS }, properties: props });
  return { gift: toGift(page), created: true };
}

/**
 * Change fields. Without admin only a claim ({ status: "purchased", boughtBy }) or an unclaim
 * ({ status: "idea" }, which needs the claim token) is allowed. Setting status "purchased" on a gift that is
 * already taken fails with already_taken.
 */
async function updateGift(id, patch = {}, { admin = false, token = "" } = {}) {
  if (!admin) {
    const keys = Object.keys(patch);
    const claimOnly = keys.length > 0 && keys.every((k) => k === "status" || k === "boughtBy") && (patch.status === "purchased" || patch.status === "idea");
    if (!claimOnly) fail("forbidden", OWNER_MSG);
    if (patch.status === "idea") return unclaimGift(id, { token });
  }
  if ("hidden" in patch && typeof patch.hidden !== "boolean") fail("bad_input", "hidden must be true or false.");
  if ("boughtBy" in patch) patch = { ...patch, boughtBy: cleanName(patch.boughtBy) };
  // Moving a row to "purchased" is read-check-write on Notion, which has no conditional write, so it runs under a short lock.
  if (patch.status === "purchased") return withClaimLock(id, () => writeUpdate(id, patch, admin));
  return writeUpdate(id, patch, admin);
}

/** Read the page, check it, write the change. For a claim this must run inside withClaimLock. */
async function writeUpdate(id, patch, admin) {
  const page = await giftPage(id, { allowHidden: admin });
  if (patch.status === "purchased" && toGift(page).status === "purchased") fail("already_taken", TAKEN_MSG);
  const props = toProps(patch);
  if ("hidden" in patch) props.Hidden = { checkbox: patch.hidden };
  if (patch.photo) props.Photo = await uploadPhoto(patch.photo);
  if (!Object.keys(props).length) return toGift(page);
  return toGift(await notion("/pages/" + id, "PATCH", { properties: props }));
}

/**
 * Run fn with a Redis lock on this gift, so two people claiming it at the same moment can't both win.
 * Lock held by someone else = they're mid-claim, so this one is already_taken. No Redis set up = no lock (as before).
 * Redis set up but failing = "busy": never claim without the lock.
 */
async function withClaimLock(id, fn) {
  if (!redis.configured()) return fn();
  let started = false;
  let r;
  try {
    r = await redis.withLock("lock:gift:" + bareId(id), 10000, () => ((started = true), fn()));
  } catch (e) {
    if (started) throw e; // fn's own error (already_taken, Notion trouble...) passes through
    fail("busy", "The list is busy. Please try again in a moment.");
  }
  if (!r.locked) fail("already_taken", TAKEN_MSG);
  return r.value;
}

/** Mark a gift as taken. */
async function claimGift(id, { boughtBy = "" } = {}) {
  return updateGift(id, { status: "purchased", boughtBy });
}

/**
 * Put a gift back on the list. Needs admin or the claim token. Safe to repeat. Works on hidden gifts too,
 * so people can undo their own claim.
 */
async function unclaimGift(id, { admin = false, token = "" } = {}) {
  if (!admin && !tokenKind(id, token)) fail("forbidden", UNCLAIM_MSG);
  const page = await giftPage(id, { allowHidden: true });
  if (toGift(page).status !== "purchased") return toGift(page);
  return toGift(await notion("/pages/" + id, "PATCH", { properties: toProps({ status: "idea", boughtBy: "" }) }));
}

/** Move a gift to Notion's trash. Needs admin, or the "made" token of the row the caller's claim created. */
async function removeGift(id, { admin = false, token = "" } = {}) {
  if (!admin && tokenKind(id, token) !== "made") fail("forbidden", "Only Jimmy can delete gifts.");
  const page = await giftPage(id, { allowHidden: true });
  if (!admin && toGift(page).status !== "purchased") fail("forbidden", "Only Jimmy can delete gifts.");
  await notion("/pages/" + id, "PATCH", { in_trash: true });
  return { ok: true };
}

/** Hide or show a snow globe idea, stocking stuffer or add-on by key ("idea:10", "stuffer:lego-60442", "addon:c6"). */
async function setExtraHidden(key, hidden) {
  key = String(key || "");
  if (!EXTRA_RE.test(key)) fail("bad_input", "That isn't an item key.");
  if (typeof hidden !== "boolean") fail("bad_input", "hidden must be true or false.");
  const s = await snapshot();
  const set = new Set(s.hiddenExtras);
  if (hidden) set.add(key);
  else set.delete(key);
  if (set.size > 500) fail("bad_input", "Too many hidden items.");
  const keys = [...set].sort();
  const text = [];
  let cur = "";
  for (const k of keys) {
    if (cur.length + k.length + 1 > 1900) text.push(cur), (cur = "");
    cur += k + " ";
  }
  if (cur) text.push(cur);
  const props = { Notes: { rich_text: text.map((c) => ({ type: "text", text: { content: c } })) }, Hidden: { checkbox: true } };
  if (s.settings || keys.length) await saveSettings(s.settings, props);
  return { hiddenExtras: keys };
}

module.exports = {
  CATEGORIES, GIFT_CARDS, CODES, GiftError, configured, isGiftCard, isAdmin, claimToken, cleanName, safeText, safeName,
  pageData, listGifts, getGift, addGift, updateGift, claimGift, unclaimGift, removeGift, setExtraHidden,
  _internal: { toGift, toProps, matches, findMatch, linkKey, norm, isSettingsRow, SETTINGS_TITLE, tokenKind, findExtras },
};
