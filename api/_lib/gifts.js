// Everything the wish list can do, as plain async functions with plain-object inputs and outputs.
// api/gifts.js is a thin HTTP wrapper around these, and api/_lib/tools.js describes the family-facing
// ones as MCP-style tools, so an MCP server or agent connector can be added later without changing this file.
//
// Storage: one Notion data source (env NOTION_TOKEN, optional NOTION_DATA_SOURCE_ID).
// Errors: every failure is a GiftError with an HTTP-style .status and a stable .code (see CODES).
"use strict";

const NOTION = "https://api.notion.com/v1";
const VERSION = "2025-09-03";
const DS = process.env.NOTION_DATA_SOURCE_ID || "434621d7-ffb7-81c0-ba30-000b93abef41";
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const CATEGORIES = ["Cars & F1", "Watches & Style", "Tech & Tools", "Food & Drink", "Fitness & Outdoors"];
const GIFT_CARDS = "Gift cards"; // a filter value, not a Notion category: anything named "... gift card"
const ID_RE = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

const CODES = {
  bad_input: 400, // missing or invalid field
  not_found: 404, // no such gift in this list (or it was deleted)
  already_taken: 409, // someone already claimed it
  not_configured: 500, // NOTION_TOKEN missing
  notion_unreachable: 502, // token wrong or database not shared with the integration
  notion_error: 502,
  busy: 503, // Notion rate limit
};
const TAKEN_MSG = "Someone just took this one! Pick another?";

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

function configured() {
  return !!process.env.NOTION_TOKEN;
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
  const st = f.status || "all";
  if (!["all", "available", "taken", "idea", "purchased"].includes(st)) fail("bad_input", 'status must be "available", "taken" or "all".');
  if (f.category && f.category !== GIFT_CARDS && !CATEGORIES.includes(f.category))
    fail("bad_input", "category must be one of: " + CATEGORIES.concat(GIFT_CARDS).join(", ") + ".");
}

/** Gifts on the list, best ("hot") first. */
async function listGifts(filters = {}) {
  checkFilters(filters);
  const hot = (g) => (typeof g.hot === "number" ? g.hot : 50);
  return (await queryAll()).filter((g) => matches(g, filters)).sort((a, b) => hot(b) - hot(a) || b.createdAt - a.createdAt);
}

/** The Notion page for a gift id, but only if it belongs to this list. */
async function giftPage(id) {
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
  return page;
}

async function getGift(id) {
  return toGift(await giftPage(id));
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
async function addGift(input = {}) {
  const fields = { status: "idea", forWho: "Jimmy", ...input, name: input.name };
  const props = toProps(fields);
  if (fields.status === "purchased") {
    const same = findMatch(await queryAll(), fields.name, fields.link);
    if (same) {
      if (same.status === "purchased") fail("already_taken", TAKEN_MSG);
      return { gift: await claimGift(same.id, { boughtBy: fields.boughtBy }), created: false };
    }
  }
  if (input.photo) props.Photo = await uploadPhoto(input.photo);
  const page = await notion("/pages", "POST", { parent: { type: "data_source_id", data_source_id: DS }, properties: props });
  return { gift: toGift(page), created: true };
}

/** Change any fields. Setting status "purchased" on a gift that is already taken fails with already_taken. */
async function updateGift(id, patch = {}) {
  const page = await giftPage(id);
  if (patch.status === "purchased" && toGift(page).status === "purchased") fail("already_taken", TAKEN_MSG);
  const props = toProps(patch);
  if (patch.photo) props.Photo = await uploadPhoto(patch.photo);
  if (!Object.keys(props).length) return toGift(page);
  return toGift(await notion("/pages/" + id, "PATCH", { properties: props }));
}

/** Mark a gift as taken. */
async function claimGift(id, { boughtBy = "" } = {}) {
  return updateGift(id, { status: "purchased", boughtBy });
}

/** Put a gift back on the list. Safe to repeat. */
async function unclaimGift(id) {
  const page = await giftPage(id);
  if (toGift(page).status !== "purchased") return toGift(page);
  return toGift(await notion("/pages/" + id, "PATCH", { properties: toProps({ status: "idea", boughtBy: "" }) }));
}

/** Move a gift to Notion's trash. */
async function removeGift(id) {
  await giftPage(id);
  await notion("/pages/" + id, "PATCH", { in_trash: true });
  return { ok: true };
}

module.exports = {
  CATEGORIES, GIFT_CARDS, CODES, GiftError, configured, isGiftCard,
  listGifts, getGift, addGift, updateGift, claimGift, unclaimGift, removeGift,
  _internal: { toGift, toProps, matches, findMatch, linkKey, norm },
};
