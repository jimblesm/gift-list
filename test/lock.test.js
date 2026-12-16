// The claim lock: many people claiming one gift at once, with the in-memory fake Notion and fake Redis.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

process.env.NOTION_TOKEN = "test-token";
process.env.GEO_LOCK = "0"; // skip the Washington-only write check
const fake = require("./_fake-redis");
const DS = "434621d7-ffb7-81c0-ba30-000b93abef41";

/* ---------- fake Notion, with an artificial delay so races are real ---------- */
const pages = new Map();
let delay = 20;
let redisDown = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (status, body) => ({ ok: status < 300, status, json: async () => body });
function page(id, f) {
  return {
    object: "page", id, parent: { type: "data_source_id", data_source_id: DS }, in_trash: false,
    created_time: new Date().toISOString(), last_edited_time: new Date().toISOString(),
    properties: {
      Gift: { title: [{ plain_text: f.name }] },
      Status: { select: { name: f.status === "purchased" ? "Purchased" : "Idea" } },
      "Purchased By": { rich_text: f.boughtBy ? [{ plain_text: f.boughtBy }] : [] },
    },
  };
}
const txt = (arr) => (arr || []).map((t) => ({ plain_text: (t.text && t.text.content) || t.plain_text || "" }));
global.fetch = async (url, opts = {}) => {
  if (String(url).startsWith(fake.URL)) return redisDown ? json(500, { error: "down" }) : fake.handle(url, opts);
  const u = new URL(url), method = opts.method || "GET", body = typeof opts.body === "string" ? JSON.parse(opts.body) : null;
  const m = /^\/v1\/pages\/([^/]+)$/.exec(u.pathname);
  if (m) {
    const p = pages.get(m[1]);
    if (!p) return json(404, { message: "Could not find page" });
    const snap = JSON.parse(JSON.stringify(p)); // what Notion would answer at this instant
    await sleep(delay);
    if (method === "GET") return json(200, snap);
    if (method === "PATCH") {
      for (const [k, v] of Object.entries(body.properties || {})) p.properties[k] = v.rich_text ? { rich_text: txt(v.rich_text) } : v;
      return json(200, p);
    }
  }
  return json(400, { message: "fake Notion doesn't know " + method + " " + u.pathname });
};

const lib = require("../api/_lib/gifts");
const handler = require("../api/gifts");

function seed() {
  pages.clear(); fake.reset(); delay = 20; redisDown = false;
  const id = randomUUID();
  pages.set(id, page(id, { name: "Race gift" }));
  return id;
}
const stored = (id) => ({ status: pages.get(id).properties.Status.select.name, by: txt(pages.get(id).properties["Purchased By"].rich_text)[0]?.plain_text || "" });
const lockKey = (id) => "lock:gift:" + id.replace(/-/g, "").toLowerCase();

let ip = 0;
function call(method, url, body) {
  const [path, qs] = url.split("?");
  const query = Object.fromEntries(new URLSearchParams(qs || ""));
  const headers = { host: "gifts.test", "content-type": "application/json", "x-real-ip": "10.0.0." + ++ip };
  return new Promise((resolve) => {
    const res = { headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; }, end() { resolve({ status: this.statusCode, body: null }); return this; } };
    handler({ method, url, query, headers, body: JSON.stringify(body) }, res);
  });
}

test("with Redis: 10 simultaneous claimGift calls, exactly one wins", async () => {
  const id = seed();
  fake.install();
  try {
    const r = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => lib.claimGift(id, { boughtBy: "Person " + String.fromCharCode(65 + i) })));
    const won = r.filter((x) => x.status === "fulfilled");
    const lost = r.filter((x) => x.status === "rejected");
    assert.equal(won.length, 1);
    assert.equal(lost.length, 9);
    for (const x of lost) assert.equal(x.reason.code, "already_taken");
    assert.equal(stored(id).status, "Purchased");
    assert.equal(stored(id).by, won[0].value.boughtBy);
  } finally { fake.uninstall(); }
});

test("with Redis: the same race through the HTTP handler", async () => {
  const id = seed();
  fake.install();
  try {
    const r = await Promise.all(Array.from({ length: 10 }, (_, i) => call("POST", `/api/gifts/${id}/claim`, { boughtBy: "Person " + String.fromCharCode(65 + i) })));
    const won = r.filter((x) => x.status === 200);
    assert.equal(won.length, 1);
    assert.equal(r.filter((x) => x.status === 409 && x.body.code === "already_taken").length, 9);
    assert.equal(stored(id).by, won[0].body.gift.boughtBy);
  } finally { fake.uninstall(); }
});

test("without Redis: a claim works and a second claim is already_taken", async () => {
  const id = seed();
  fake.uninstall();
  assert.equal((await lib.claimGift(id, { boughtBy: "Grandma" })).boughtBy, "Grandma");
  await assert.rejects(lib.claimGift(id, { boughtBy: "Bob" }), { code: "already_taken" });
  assert.equal(fake.calls.length, 0, "Redis was never called");
});

test("Redis erroring: the claim fails with busy and the row is not claimed", async () => {
  const id = seed();
  fake.install();
  redisDown = true;
  try {
    await assert.rejects(lib.claimGift(id, { boughtBy: "Grandma" }), { code: "busy", status: 503 });
    assert.equal(stored(id).status, "Idea");
    assert.equal(stored(id).by, "");
  } finally { fake.uninstall(); }
});

test("the lock is released after a successful claim and after a failed one", async () => {
  const id = seed();
  fake.install();
  try {
    await lib.claimGift(id, { boughtBy: "Grandma" });
    assert.equal(fake.store.has(lockKey(id)), false, "released after success");
    await assert.rejects(lib.claimGift(id, { boughtBy: "Bob" }), { code: "already_taken" });
    assert.equal(fake.store.has(lockKey(id)), false, "released after already_taken");
    await assert.rejects(lib.claimGift(randomUUID(), { boughtBy: "Bob" }), { code: "not_found" });
    assert.equal([...fake.store.keys()].filter((k) => k.startsWith("lock:gift:")).length, 0, "released after not_found");
  } finally { fake.uninstall(); }
});
