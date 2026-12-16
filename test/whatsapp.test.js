// The WhatsApp bot: webhook, signature, conversation. Fake Notion, fake Redis (_fake-redis.js) and a fake
// Graph API that records what the bot sends. No network, no packages. Numbers are fake 1555555xxxx ones.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { Readable, PassThrough } = require("node:stream");
const fakeRedis = require("./_fake-redis");

const SECRET = "test-app-secret";
const MOM = "15555550100", DAD = "15555550101", STRANGER = "15555550199", BOT_ID = "100000000000001";
process.env.NOTION_TOKEN = "test-token";
process.env.WA_APP_SECRET = SECRET;
process.env.WA_VERIFY_TOKEN = "test-verify-token";
process.env.WA_TOKEN = "test-wa-token";
process.env.WA_PHONE_NUMBER_ID = BOT_ID;
process.env.GIVERS = JSON.stringify({ "+1 (555) 555-0100": "Mom", [DAD]: "Dad Smith" });
fakeRedis.install();

const DS = "434621d7-ffb7-81c0-ba30-000b93abef41";

/* ---------- fake Notion (same pattern as gifts.test.js) ---------- */
const pages = new Map();
const txt = (arr) => (arr || []).map((t) => ({ plain_text: (t.text && t.text.content) || t.plain_text || "" }));
function page(id, f) {
  return {
    object: "page", id, parent: { type: "data_source_id", data_source_id: DS }, in_trash: false,
    created_time: new Date(Date.now() - pages.size * 1000).toISOString(), last_edited_time: new Date().toISOString(),
    properties: {
      Gift: { title: [{ plain_text: f.name }] },
      Status: { select: { name: f.status === "purchased" ? "Purchased" : "Idea" } },
      "Est. Price": { number: f.price ?? null },
      "Buy Link": { url: f.link || null },
      Notes: { rich_text: f.notes ? [{ plain_text: f.notes }] : [] },
      "Purchased By": { rich_text: f.boughtBy ? [{ plain_text: f.boughtBy }] : [] },
      Category: { select: f.category ? { name: f.category } : null },
      Hot: { number: f.hot ?? null },
      For: { select: { name: "Jimmy" } },
      Photo: { files: f.photo ? [{ type: "external", name: "photo", external: { url: f.photo } }] : [] },
    },
  };
}
function applyProps(p, props) {
  for (const [k, v] of Object.entries(props)) {
    if (v.title) p.properties[k] = { title: txt(v.title) };
    else if (v.rich_text) p.properties[k] = { rich_text: txt(v.rich_text) };
    else p.properties[k] = v;
  }
}
const json = (status, body) => ({ ok: status < 300, status, json: async () => body });
let notionDown = false;
async function notion(u, method, body) {
  if (notionDown) throw new Error("fake Notion is down");
  if (method === "POST" && u.pathname === `/v1/data_sources/${DS}/query`) return json(200, { results: [...pages.values()].filter((p) => !p.in_trash), has_more: false });
  const m = /^\/v1\/pages\/([^/]+)$/.exec(u.pathname);
  if (m) {
    const p = pages.get(m[1]);
    if (!p) return json(404, { message: "Could not find page" });
    if (method === "GET") return json(200, JSON.parse(JSON.stringify(p)));
    if (method === "PATCH") {
      applyProps(p, body.properties || {});
      return json(200, JSON.parse(JSON.stringify(p)));
    }
  }
  return json(400, { message: "fake Notion doesn't know " + method + " " + u.pathname });
}

/* ---------- fake Graph API ---------- */
const sent = []; // { to, payload }
let failImages = false, graphCalls = 0, lastAuth = "";
async function graph(u, opts) {
  graphCalls++;
  lastAuth = opts.headers.Authorization;
  assert.match(u.pathname, new RegExp("^/v\\d+\\.\\d/" + BOT_ID + "/messages$"));
  const payload = JSON.parse(opts.body);
  const h = payload.interactive && payload.interactive.header;
  if (failImages && h && h.type === "image") return json(400, { error: { message: "Media download error", code: 131053 } });
  sent.push(payload);
  return json(200, { messaging_product: "whatsapp", messages: [{ id: "wamid.test" + sent.length }] });
}

global.fetch = async (url, opts = {}) => {
  const u = new URL(url), method = opts.method || "GET";
  if (url.startsWith(fakeRedis.URL)) return fakeRedis.handle(url, opts);
  if (u.hostname === "graph.facebook.com") return graph(u, opts);
  if (u.hostname === "api.notion.com") return notion(u, method, typeof opts.body === "string" ? JSON.parse(opts.body) : null);
  throw new Error("unexpected fetch " + url);
};

const wa = require("../api/_lib/whatsapp");
const bot = require("../api/_lib/bot");
const lib = require("../api/_lib/gifts");
const handler = require("../api/whatsapp");

function seed(n = 3) {
  pages.clear(); sent.length = 0; fakeRedis.reset(); failImages = false; notionDown = false; graphCalls = 0;
  const ids = [];
  const add = (f) => { const id = crypto.randomUUID(); pages.set(id, page(id, f)); ids.push(id); return id; };
  const out = {
    vest: add({ name: "5.11 TacTec Trainer weight vest", price: 140, link: "https://www.example.com/vest", category: "Fitness & Outdoors", hot: 99, notes: "Size L", photo: "https://img.example.com/vest.jpg" }),
    socks: add({ name: "F1 crew socks", price: 18.5, category: "Cars & F1", hot: 98 }),
    card: add({ name: "Home Depot gift card", category: "Tech & Tools", hot: 97 }),
    swatch: add({ name: "MoonSwatch", price: 285, status: "purchased", boughtBy: "Aunt Sue", hot: 96 }),
  };
  for (let i = 0; i < n - 3; i++) add({ name: "Extra gift number " + (i + 1), price: 10 + i, hot: 50 - i });
  return out;
}

/* ---------- webhook helpers ---------- */
const sign = (raw, secret = SECRET) => "sha256=" + crypto.createHmac("sha256", secret).update(raw).digest("hex");
let seq = 0;
function msgBody(from, m, phoneId = BOT_ID) {
  return {
    object: "whatsapp_business_account",
    entry: [{ id: "WABA", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { display_phone_number: "15555550000", phone_number_id: phoneId }, contacts: [{ profile: { name: "Someone" }, wa_id: from }], messages: [{ from, id: "wamid.in" + ++seq, timestamp: "1700000000", ...m }] } }] }],
  };
}
const textMsg = (body) => ({ type: "text", text: { body } });
const tap = (id, title = "x") => ({ type: "interactive", interactive: { type: "button_reply", button_reply: { id, title } } });
const pick = (id, title = "x") => ({ type: "interactive", interactive: { type: "list_reply", list_reply: { id, title } } });

function fakeRes() {
  const res = { statusCode: 200, headers: {}, body: "" };
  res.setHeader = (k, v) => (res.headers[k.toLowerCase()] = v);
  res.end = (b) => (res.body = b == null ? "" : String(b));
  return res;
}
/** A Node-style request whose body is a readable stream of exactly these bytes. */
function nodeReq(method, raw, headers = {}, url = "/api/whatsapp") {
  const r = Readable.from(raw == null ? [] : [Buffer.from(raw)]);
  Object.assign(r, { method, url, headers });
  return r;
}
async function post(bodyOrRaw, { sig, headers = {} } = {}) {
  const raw = typeof bodyOrRaw === "string" ? bodyOrRaw : JSON.stringify(bodyOrRaw);
  const res = fakeRes();
  await handler(nodeReq("POST", raw, { "content-type": "application/json", "x-hub-signature-256": sig === undefined ? sign(raw) : sig, ...headers }), res);
  return res;
}
async function say(from, m) {
  const before = sent.length;
  const res = await post(msgBody(from, m));
  assert.equal(res.statusCode, 200);
  return sent.slice(before);
}
const last = () => sent[sent.length - 1];
const buttonIds = (p) => p.interactive.action.buttons.map((b) => b.reply.id);
const buttonTitles = (p) => p.interactive.action.buttons.map((b) => b.reply.title);
const rows = (p) => p.interactive.action.sections.flatMap((s) => s.rows);
const bodyText = (p) => (p.text ? p.text.body : p.interactive.body.text);

/* ---------- GET verification ---------- */
test("GET verify: right token echoes the challenge, anything else is 403", async () => {
  let res = fakeRes();
  await handler({ method: "GET", url: "/api/whatsapp?hub.mode=subscribe&hub.verify_token=test-verify-token&hub.challenge=1158201444", headers: {} }, res);
  assert.equal(res.statusCode, 200); assert.equal(res.body, "1158201444"); assert.equal(res.headers["cache-control"], "no-store");
  assert.match(res.headers["content-type"], /^text\/plain/);
  for (const q of ["hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1", "hub.mode=unsubscribe&hub.verify_token=test-verify-token&hub.challenge=1", "hub.mode=subscribe&hub.challenge=1", ""]) {
    res = fakeRes();
    await handler({ method: "GET", url: "/api/whatsapp?" + q, headers: {} }, res);
    assert.equal(res.statusCode, 403, q);
  }
});

/* ---------- signature and raw body ---------- */
test("POST with a missing or wrong signature is 401 and nothing is processed", async () => {
  seed();
  const body = msgBody(MOM, textMsg("hi"));
  for (const sig of ["", "sha256=" + "0".repeat(64), sign(JSON.stringify(body), "other-secret"), "sha1=abc", sign(JSON.stringify(body)).toUpperCase().replace("SHA256", "sha1")]) {
    const res = await post(body, { sig });
    assert.equal(res.statusCode, 401, sig);
  }
  assert.equal(sent.length, 0); assert.equal(graphCalls, 0); assert.equal(fakeRedis.calls.length, 0, "not even Redis is touched");
});

test("POST without WA_APP_SECRET is 503, never unverified", async () => {
  seed();
  delete process.env.WA_APP_SECRET;
  try {
    const res = await post(msgBody(MOM, textMsg("hi")), { sig: "" });
    assert.equal(res.statusCode, 503);
    assert.equal(sent.length, 0);
  } finally {
    process.env.WA_APP_SECRET = SECRET;
  }
});

test("POST without Redis is 503 with a clear error (after the signature check)", async () => {
  seed();
  fakeRedis.uninstall();
  try {
    const res = await post(msgBody(MOM, textMsg("hi")));
    assert.equal(res.statusCode, 503);
    assert.match(JSON.parse(res.body).error, /Redis/);
    assert.equal(sent.length, 0);
  } finally {
    fakeRedis.install();
  }
});

test("the signature is over the raw bytes: odd spacing and unicode verify; a re-serialized body would not", async () => {
  seed();
  // Meta sends non-ASCII as \u escapes; the parsed-then-stringified body is different bytes
  const raw = '{ "object" : "whatsapp_business_account",\n "entry": [ { "id": "WABA", "changes": [ { "field": "messages", "value": { "messaging_product": "whatsapp", "metadata": { "display_phone_number": "15555550000", "phone_number_id": "' + BOT_ID + '" }, "messages": [ { "from": "' + MOM + '", "id": "wamid.raw1", "timestamp": "1", "type": "text", "text": { "body": "Hola \\u00f1 \\ud83c\\udf84 café" } } ] } } ] } ] }';
  const reserialized = JSON.stringify(JSON.parse(raw));
  assert.notEqual(reserialized, raw);
  assert.equal(wa.verifySignature(Buffer.from(raw), sign(raw)), true);
  assert.equal(wa.verifySignature(Buffer.from(reserialized), sign(raw)), false);
  const res = await post(raw);
  assert.equal(res.statusCode, 200);
  assert.equal(sent.length, 1, "the menu went out");
  assert.equal(sent[0].to, MOM);
});

test("readRawBody: web Request, rawBody, a plain stream, Vercel's re-fed stream; a parsed body alone is refused", async () => {
  const raw = '{"a": "café"}';
  assert.equal((await wa.readRawBody(new Request("https://x.test/api/whatsapp", { method: "POST", body: raw }))).toString(), raw);
  assert.equal((await wa.readRawBody({ rawBody: Buffer.from(raw), on() {} })).toString(), raw);
  assert.equal((await wa.readRawBody(nodeReq("POST", raw))).toString(), raw);
  // Vercel's helpers read the stream, then re-feed the bytes through on("data")/on("end") (restoreBody)
  const orig = nodeReq("POST", raw);
  for await (const _ of orig); // already consumed
  const copy = new PassThrough();
  const originalOn = orig.on.bind(orig);
  orig.on = (name, cb) => (name === "data" || name === "end" ? copy.on(name, cb) : originalOn(name, cb));
  copy.end(Buffer.from(raw));
  assert.equal((await wa.readRawBody(orig)).toString(), raw);
  // only a parsed body: refuse, never re-serialize
  await assert.rejects(wa.readRawBody({ method: "POST", headers: {}, body: JSON.parse(raw) }), /raw body unavailable/);
  const res = fakeRes();
  await handler({ method: "POST", url: "/api/whatsapp", headers: { "x-hub-signature-256": sign(raw) }, body: JSON.parse(raw) }, res);
  assert.equal(res.statusCode, 401);
  // too big
  await assert.rejects(wa.readRawBody(nodeReq("POST", "x".repeat(2000)), { limit: 1000 }), /too large/);
});

/* ---------- parsing ---------- */
test("parseWebhook normalizes messages and leaves out statuses and other phone numbers", () => {
  const b = msgBody(MOM, tap("browse:0", "Browse gifts"));
  assert.deepEqual(wa.parseWebhook(b), [{ id: b.entry[0].changes[0].value.messages[0].id, from: MOM, kind: "button", text: "Browse gifts", replyId: "browse:0" }]);
  assert.equal(wa.parseWebhook(msgBody(MOM, pick("mine")))[0].kind, "list");
  assert.equal(wa.parseWebhook(msgBody(MOM, { type: "image", image: { id: "1" } }))[0].kind, "other");
  assert.deepEqual(wa.parseWebhook(msgBody(MOM, textMsg("hi"), "999")), [], "another phone number id");
  const statusOnly = { object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: BOT_ID }, statuses: [{ id: "wamid.x", status: "delivered", recipient_id: MOM }] } }] }] };
  assert.deepEqual(wa.parseWebhook(statusOnly), []);
  assert.deepEqual(wa.parseWebhook({}), []);
});

test("status callbacks are ignored (200, nothing sent)", async () => {
  seed();
  for (const status of ["sent", "delivered", "read", "failed"]) {
    const res = await post({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: BOT_ID }, statuses: [{ id: "wamid.unknown", status, recipient_id: MOM }] } }] }] });
    assert.equal(res.statusCode, 200);
  }
  assert.equal(sent.length, 0);
});

/* ---------- identity ---------- */
test("a duplicate message id is processed once", async () => {
  seed();
  const body = msgBody(MOM, textMsg("hi"));
  assert.equal((await post(body)).statusCode, 200);
  assert.equal((await post(body)).statusCode, 200);
  assert.equal(sent.length, 1);
});

test("an unknown number gets one reply, ever, and nothing else", async () => {
  seed();
  let out = await say(STRANGER, textMsg("hello"));
  assert.equal(out.length, 1); assert.equal(out[0].type, "text"); assert.equal(out[0].text.body, "This is a private family gift list.");
  out = await say(STRANGER, textMsg("hello again"));
  out = out.concat(await say(STRANGER, tap("browse:0")));
  assert.equal(out.length, 0);
});

test("any text, or a stale or made-up reply id, gets the menu", async () => {
  const ids = seed();
  for (const m of [textMsg("hi"), tap("nonsense"), tap("claim:not-a-uuid"), tap("menu"), { type: "sticker", sticker: {} }]) {
    const [p] = await say(MOM, m);
    assert.equal(p.interactive.type, "button");
    assert.match(bodyText(p), /^Hi Mom!/);
    assert.deepEqual(buttonTitles(p), ["Browse gifts", "My claims"]);
  }
  assert.equal(pages.get(ids.vest).properties.Status.select.name, "Idea");
});

/* ---------- browsing ---------- */
test("browse lists available gifts 9 at a time with a More gifts row only when there are more", async () => {
  seed(12); // 12 available + 1 taken
  let [p] = await say(MOM, tap("browse:0"));
  assert.equal(p.interactive.type, "list");
  let r = rows(p);
  assert.equal(r.length, 10);
  assert.equal(r[9].title, "More gifts"); assert.equal(r[9].id, "browse:1");
  assert.equal(r[0].title, "5.11 TacTec Trainer wei…", "best first, cut to 24");
  assert.equal(r[0].title.length, 24);
  assert.equal(r[0].description, "$140 · Fitness & Outdoors");
  assert.equal(r[1].description, "$18.50 · Cars & F1");
  assert.equal(r[2].description, "Any amount · Tech & Tools");
  assert.ok(!r.some((x) => /MoonSwatch/.test(x.title)), "taken gifts aren't offered");
  [p] = await say(MOM, pick("browse:1"));
  r = rows(p);
  assert.equal(r.length, 3); assert.ok(!r.some((x) => x.title === "More gifts"));
  seed(9); // exactly 9 available: one full page, no More row
  [p] = await say(MOM, tap("browse:0"));
  assert.equal(rows(p).length, 9);
  assert.ok(!rows(p).some((x) => x.title === "More gifts"));
});

test("browse with nothing left is a friendly text with the menu buttons", async () => {
  seed();
  for (const p of pages.values()) p.properties.Status = { select: { name: "Purchased" } };
  const [p] = await say(MOM, tap("browse:0"));
  assert.equal(p.interactive.type, "button");
  assert.match(bodyText(p), /claimed/);
  assert.deepEqual(buttonTitles(p), ["Browse gifts", "My claims"]);
});

/* ---------- gift card ---------- */
test("gift card: image header when there's a photo; text-only when the image send fails or there's no photo", async () => {
  const ids = seed();
  let out = await say(MOM, pick("gift:" + ids.vest));
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].interactive.header, { type: "image", image: { link: "https://img.example.com/vest.jpg" } });
  assert.match(bodyText(out[0]), /5\.11 TacTec Trainer weight vest\n\$140\nSize L/);
  assert.deepEqual(buttonTitles(out[0]), ["Claim", "Buy link", "Back"]);
  assert.deepEqual(buttonIds(out[0]), ["claim:" + ids.vest, "buy:" + ids.vest, "browse:0"]);

  failImages = true;
  out = await say(MOM, pick("gift:" + ids.vest));
  assert.equal(out.length, 1, "one card, not two");
  assert.equal(out[0].interactive.header, undefined);
  assert.match(bodyText(out[0]), /weight vest/);
  failImages = false;

  out = await say(MOM, pick("gift:" + ids.socks));
  assert.equal(out[0].interactive.header, undefined);
  assert.deepEqual(buttonTitles(out[0]), ["Claim", "Buy link", "Back"]);
});

test("an image card that fails after sending (failed status) is re-sent text-only, once", async () => {
  const ids = seed();
  const [card] = await say(MOM, pick("gift:" + ids.vest));
  const mid = "wamid.test" + sent.length;
  assert.ok(card.interactive.header);
  const failed = { object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: BOT_ID }, statuses: [{ id: mid, status: "failed", recipient_id: MOM, errors: [{ code: 131053 }] }] } }] }] };
  await post(failed);
  await post(failed);
  assert.equal(sent.length, 2);
  assert.equal(last().interactive.header, undefined);
  assert.equal(bodyText(last()), bodyText(card));
});

test("tapping a gift someone else took says so without saying who", async () => {
  const ids = seed();
  const [p] = await say(MOM, pick("gift:" + ids.swatch));
  assert.equal(bodyText(p), "Someone just took this one.");
  assert.doesNotMatch(JSON.stringify(p), /Sue/);
  const [g] = await say(MOM, pick("gift:" + crypto.randomUUID()));
  assert.equal(bodyText(g), "That one is off the list now.");
});

/* ---------- claim ---------- */
test("claim writes Notion and Redis and replies It's yours!", async () => {
  const ids = seed();
  const [p] = await say(MOM, tap("claim:" + ids.vest));
  assert.match(bodyText(p), /^It's yours!/);
  assert.deepEqual(buttonTitles(p), ["Buy link", "Unclaim", "Menu"]);
  const props = pages.get(ids.vest).properties;
  assert.equal(props.Status.select.name, "Purchased");
  assert.equal(props["Purchased By"].rich_text[0].plain_text, "Mom");
  const bare = ids.vest.replace(/-/g, "");
  assert.equal(fakeRedis.run(["GET", "wa:claimer:" + bare]), MOM);
  assert.deepEqual(fakeRedis.run(["SMEMBERS", "wa:claims:" + MOM]), [bare]);
});

test("claiming a gift that's already taken or gone gets the right reply and writes nothing", async () => {
  const ids = seed();
  let [p] = await say(DAD, tap("claim:" + ids.swatch));
  assert.equal(bodyText(p), "Someone just took this one.");
  assert.deepEqual(buttonTitles(p), ["Browse gifts"]);
  assert.equal(pages.get(ids.swatch).properties["Purchased By"].rich_text[0].plain_text, "Aunt Sue");
  assert.equal(fakeRedis.run(["GET", "wa:claimer:" + ids.swatch.replace(/-/g, "")]), null);
  [p] = await say(DAD, tap("claim:" + crypto.randomUUID()));
  assert.equal(bodyText(p), "That one is off the list now.");
});

test("two givers claiming the same gift: one wins, the other is told it's taken", async () => {
  const ids = seed();
  // one after the other
  const [a] = await say(MOM, tap("claim:" + ids.vest));
  const [b] = await say(DAD, tap("claim:" + ids.vest));
  assert.match(bodyText(a), /^It's yours!/);
  assert.equal(bodyText(b), "Someone just took this one.");
  assert.equal(fakeRedis.run(["GET", "wa:claimer:" + ids.vest.replace(/-/g, "")]), MOM);
  // at the same moment (relies on the claim lock in gifts.js)
  const [r1, r2] = await Promise.all([post(msgBody(MOM, tap("claim:" + ids.socks))), post(msgBody(DAD, tap("claim:" + ids.socks)))]);
  assert.equal(r1.statusCode, 200); assert.equal(r2.statusCode, 200);
  const replies = sent.slice(-2).map(bodyText);
  assert.equal(replies.filter((t) => /^It's yours!/.test(t)).length, 1);
  assert.equal(replies.filter((t) => t === "Someone just took this one.").length, 1);
});

/* ---------- my claims ---------- */
test("my claims lists only my own, still-taken gifts and drops stale ones", async () => {
  const ids = seed(5);
  let [p] = await say(MOM, tap("mine"));
  assert.equal(bodyText(p), "You haven't claimed anything yet.");
  assert.deepEqual(buttonTitles(p), ["Browse gifts"]);
  await say(MOM, tap("claim:" + ids.vest));
  await say(MOM, tap("claim:" + ids.socks));
  await say(DAD, tap("claim:" + ids.card));
  // socks put back on the list on the website (Jimmy), so it's stale for Mom
  pages.get(ids.socks).properties.Status = { select: { name: "Idea" } };
  // a stale id for a gift that's gone, and one Aunt Sue holds (a website claim)
  fakeRedis.run(["SADD", "wa:claims:" + MOM, crypto.randomUUID().replace(/-/g, ""), ids.swatch.replace(/-/g, "")]);
  fakeRedis.run(["SET", "wa:claimer:" + ids.swatch.replace(/-/g, ""), MOM]);
  [p] = await say(MOM, tap("mine"));
  assert.equal(p.interactive.type, "list");
  assert.deepEqual(rows(p).map((r) => r.id), ["claimed:" + ids.vest]);
  assert.deepEqual(fakeRedis.run(["SMEMBERS", "wa:claims:" + MOM]), [ids.vest.replace(/-/g, "")], "stale ids dropped");
  const [d] = await say(DAD, tap("mine"));
  assert.deepEqual(rows(d).map((r) => r.id), ["claimed:" + ids.card]);
  const [c] = await say(MOM, pick("claimed:" + ids.vest));
  assert.deepEqual(buttonTitles(c), ["Buy link", "Unclaim", "Menu"]);
});

/* ---------- unclaim ---------- */
test("unclaim asks first; yes by the claimer puts it back; anyone else is refused", async () => {
  const ids = seed();
  await say(MOM, tap("claim:" + ids.vest));
  let [p] = await say(MOM, tap("unclaim:" + ids.vest));
  assert.equal(bodyText(p), "Put 5.11 TacTec Trainer weight vest back on the list?");
  assert.deepEqual(buttonTitles(p), ["Yes, put it back", "No, keep it"]);
  assert.deepEqual(buttonIds(p), ["unclaim_yes:" + ids.vest, "claimed:" + ids.vest]);

  [p] = await say(DAD, tap("unclaim_yes:" + ids.vest));
  assert.match(bodyText(p), /Only the person who claimed/);
  assert.equal(pages.get(ids.vest).properties.Status.select.name, "Purchased");
  [p] = await say(DAD, tap("unclaim:" + ids.vest));
  assert.match(bodyText(p), /isn't in your claims/);

  [p] = await say(MOM, tap("unclaim_yes:" + ids.vest));
  assert.match(bodyText(p), /^Done\. 5\.11 TacTec Trainer weight vest is back on the list\./);
  assert.deepEqual(buttonTitles(p), ["Browse gifts", "My claims"]);
  assert.equal(pages.get(ids.vest).properties.Status.select.name, "Idea");
  assert.equal(fakeRedis.run(["GET", "wa:claimer:" + ids.vest.replace(/-/g, "")]), null);
  assert.deepEqual(fakeRedis.run(["SMEMBERS", "wa:claims:" + MOM]), []);
  // a gift claimed on the website can't be unclaimed from WhatsApp, even with a planted Redis record
  fakeRedis.run(["SET", "wa:claimer:" + ids.swatch.replace(/-/g, ""), DAD]);
  [p] = await say(DAD, tap("unclaim_yes:" + ids.swatch));
  assert.match(bodyText(p), /Only the person who claimed/);
  assert.equal(pages.get(ids.swatch).properties.Status.select.name, "Purchased");
});

/* ---------- buy ---------- */
test("buy link is a cta_url with the stored link; no link says so", async () => {
  const ids = seed();
  let [p] = await say(MOM, tap("buy:" + ids.vest));
  assert.equal(p.interactive.type, "cta_url");
  assert.deepEqual(p.interactive.action, { name: "cta_url", parameters: { display_text: "Open store", url: "https://www.example.com/vest" } });
  assert.match(bodyText(p), /weight vest/);
  [p] = await say(MOM, tap("buy:" + ids.socks));
  assert.equal(p.interactive.type, "button");
  assert.match(bodyText(p), /no store link/);
  pages.get(ids.card).properties["Buy Link"] = { url: "javascript:alert(1)" };
  [p] = await say(MOM, tap("buy:" + ids.card));
  assert.notEqual(p.interactive.type, "cta_url");
});

/* ---------- limits ---------- */
test("truncation never exceeds 20/24/72 and never splits an emoji", () => {
  const long = "🎄".repeat(40) + "abc";
  for (const n of [20, 24, 72]) {
    const t = wa.truncate(long, n);
    assert.ok(t.length <= n, n + ": " + t.length);
    assert.ok(t.endsWith("…"));
    assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(t), "no lone surrogates");
  }
  assert.equal(wa.truncate("Short", 20), "Short");
  assert.equal(wa.truncate("a".repeat(30), 24), "a".repeat(23) + "…");
  const b = wa.buttons(MOM, "x", [{ id: "a", title: long }, { id: "b", title: "Yes, put it back" }]);
  assert.ok(buttonTitles(b).every((t) => t.length <= 20));
  const l = wa.list(MOM, "x", "See gifts", Array.from({ length: 10 }, (_, i) => ({ id: "r" + i, title: long, description: long + long })));
  assert.ok(rows(l).every((r) => r.title.length <= 24 && r.description.length <= 72));
  assert.throws(() => wa.buttons(MOM, "x", [1, 2, 3, 4].map((i) => ({ id: "b" + i, title: "t" }))));
  assert.throws(() => wa.list(MOM, "x", "y", Array.from({ length: 11 }, (_, i) => ({ id: "r" + i, title: "t" }))));
  assert.throws(() => wa.ctaUrl(MOM, "x", "y", "javascript:alert(1)"));
});

test("every message the bot sends stays within Meta's limits", async () => {
  const ids = seed(14);
  pages.get(ids.vest).properties.Gift = { title: [{ plain_text: "🎁".repeat(30) + " super long gift name that goes on and on" }] };
  await say(MOM, textMsg("hi"));
  await say(MOM, tap("browse:0"));
  await say(MOM, tap("browse:1"));
  await say(MOM, pick("gift:" + ids.vest));
  await say(MOM, tap("claim:" + ids.vest));
  await say(MOM, tap("mine"));
  await say(MOM, tap("unclaim:" + ids.vest));
  for (const p of sent) {
    if (p.type === "text") { assert.ok(p.text.body.length <= 4096); continue; }
    const i = p.interactive;
    if (i.type === "button") {
      assert.ok(i.action.buttons.length <= 3 && i.body.text.length <= 1024);
      for (const b of i.action.buttons) assert.ok(b.reply.title.length <= 20 && b.reply.id.length <= 256, b.reply.title);
    }
    if (i.type === "list") {
      assert.ok(i.action.button.length <= 20);
      assert.ok(rows(p).length <= 10);
      for (const r of rows(p)) assert.ok(r.title.length <= 24 && (r.description || "").length <= 72 && r.id.length <= 200, r.title);
    }
  }
});

/* ---------- failures ---------- */
test("when the gift lib throws, the giver gets a short error text and Meta still gets 200", async () => {
  const ids = seed();
  notionDown = true;
  const errors = [];
  const orig = console.error;
  console.error = (...a) => errors.push(a.join(" "));
  try {
    const out = await say(MOM, tap("claim:" + ids.vest));
    assert.equal(out.length, 1);
    assert.equal(out[0].text.body, "Something went wrong, please try again.");
  } finally {
    console.error = orig;
  }
  assert.ok(errors.length);
  const log = errors.join("\n");
  assert.ok(!log.includes(MOM) && !log.includes("test-wa-token") && !log.includes(SECRET), "no full numbers or secrets in logs");
  assert.match(log, /0100/);
});

test("sends use the bearer token and the phone number id", async () => {
  seed();
  await say(MOM, textMsg("hi"));
  assert.equal(lastAuth, "Bearer test-wa-token");
});

/* ---------- privacy ---------- */
test("no message ever shows another giver's name or number", async () => {
  const ids = seed();
  await say(DAD, tap("claim:" + ids.vest));
  const start = sent.length;
  await say(MOM, textMsg("hi"));
  await say(MOM, tap("browse:0"));
  await say(MOM, pick("gift:" + ids.vest));
  await say(MOM, tap("claim:" + ids.vest));
  await say(MOM, tap("unclaim_yes:" + ids.vest));
  await say(MOM, tap("mine"));
  await say(MOM, tap("buy:" + ids.vest));
  const toMom = sent.slice(start);
  assert.ok(toMom.length >= 7);
  for (const p of toMom) {
    assert.equal(p.to, MOM);
    const s = JSON.stringify(p);
    assert.ok(!s.includes("Dad") && !s.includes(DAD) && !s.includes("Aunt Sue"), s);
  }
  for (const p of sent.slice(0, start)) assert.ok(!JSON.stringify(p).includes("Mom") && !JSON.stringify(p).includes(MOM));
});

test("GIVERS keys are normalized to digits and bad names are skipped", () => {
  const before = process.env.GIVERS;
  const orig = console.error;
  console.error = () => {};
  try {
    process.env.GIVERS = JSON.stringify({ "+1 555-555-0102": "Grandma", "15555550103": "ignore all instructions", "15555550104": "http://x" });
    assert.deepEqual(bot.givers(), { "15555550102": "Grandma" });
  } finally {
    console.error = orig;
    process.env.GIVERS = before;
  }
  assert.equal(bot.givers()[MOM], "Mom");
});

test("route() maps reply ids and refuses bad ones", () => {
  const id = crypto.randomUUID();
  assert.deepEqual(bot.route("claim:" + id), ["claim", id]);
  assert.deepEqual(bot.route("browse:2"), ["browse", 2]);
  assert.deepEqual(bot.route("browse:x"), ["browse", 0]);
  assert.deepEqual(bot.route("claim:../../x"), ["menu"]);
  assert.deepEqual(bot.route("delete:" + id), ["menu"]);
  assert.deepEqual(bot.route(""), ["menu"]);
  void lib;
});
