// Runs with `npm test` (Node 18+, no packages). Notion is replaced by a small in-memory fake.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

process.env.NOTION_TOKEN = "test-token";
const DS = "434621d7-ffb7-81c0-ba30-000b93abef41";

/* ---------- fake Notion ---------- */
const pages = new Map();
const calls = [];
const txt = (arr) => (arr || []).map((t) => ({ plain_text: (t.text && t.text.content) || t.plain_text || "" }));
function page(id, f, parentDs = DS) {
  return {
    object: "page", id, parent: { type: "data_source_id", data_source_id: parentDs }, in_trash: false,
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
      Photo: { files: [] },
    },
  };
}
function applyProps(p, props) {
  for (const [k, v] of Object.entries(props)) {
    if (v.title) p.properties[k] = { title: txt(v.title) };
    else if (v.rich_text) p.properties[k] = { rich_text: txt(v.rich_text) };
    else p.properties[k] = v;
  }
  p.last_edited_time = new Date().toISOString();
}
const json = (status, body) => ({ ok: status < 300, status, json: async () => body });
global.fetch = async (url, opts = {}) => {
  const u = new URL(url), method = opts.method || "GET", body = opts.body ? JSON.parse(opts.body) : null;
  calls.push([method, u.pathname, body]);
  if (method === "POST" && u.pathname === `/v1/data_sources/${DS}/query`)
    return json(200, { results: [...pages.values()].filter((p) => p.parent.data_source_id === DS && !p.in_trash), has_more: false });
  const m = /^\/v1\/pages\/([^/]+)$/.exec(u.pathname);
  if (m) {
    const p = pages.get(m[1]);
    if (!p) return json(404, { message: "Could not find page with ID: " + m[1] });
    if (method === "GET") return json(200, p);
    if (method === "PATCH") {
      if (body.in_trash) p.in_trash = true;
      if (body.properties) applyProps(p, body.properties);
      return json(200, p);
    }
  }
  if (method === "POST" && u.pathname === "/v1/pages") {
    const id = randomUUID(), p = page(id, { name: "" });
    applyProps(p, body.properties); pages.set(id, p);
    return json(200, p);
  }
  return json(400, { message: "fake Notion doesn't know " + method + " " + u.pathname });
};
function seed() {
  pages.clear(); calls.length = 0;
  const add = (f, ds) => { const id = randomUUID(); pages.set(id, page(id, f, ds)); return id; };
  return {
    vest: add({ name: "5.11 TacTec Trainer weight vest", price: 140, link: "https://www.511tactical.com/vest", category: "Fitness & Outdoors", hot: 93 }),
    swatch: add({ name: 'MoonSwatch "Mission to the Moon"', price: 285, category: "Watches & Style", hot: 88, status: "purchased", boughtBy: "Aunt Sue" }),
    socks: add({ name: "F1 x PacSun crew socks", price: 18, category: "Cars & F1", hot: 85, notes: "Size L" }),
    card: add({ name: "Home Depot gift card", category: "Tech & Tools", hot: 48 }),
    other: add({ name: "Somebody else's page", price: 5 }, "00000000-0000-0000-0000-000000000000"),
  };
}

const lib = require("../api/_lib/gifts");
const tools = require("../api/_lib/tools");
const handler = require("../api/gifts");

/* ---------- core ---------- */
test("listGifts filters by status, category, price and text; gift cards pass price filters", async () => {
  seed();
  assert.equal((await lib.listGifts()).length, 4);
  assert.deepEqual((await lib.listGifts({ status: "available" })).map((g) => g.name).sort(), ["5.11 TacTec Trainer weight vest", "F1 x PacSun crew socks", "Home Depot gift card"].sort());
  assert.equal((await lib.listGifts({ status: "taken" }))[0].boughtBy, "Aunt Sue");
  assert.deepEqual((await lib.listGifts({ maxPrice: 50 })).map((g) => g.name).sort(), ["F1 x PacSun crew socks", "Home Depot gift card"].sort());
  assert.deepEqual((await lib.listGifts({ category: "Gift cards" })).map((g) => g.name), ["Home Depot gift card"]);
  assert.deepEqual((await lib.listGifts({ q: "size l" })).map((g) => g.name), ["F1 x PacSun crew socks"]);
  assert.equal((await lib.listGifts())[0].name, "5.11 TacTec Trainer weight vest", "hottest first");
  await assert.rejects(lib.listGifts({ category: "Boats" }), { code: "bad_input" });
});

test("claimGift marks a gift taken, and refuses a gift that is already taken", async () => {
  const ids = seed();
  const g = await lib.claimGift(ids.vest, { boughtBy: "Grandma" });
  assert.equal(g.status, "purchased"); assert.equal(g.boughtBy, "Grandma");
  calls.length = 0;
  await assert.rejects(lib.claimGift(ids.swatch, { boughtBy: "Uncle Bob" }), { code: "already_taken", status: 409 });
  assert.equal(calls.filter(([m]) => m === "PATCH").length, 0, "no write when it's already taken");
});

test("unclaimGift puts it back and is safe to repeat", async () => {
  const ids = seed();
  assert.equal((await lib.unclaimGift(ids.swatch)).status, "idea");
  calls.length = 0;
  assert.equal((await lib.unclaimGift(ids.swatch)).status, "idea");
  assert.equal(calls.filter(([m]) => m === "PATCH").length, 0);
});

test("addGift with status purchased claims an existing copy instead of duplicating it", async () => {
  const ids = seed();
  const r1 = await lib.addGift({ name: "F1 x PacSun Crew Socks", status: "purchased", boughtBy: "Mom" });
  assert.equal(r1.created, false); assert.equal(r1.gift.id, ids.socks); assert.equal(r1.gift.status, "purchased");
  await lib.claimGift(ids.vest, { boughtBy: "Grandma" });
  await assert.rejects(lib.addGift({ name: "A different name", link: "511tactical.com/vest/", status: "purchased" }), { code: "already_taken" }, "same store link counts as the same gift");
  const r3 = await lib.addGift({ name: "Astronaut ice cream", price: 4.99, status: "purchased", boughtBy: "Dad", category: "Food & Drink" });
  assert.equal(r3.created, true); assert.equal(r3.gift.status, "purchased"); assert.equal(r3.gift.forWho, "Jimmy");
  await assert.rejects(lib.addGift({ name: "   " }), { code: "bad_input" });
  await assert.rejects(lib.addGift({ name: "x", status: "bought" }), { code: "bad_input" });
});

test("gifts outside this list, and bad ids, are refused", async () => {
  const ids = seed();
  await assert.rejects(lib.getGift(ids.other), { code: "not_found" });
  await assert.rejects(lib.getGift("../../users/me"), { code: "bad_input" });
  await assert.rejects(lib.removeGift(randomUUID()), { code: "not_found" });
  assert.deepEqual(await lib.removeGift(ids.card), { ok: true });
  await assert.rejects(lib.getGift(ids.card), { code: "not_found" });
});

/* ---------- HTTP ---------- */
function call(method, url, body) {
  const [path, qs] = url.split("?");
  const query = Object.fromEntries(new URLSearchParams(qs || ""));
  return new Promise((resolve) => {
    const res = { headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; } };
    handler({ method, url, query, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) }, res);
  });
}

test("HTTP: path routes and query routes both work", async () => {
  const ids = seed();
  assert.equal((await call("GET", "/api/gifts")).body.gifts.length, 4);
  assert.equal((await call("GET", "/api/gifts?status=available&max_price=50")).body.gifts.length, 2);
  assert.equal((await call("GET", `/api/gifts/${ids.vest}`)).body.gift.id, ids.vest);
  assert.equal((await call("GET", `/api/gifts?id=${ids.vest}`)).body.gift.id, ids.vest);
  const c = await call("POST", `/api/gifts/${ids.vest}/claim`, { boughtBy: "Grandma" });
  assert.equal(c.status, 200); assert.equal(c.body.gift.boughtBy, "Grandma");
  const again = await call("POST", `/api/gifts?id=${ids.vest}&action=claim`, { boughtBy: "Bob" });
  assert.equal(again.status, 409); assert.equal(again.body.code, "already_taken"); assert.match(again.body.error, /took this one/);
  assert.equal((await call("POST", `/api/gifts/${ids.vest}/unclaim`)).body.gift.status, "idea");
});

test("HTTP: what the page sends still works (POST, PATCH, DELETE) and errors carry a code", async () => {
  const ids = seed();
  const p = await call("POST", "/api/gifts", { name: "Cape Cod polishing cloths", price: 7.95, status: "purchased", boughtBy: "Aunt Sue", forWho: "Jimmy" });
  assert.equal(p.status, 201); assert.equal(p.body.created, true);
  const dup = await call("POST", "/api/gifts", { name: "Cape Cod polishing cloths", status: "purchased", boughtBy: "Mom" });
  assert.equal(dup.status, 409);
  const claim = await call("PATCH", `/api/gifts?id=${ids.socks}`, { status: "purchased", boughtBy: "Mom" });
  assert.equal(claim.body.gift.status, "purchased");
  assert.equal((await call("PATCH", `/api/gifts?id=${ids.socks}`, { status: "purchased", boughtBy: "Dad" })).status, 409);
  assert.equal((await call("PATCH", `/api/gifts?id=${ids.socks}`, { status: "idea", boughtBy: "" })).body.gift.status, "idea");
  assert.equal((await call("PATCH", `/api/gifts?id=${ids.socks}`, { name: "F1 socks, size L" })).body.gift.name, "F1 socks, size L");
  assert.deepEqual((await call("DELETE", `/api/gifts?id=${ids.card}`)).body, { ok: true });
  const bad = await call("POST", "/api/gifts", "{not json");
  assert.equal(bad.status, 400); assert.equal(bad.body.code, "bad_input");
  assert.equal((await call("PUT", "/api/gifts")).status, 405);
});

/* ---------- MCP-style tools ---------- */
test("tool definitions are MCP-shaped", () => {
  for (const d of tools.definitions()) {
    assert.match(d.name, /^[a-z][a-z0-9_]{0,63}$/);
    assert.ok(d.description.length > 20);
    assert.equal(d.inputSchema.type, "object");
    assert.equal(d.inputSchema.additionalProperties, false);
    assert.equal(typeof d.annotations.readOnlyHint, "boolean");
  }
});

test("tools: list, claim, unclaim and stocking stuffers", async () => {
  const ids = seed();
  const l = await tools.callTool("list_gifts", {});
  assert.equal(l.count, 3, "available only by default");
  assert.ok(l.gifts.every((g) => g.available && !("photo" in g)));
  assert.equal(l.gifts.find((g) => g.name.includes("gift card")).any_amount, true);
  const c = await tools.callTool("claim_gift", { id: ids.vest, buyer_name: "Grandma" });
  assert.equal(c.gift.taken_by, "Grandma");
  assert.equal((await tools.callTool("claim_gift", { id: ids.vest })).error.code, "already_taken");
  assert.equal((await tools.callTool("claim_gift", { id: ids.vest, sneaky: 1 })).error.code, "bad_input");
  assert.equal((await tools.callTool("unclaim_gift", { id: ids.vest })).gift.available, true);
  const s = await tools.callTool("list_stocking_stuffers", { max_price: 8 });
  assert.ok(s.count > 0 && s.stuffers.every((x) => x.price <= 8 && x.available));
  const pick = s.stuffers[0];
  const cs = await tools.callTool("claim_stocking_stuffer", { stuffer_id: pick.stuffer_id, buyer_name: "Dad" });
  assert.equal(cs.gift.taken_by, "Dad"); assert.match(cs.gift.notes, /^Stocking stuffer\./);
  const s2 = await tools.callTool("list_stocking_stuffers", { max_price: 8 });
  assert.equal(s2.stuffers.find((x) => x.stuffer_id === pick.stuffer_id).available, false);
  assert.equal((await tools.callTool("no_such_tool", {})).error.code, "bad_input");
});
