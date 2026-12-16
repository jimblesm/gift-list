// WhatsApp Cloud API helpers for the family bot: check Meta's signature, read the webhook, build and send replies.
// No packages: plain fetch to the Graph API. The conversation itself is in bot.js.
// Env: WA_TOKEN (access token), WA_PHONE_NUMBER_ID (the bot's phone number id, not the number itself),
// WA_APP_SECRET (signs webhooks), WA_VERIFY_TOKEN (webhook setup), optional WA_GRAPH_VERSION (default below).
// Limits are Meta's (interactive reply buttons, list and cta_url message docs); builders cut text to fit.
"use strict";
const crypto = require("node:crypto");

const GRAPH = "https://graph.facebook.com";
const DEFAULT_VERSION = "v26.0";
const LIMITS = {
  text: 4096, // plain text body
  body: 1024, // body of a button or cta_url message
  listBody: 4096,
  buttons: 3,
  buttonTitle: 20,
  buttonId: 256,
  rows: 10, // across all sections
  rowTitle: 24,
  rowDescription: 72,
  rowId: 200,
  sectionTitle: 24,
  listButton: 20,
  ctaText: 20,
};
const MAX_BODY_BYTES = 1024 * 1024; // webhook bodies are a few KB; anything this big isn't Meta

const version = () => (/^v\d{1,3}\.\d$/.test(process.env.WA_GRAPH_VERSION || "") ? process.env.WA_GRAPH_VERSION : DEFAULT_VERSION);
const digits = (s) => String(s == null ? "" : s).replace(/\D+/g, "");

/** Sending needs the token and the phone number id. */
function configured() {
  return !!process.env.WA_TOKEN && /^\d+$/.test(process.env.WA_PHONE_NUMBER_ID || "");
}

/** Last 4 digits only, for logs. */
const tail = (n) => "…" + digits(n).slice(-4);

/**
 * Cut text to at most n UTF-16 units, ending in "…" when cut. Cuts between whole characters (never inside a
 * surrogate pair, and between graphemes where Intl.Segmenter exists, so emoji and accents stay whole).
 */
function truncate(s, n) {
  s = String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  if (s.length <= n) return s;
  const room = n - 1; // leave space for the "…"
  let out = "";
  const parts = typeof Intl !== "undefined" && Intl.Segmenter ? Array.from(new Intl.Segmenter("en", { granularity: "grapheme" }).segment(s), (x) => x.segment) : Array.from(s);
  for (const p of parts) {
    if (out.length + p.length > room) break;
    out += p;
  }
  return out.trimEnd() + "…";
}
/** Multi-line text cut to n (keeps line breaks, which truncate() flattens). */
function clipBody(s, n) {
  s = String(s == null ? "" : s).replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (s.length <= n) return s;
  return truncate(s.slice(0, n + 1), n); // only very long notes get here
}

/* ---------- inbound ---------- */

/**
 * Read the request body exactly as sent, for the signature check. Tries, in order:
 *  1. a web-standard Request (Vercel's documented way to get the raw body: request.arrayBuffer());
 *  2. a raw Buffer some hosts put on req.rawBody;
 *  3. the Node request stream, read with on("data")/on("end"). Vercel's Node helpers buffer the body first and
 *     re-feed it through exactly those two events, so this still works after them; for await would not.
 * Never falls back to the parsed req.body: re-serialized JSON isn't the bytes Meta signed. Throws instead.
 */
async function readRawBody(req, { limit = MAX_BODY_BYTES, timeoutMs = 3000 } = {}) {
  if (!req) throw new Error("no request");
  if (typeof req.arrayBuffer === "function" && req.headers && typeof req.headers.get === "function") {
    const buf = Buffer.from(await req.arrayBuffer());
    if (buf.length > limit) throw new Error("body too large");
    return buf;
  }
  if (req.rawBody instanceof Uint8Array) {
    if (req.rawBody.length > limit) throw new Error("body too large");
    return Buffer.from(req.rawBody);
  }
  if (typeof req.on !== "function") throw new Error("raw body unavailable");
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0, done = false;
    const finish = (err, val) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      err ? reject(err) : resolve(val);
    };
    const timer = setTimeout(() => finish(new Error("raw body unavailable (stream already read)")), timeoutMs);
    req.on("data", (c) => {
      const b = typeof c === "string" ? Buffer.from(c, "utf8") : Buffer.from(c);
      size += b.length;
      if (size > limit) return finish(new Error("body too large"));
      chunks.push(b);
    });
    req.on("end", () => finish(null, Buffer.concat(chunks)));
    req.on("error", (e) => finish(e));
  });
}

/** True only if headerValue is "sha256=<hex>" of HMAC-SHA256(rawBody, WA_APP_SECRET). rawBody must be the raw bytes. */
function verifySignature(rawBody, headerValue) {
  const secret = process.env.WA_APP_SECRET;
  if (!secret) return false;
  if (!(rawBody instanceof Uint8Array) && typeof rawBody !== "string") return false;
  const m = /^sha256=([0-9a-f]{64})$/i.exec(String(headerValue || "").trim());
  if (!m) return false;
  const want = crypto.createHmac("sha256", secret).update(rawBody).digest();
  return crypto.timingSafeEqual(want, Buffer.from(m[1], "hex"));
}

/** The changes in a webhook body that are for our phone number. */
function ourValues(body) {
  const mine = process.env.WA_PHONE_NUMBER_ID || "";
  const out = [];
  if (!mine || !body || body.object !== "whatsapp_business_account" || !Array.isArray(body.entry)) return out;
  for (const e of body.entry) {
    for (const c of (e && Array.isArray(e.changes) && e.changes) || []) {
      const v = c && c.value;
      if (c.field !== "messages" || !v || !v.metadata || String(v.metadata.phone_number_id) !== mine) continue;
      out.push(v);
    }
  }
  return out;
}

/**
 * Inbound messages in a webhook body, as [{ id, from, kind: "text"|"button"|"list"|"other", text, replyId }].
 * Status callbacks (sent/delivered/read) and anything for another phone number are left out. `from` is digits
 * only, or "" when WhatsApp hid the number (a user with a username who hasn't chatted with us in 30 days).
 */
function parseWebhook(body) {
  const out = [];
  for (const v of ourValues(body)) {
    for (const m of (Array.isArray(v.messages) && v.messages) || []) {
      if (!m || typeof m.id !== "string" || !m.id) continue;
      const msg = { id: m.id.slice(0, 200), from: digits(m.from).slice(0, 20), kind: "other", text: "", replyId: "" };
      if (m.type === "text" && m.text) Object.assign(msg, { kind: "text", text: String(m.text.body || "").slice(0, 1000) });
      else if (m.type === "interactive" && m.interactive) {
        const i = m.interactive;
        if (i.type === "button_reply" && i.button_reply) Object.assign(msg, { kind: "button", replyId: String(i.button_reply.id || "").slice(0, 256), text: String(i.button_reply.title || "").slice(0, 60) });
        else if (i.type === "list_reply" && i.list_reply) Object.assign(msg, { kind: "list", replyId: String(i.list_reply.id || "").slice(0, 256), text: String(i.list_reply.title || "").slice(0, 60) });
      }
      out.push(msg);
    }
  }
  return out;
}

/** Status callbacks for our number: [{ id, status, recipient }]. The bot only uses "failed" (image fallback). */
function parseStatuses(body) {
  const out = [];
  for (const v of ourValues(body)) {
    for (const s of (Array.isArray(v.statuses) && v.statuses) || []) {
      if (s && typeof s.id === "string") out.push({ id: s.id.slice(0, 200), status: String(s.status || ""), recipient: digits(s.recipient_id) });
    }
  }
  return out;
}

/* ---------- outbound: builders (pure) ---------- */

const base = (to) => ({ messaging_product: "whatsapp", recipient_type: "individual", to: digits(to) });

function text(to, body) {
  return { ...base(to), type: "text", text: { preview_url: false, body: clipBody(body, LIMITS.text) } };
}

/** Up to 3 reply buttons [{ id, title }], optionally with an image header (a public https URL). */
function buttons(to, body, list, { imageUrl = "" } = {}) {
  if (!Array.isArray(list) || list.length < 1 || list.length > LIMITS.buttons) throw new Error("1 to 3 buttons");
  const interactive = {
    type: "button",
    body: { text: clipBody(body, LIMITS.body) },
    action: {
      buttons: list.map((b) => {
        if (!b.id || String(b.id).length > LIMITS.buttonId) throw new Error("bad button id");
        return { type: "reply", reply: { id: String(b.id), title: truncate(b.title, LIMITS.buttonTitle) } };
      }),
    },
  };
  if (imageUrl) interactive.header = { type: "image", image: { link: imageUrl } };
  return { ...base(to), type: "interactive", interactive };
}

/** A list message: one section of up to 10 rows [{ id, title, description }]. */
function list(to, body, buttonLabel, rows, { sectionTitle = "Gifts" } = {}) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > LIMITS.rows) throw new Error("1 to 10 rows");
  return {
    ...base(to),
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: clipBody(body, LIMITS.listBody) },
      action: {
        button: truncate(buttonLabel, LIMITS.listButton),
        sections: [
          {
            title: truncate(sectionTitle, LIMITS.sectionTitle),
            rows: rows.map((r) => {
              if (!r.id || String(r.id).length > LIMITS.rowId) throw new Error("bad row id");
              const row = { id: String(r.id), title: truncate(r.title, LIMITS.rowTitle) };
              const d = truncate(r.description, LIMITS.rowDescription);
              if (d) row.description = d;
              return row;
            }),
          },
        ],
      },
    },
  };
}

/** One button that opens a web page. url must be http(s). */
function ctaUrl(to, body, label, url) {
  if (!/^https?:\/\//i.test(String(url || ""))) throw new Error("cta url must be http(s)");
  return {
    ...base(to),
    type: "interactive",
    interactive: {
      type: "cta_url",
      body: { text: clipBody(body, LIMITS.body) },
      action: { name: "cta_url", parameters: { display_text: truncate(label, LIMITS.ctaText), url: String(url) } },
    },
  };
}

/* ---------- outbound: sending ---------- */

/** POST one message. Returns the new message id (wamid...). Throws on any failure; the error never holds the token. */
async function send(payload) {
  if (!configured()) throw new Error("WhatsApp isn't set up: WA_TOKEN or WA_PHONE_NUMBER_ID is missing.");
  const r = await fetch(GRAPH + "/" + version() + "/" + process.env.WA_PHONE_NUMBER_ID + "/messages", {
    method: "POST",
    headers: { Authorization: "Bearer " + process.env.WA_TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const e = new Error("WhatsApp send failed: " + ((j.error && (j.error.code + " " + String(j.error.message || "").slice(0, 200))) || r.status));
    e.status = r.status;
    e.waCode = j.error && j.error.code;
    throw e;
  }
  return (j.messages && j.messages[0] && j.messages[0].id) || "";
}

module.exports = { LIMITS, configured, version, digits, tail, truncate, readRawBody, verifySignature, parseWebhook, parseStatuses, text, buttons, list, ctaUrl, send };
