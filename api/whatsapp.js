// Vercel serverless function: the WhatsApp Cloud API webhook for the family gift bot.
//   GET  Meta's one-time check: hub.mode=subscribe + hub.verify_token = WA_VERIFY_TOKEN -> hub.challenge.
//   POST messages from WhatsApp. The X-Hub-Signature-256 header is checked over the raw bytes first.
// All the work (Notion, replies) happens before the 200, because Vercel may freeze the function after it.
// Always 200 once the signature is good, even if a reply failed, so Meta doesn't keep retrying; retries that
// do come are dropped by message id (Redis wa:msg:<id>).
// Not behind guard.checkWrite: Meta's servers aren't in Washington and don't send this site's Origin. Who may
// do what is decided by the sender's number (GIVERS) in _lib/bot.js.
// Env: WA_TOKEN, WA_PHONE_NUMBER_ID, WA_APP_SECRET, WA_VERIFY_TOKEN, GIVERS, Redis (see _lib/redis.js), NOTION_TOKEN.
"use strict";
const crypto = require("node:crypto");
const wa = require("./_lib/whatsapp");
const bot = require("./_lib/bot");
const redis = require("./_lib/redis");

const DEDUPE_TTL = 7 * 24 * 3600; // Meta retries for up to 7 days

function reply(res, status, body, type = "application/json") {
  res.statusCode = status;
  res.setHeader("Content-Type", type + "; charset=utf-8");
  res.end(type === "application/json" ? JSON.stringify(body) : String(body));
}
const header = (req, name) => {
  const h = req.headers || {};
  return String((typeof h.get === "function" ? h.get(name) : h[name]) || "");
};
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest();

function verifyGet(req, res) {
  const q = new URL(req.url || "/", "http://localhost").searchParams;
  const want = process.env.WA_VERIFY_TOKEN || "";
  const got = q.get("hub.verify_token") || "";
  const ok = !!want && q.get("hub.mode") === "subscribe" && crypto.timingSafeEqual(sha(got), sha(want));
  const challenge = q.get("hub.challenge") || "";
  if (!ok || !/^[A-Za-z0-9_-]{1,200}$/.test(challenge)) return reply(res, 403, "Forbidden", "text/plain");
  return reply(res, 200, challenge, "text/plain");
}

/** Handle one message: dedupe, then the bot. Never throws. */
async function one(msg) {
  try {
    const first = await redis.cmd("SET", "wa:msg:" + msg.id, "1", "NX", "EX", DEDUPE_TTL);
    if (first !== "OK") return; // a retry of one we've done
    await bot.handle(msg);
  } catch (e) {
    console.error("whatsapp: message from " + wa.tail(msg.from) + " failed: " + ((e && e.message) || e));
    if (!bot.isGiver(msg.from)) return; // strangers get the one "private list" reply, nothing else
    try {
      await wa.send(wa.text(msg.from, bot.MSG.oops));
    } catch (e2) {
      console.error("whatsapp: couldn't send the error reply: " + ((e2 && e2.message) || e2));
    }
  }
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") return verifyGet(req, res);
  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return reply(res, 405, { error: "Method not allowed", code: "bad_input" });
  }
  if (!process.env.WA_APP_SECRET) return reply(res, 503, { error: "The WhatsApp bot isn't set up: WA_APP_SECRET is missing.", code: "not_configured" });
  let raw;
  try {
    raw = await wa.readRawBody(req);
  } catch (e) {
    console.error("whatsapp: couldn't read the raw body: " + e.message);
    return reply(res, 401, { error: "Can't verify this request.", code: "forbidden" });
  }
  if (!wa.verifySignature(raw, header(req, "x-hub-signature-256"))) return reply(res, 401, { error: "Bad signature.", code: "forbidden" });
  if (!redis.configured()) return reply(res, 503, { error: "The WhatsApp bot needs Redis: UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are missing.", code: "not_configured" });
  if (!wa.configured()) return reply(res, 503, { error: "The WhatsApp bot isn't set up: WA_TOKEN or WA_PHONE_NUMBER_ID is missing.", code: "not_configured" });
  let body;
  try {
    body = JSON.parse(raw.toString("utf8"));
  } catch {
    return reply(res, 400, { error: "The body isn't JSON.", code: "bad_input" });
  }
  // one at a time, so one person's quick taps are answered in order
  for (const msg of wa.parseWebhook(body)) await one(msg);
  for (const st of wa.parseStatuses(body)) {
    if (st.status !== "failed") continue;
    try {
      await bot.onStatus(st);
    } catch (e) {
      console.error("whatsapp: image fallback for " + wa.tail(st.recipient) + " failed: " + e.message);
    }
  }
  return reply(res, 200, { ok: true });
};

module.exports.readRawBody = wa.readRawBody;
