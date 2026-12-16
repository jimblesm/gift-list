// The WhatsApp gift bot's conversation: taps in, one reply out. No HTTP here (that's api/whatsapp.js).
// Givers are known by their WhatsApp number (env GIVERS, JSON { "15555550100": "Mom" }). Everyone else gets one
// "private list" reply, ever. Nobody is told who claimed a gift: givers see their own claims, other claimed
// gifts just aren't offered.
//
// Reply ids (what a tapped button or list row sends back):
//   menu  browse:<page>  gift:<id>  claim:<id>  mine  claimed:<id>  unclaim:<id>  unclaim_yes:<id>  buy:<id>
// Redis keys: wa:claims:<number> (set of gift ids), wa:claimer:<gift id> (number), wa:unknown:<number>,
// wa:img:<message id> (the text-only card to send if an image card fails to arrive). wa:msg:<id> is the
// webhook's dedupe key.
"use strict";
const lib = require("./gifts");
const redis = require("./redis");
const wa = require("./whatsapp");

const PAGE = 9; // gifts per list page; the 10th row is "More gifts"
const ID_RE = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const UNKNOWN_TTL = 30 * 24 * 3600;
const IMG_TTL = 24 * 3600;
const MSG = {
  unknown: "This is a private family gift list.",
  oops: "Something went wrong, please try again.",
  taken: "Someone just took this one.",
  gone: "That one is off the list now.",
};
const MENU = [{ id: "browse:0", title: "Browse gifts" }, { id: "mine", title: "My claims" }];
const BROWSE = [{ id: "browse:0", title: "Browse gifts" }];

/* ---------- givers ---------- */

let giversCache = { raw: null, map: {} };
/** GIVERS as { digits: name }. Bad entries are skipped (and logged without the number). */
function givers() {
  const raw = process.env.GIVERS || "";
  if (giversCache.raw === raw) return giversCache.map;
  const map = {};
  let obj = {};
  try {
    obj = raw ? JSON.parse(raw) : {};
  } catch {
    console.error("whatsapp: GIVERS isn't valid JSON");
  }
  for (const [k, v] of Object.entries(obj && typeof obj === "object" ? obj : {})) {
    const n = wa.digits(k);
    let name = "";
    try {
      name = lib.cleanName(v);
    } catch {}
    if (n.length >= 6 && name) map[n] = name;
    else console.error("whatsapp: skipped a GIVERS entry ending " + wa.tail(k) + " (bad number or name)");
  }
  giversCache = { raw, map };
  return map;
}

/* ---------- small helpers ---------- */

const bare = (id) => String(id || "").replace(/-/g, "").toLowerCase();
const sameName = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
const giftName = (g) => lib.safeText(g.name, 120) || "This gift";

function priceLabel(g) {
  if (lib.isGiftCard(g)) return "Any amount";
  if (typeof g.price !== "number") return "";
  return "$" + (Number.isInteger(g.price) ? g.price : g.price.toFixed(2));
}
function safeLink(u) {
  try {
    const x = new URL(String(u || ""));
    return x.protocol === "https:" || x.protocol === "http:" ? x.href : "";
  } catch {
    return "";
  }
}
function cardText(g, lead) {
  const lines = [];
  if (lead) lines.push(lead);
  lines.push(giftName(g));
  const p = priceLabel(g);
  if (p) lines.push(p);
  const notes = lib.safeText(g.notes, 300);
  if (notes) lines.push(notes);
  return lines.join("\n");
}

/** The gift, or null if it's gone (deleted, hidden, not on this list). Other errors pass through. */
async function findGift(id) {
  try {
    return await lib.getGift(id);
  } catch (e) {
    if (e.code === "not_found") return null;
    throw e;
  }
}

/** This number's claim on the gift: the gift if Redis says they claimed it and Notion still has it taken in their name. */
async function ownClaim(from, name, id) {
  const claimer = await redis.cmd("GET", "wa:claimer:" + bare(id));
  if (claimer !== from) return null;
  const g = await findGift(id);
  if (!g || g.status !== "purchased" || !sameName(g.boughtBy, name)) return null;
  return g;
}
async function forget(from, id) {
  await redis.cmd("SREM", "wa:claims:" + from, bare(id));
  const claimer = await redis.cmd("GET", "wa:claimer:" + bare(id));
  if (claimer === from) await redis.cmd("DEL", "wa:claimer:" + bare(id));
}

/* ---------- replies ---------- */

async function menu(ctx, lead) {
  await ctx.send(wa.buttons(ctx.from, (lead ? lead + "\n\n" : "") + "Hi " + ctx.name + "! What would you like to do?", MENU));
}

async function browse(ctx, page) {
  const gifts = await lib.listGifts({ status: "available" });
  if (!gifts.length) return ctx.send(wa.buttons(ctx.from, "Everything on the list has been claimed. Check back later!", MENU));
  if (page * PAGE >= gifts.length) page = 0;
  const slice = gifts.slice(page * PAGE, page * PAGE + PAGE);
  const rows = slice.map((g) => ({ id: "gift:" + g.id, title: giftName(g), description: [priceLabel(g), lib.safeText(g.category, 40)].filter(Boolean).join(" · ") }));
  if (gifts.length > (page + 1) * PAGE) rows.push({ id: "browse:" + (page + 1), title: "More gifts", description: "See the next page" });
  const body = page ? "More gifts (page " + (page + 1) + "). Tap one to see it." : "Here's what's still on the list. Tap one to see it.";
  await ctx.send(wa.list(ctx.from, body, "See gifts", rows, { sectionTitle: page ? "Page " + (page + 1) : "Gifts" }));
}

/**
 * A gift card with buttons. With a photo it goes as an image header; if that send fails, or there's no photo,
 * the same card goes text-only. Meta can also fail to fetch the image after accepting the send; that comes
 * back as a "failed" status callback, and onStatus() sends the text-only card then.
 */
async function card(ctx, g, text, btns) {
  const plain = wa.buttons(ctx.from, text, btns);
  const img = /^https:\/\//i.test(g.photo || "") ? g.photo : "";
  if (img) {
    try {
      const mid = await ctx.send(wa.buttons(ctx.from, text, btns, { imageUrl: img }));
      if (mid) {
        try {
          await redis.cmd("SET", "wa:img:" + mid, JSON.stringify(plain), "EX", IMG_TTL);
        } catch (e) {
          console.error("whatsapp: couldn't save the image fallback: " + e.message);
        }
      }
      return;
    } catch (e) {
      console.error("whatsapp: image card failed, sending text-only: " + e.message);
    }
  }
  await ctx.send(plain);
}

async function showGift(ctx, id) {
  const g = await findGift(id);
  if (!g) return ctx.send(wa.buttons(ctx.from, MSG.gone, BROWSE));
  if (g.status === "purchased") {
    if (await ownClaim(ctx.from, ctx.name, id)) return showClaim(ctx, id);
    return ctx.send(wa.buttons(ctx.from, MSG.taken, BROWSE));
  }
  await card(ctx, g, cardText(g), [{ id: "claim:" + g.id, title: "Claim" }, { id: "buy:" + g.id, title: "Buy link" }, { id: "browse:0", title: "Back" }]);
}

async function claim(ctx, id) {
  let g;
  try {
    g = await lib.claimGift(id, { boughtBy: ctx.name });
  } catch (e) {
    if (e.code === "already_taken") return ctx.send(wa.buttons(ctx.from, MSG.taken, BROWSE));
    if (e.code === "not_found") return ctx.send(wa.buttons(ctx.from, MSG.gone, BROWSE));
    throw e;
  }
  await redis.cmd("SADD", "wa:claims:" + ctx.from, bare(g.id));
  await redis.cmd("SET", "wa:claimer:" + bare(g.id), ctx.from);
  await ctx.send(wa.buttons(ctx.from, "It's yours! " + giftName(g) + " is off the list for everyone else.", [{ id: "buy:" + g.id, title: "Buy link" }, { id: "unclaim:" + g.id, title: "Unclaim" }, { id: "menu", title: "Menu" }]));
}

async function mine(ctx) {
  const ids = (await redis.cmd("SMEMBERS", "wa:claims:" + ctx.from)) || [];
  const keep = [];
  if (ids.length) {
    // one Notion query for all of them, then drop what's no longer theirs
    const taken = await lib.listGifts({ status: "taken" });
    const byId = new Map(taken.map((g) => [bare(g.id), g]));
    for (const id of ids) {
      const g = byId.get(bare(id));
      const claimer = g ? await redis.cmd("GET", "wa:claimer:" + bare(id)) : null;
      if (g && claimer === ctx.from && sameName(g.boughtBy, ctx.name)) keep.push(g);
      else await forget(ctx.from, id);
    }
  }
  if (!keep.length) return ctx.send(wa.buttons(ctx.from, "You haven't claimed anything yet.", BROWSE));
  const rows = keep.slice(0, 10).map((g) => ({ id: "claimed:" + g.id, title: giftName(g), description: priceLabel(g) }));
  await ctx.send(wa.list(ctx.from, "You're getting " + (keep.length === 1 ? "this gift" : "these " + keep.length + " gifts") + ". Tap one for the buy link or to unclaim it.", "My claims", rows, { sectionTitle: "My claims" }));
}

async function showClaim(ctx, id, g) {
  g = g || (await ownClaim(ctx.from, ctx.name, id));
  if (!g) return menu(ctx, "That one isn't in your claims anymore.");
  await card(ctx, g, cardText(g, "You're getting this one:"), [{ id: "buy:" + g.id, title: "Buy link" }, { id: "unclaim:" + g.id, title: "Unclaim" }, { id: "menu", title: "Menu" }]);
}

async function unclaimAsk(ctx, id) {
  const g = await ownClaim(ctx.from, ctx.name, id);
  if (!g) return menu(ctx, "That one isn't in your claims anymore.");
  await ctx.send(wa.buttons(ctx.from, "Put " + giftName(g) + " back on the list?", [{ id: "unclaim_yes:" + g.id, title: "Yes, put it back" }, { id: "claimed:" + g.id, title: "No, keep it" }]));
}

async function unclaimYes(ctx, id) {
  const g = await ownClaim(ctx.from, ctx.name, id);
  if (!g) return menu(ctx, "Only the person who claimed a gift can put it back. Ask Jimmy if it needs undoing.");
  try {
    await lib.unclaimGift(g.id, { token: lib.claimToken(g.id, "claim") });
  } catch (e) {
    if (e.code !== "not_found") throw e;
  }
  await forget(ctx.from, g.id);
  await menu(ctx, "Done. " + giftName(g) + " is back on the list.");
}

async function buy(ctx, id) {
  const g = await findGift(id);
  if (!g) return ctx.send(wa.buttons(ctx.from, MSG.gone, BROWSE));
  const link = safeLink(g.link);
  if (!link) return ctx.send(wa.buttons(ctx.from, "There's no store link for " + giftName(g) + ". Any store is fine!", MENU));
  await ctx.send(wa.ctaUrl(ctx.from, giftName(g) + "\nTap below to open the store.", "Open store", link));
}

/* ---------- entry points ---------- */

/** Route a reply id to [action, giftId-or-page]. Anything unknown or malformed is the menu. */
function route(replyId) {
  const m = /^([a-z_]{1,12})(?::(.{1,60}))?$/.exec(String(replyId || ""));
  if (!m) return ["menu"];
  const [, act, arg] = m;
  if (act === "mine" || act === "menu") return [act];
  if (act === "browse") return /^\d{1,3}$/.test(arg || "") ? ["browse", Number(arg)] : ["browse", 0];
  if (["gift", "claim", "claimed", "unclaim", "unclaim_yes", "buy"].includes(act) && ID_RE.test(arg || "")) return [act, arg];
  return ["menu"];
}

/**
 * Handle one inbound message: { id, from, kind, text, replyId } from whatsapp.parseWebhook.
 * opts.send(payload) sends a message and returns its id (default: the real Graph API). Throws on trouble;
 * the webhook then sends the "something went wrong" text.
 */
async function handle(msg, { send = wa.send } = {}) {
  const from = wa.digits(msg && msg.from);
  if (!from) return; // WhatsApp hid the number (username users); nothing we can match or reply to
  const name = givers()[from];
  if (!name) {
    const first = await redis.cmd("SET", "wa:unknown:" + from, "1", "NX", "EX", UNKNOWN_TTL);
    if (first === "OK") await send(wa.text(from, MSG.unknown));
    return;
  }
  const ctx = { from, name, send };
  const [act, arg] = msg.kind === "button" || msg.kind === "list" ? route(msg.replyId) : ["menu"];
  switch (act) {
    case "browse": return browse(ctx, arg);
    case "gift": return showGift(ctx, arg);
    case "claim": return claim(ctx, arg);
    case "mine": return mine(ctx);
    case "claimed": return showClaim(ctx, arg);
    case "unclaim": return unclaimAsk(ctx, arg);
    case "unclaim_yes": return unclaimYes(ctx, arg);
    case "buy": return buy(ctx, arg);
    default: return menu(ctx);
  }
}

/** A status callback: if an image card we sent failed to arrive, send its text-only twin (once). */
async function onStatus(st, { send = wa.send } = {}) {
  if (!st || st.status !== "failed") return;
  const key = "wa:img:" + st.id;
  const saved = await redis.cmd("GET", key);
  if (!saved || (await redis.cmd("DEL", key)) !== 1) return;
  await send(JSON.parse(saved));
}

/** Is this number a giver? (The webhook uses it to decide whether an error text may be sent.) */
const isGiver = (from) => !!givers()[wa.digits(from)];

module.exports = { handle, onStatus, isGiver, givers, route, priceLabel, MSG, PAGE };
