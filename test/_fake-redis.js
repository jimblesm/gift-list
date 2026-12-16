// In-memory stand-in for Upstash's REST API, for tests. Not a test file itself.
//   const fake = require("./_fake-redis"); fake.install(); // sets the env vars
//   then route fetch calls whose URL starts with fake.URL to fake.handle(url, opts)
// Supports: SET (NX, PX, EX), GET, DEL, EXISTS, SADD, SREM, SMEMBERS, SISMEMBER, EXPIRE, and the unlock EVAL.
"use strict";
const URL_ = "https://fake-redis.test";
const store = new Map(); // key -> { v: string | Set, exp: ms | 0 }
const calls = [];

const live = (k) => {
  const e = store.get(k);
  if (e && e.exp && e.exp <= Date.now()) {
    store.delete(k);
    return undefined;
  }
  return e;
};

function run(args) {
  const [name, ...a] = args.map(String);
  switch (name.toUpperCase()) {
    case "SET": {
      const [k, v, ...opts] = a;
      const up = opts.map((o) => o.toUpperCase());
      if (up.includes("NX") && live(k)) return null;
      let exp = 0;
      if (up.includes("PX")) exp = Date.now() + Number(opts[up.indexOf("PX") + 1]);
      if (up.includes("EX")) exp = Date.now() + 1000 * Number(opts[up.indexOf("EX") + 1]);
      store.set(k, { v, exp });
      return "OK";
    }
    case "GET": {
      const e = live(a[0]);
      return e && typeof e.v === "string" ? e.v : null;
    }
    case "DEL": {
      let n = 0;
      for (const k of a) if (live(k) && store.delete(k)) n++;
      return n;
    }
    case "EXISTS":
      return a.filter((k) => live(k)).length;
    case "EXPIRE": {
      const e = live(a[0]);
      if (!e) return 0;
      e.exp = Date.now() + 1000 * Number(a[1]);
      return 1;
    }
    case "SADD": {
      const [k, ...ms] = a;
      let e = live(k);
      if (!e) store.set(k, (e = { v: new Set(), exp: 0 }));
      let n = 0;
      for (const m of ms) if (!e.v.has(m)) (e.v.add(m), n++);
      return n;
    }
    case "SREM": {
      const [k, ...ms] = a;
      const e = live(k);
      let n = 0;
      if (e) for (const m of ms) if (e.v.delete(m)) n++;
      return n;
    }
    case "SMEMBERS": {
      const e = live(a[0]);
      return e ? [...e.v] : [];
    }
    case "SISMEMBER": {
      const e = live(a[0]);
      return e && e.v.has(a[1]) ? 1 : 0;
    }
    case "EVAL": {
      // only the compare-and-delete unlock script: EVAL script 1 key value
      const [, , k, v] = a;
      const e = live(k);
      if (e && e.v === v) {
        store.delete(k);
        return 1;
      }
      return 0;
    }
    default:
      throw new Error("fake redis: unsupported command " + name);
  }
}

async function handle(url, opts = {}) {
  const args = JSON.parse(opts.body);
  calls.push(args);
  try {
    return { ok: true, status: 200, json: async () => ({ result: run(args) }) };
  } catch (e) {
    return { ok: false, status: 400, json: async () => ({ error: e.message }) };
  }
}

function install() {
  process.env.UPSTASH_REDIS_REST_URL = URL_;
  process.env.UPSTASH_REDIS_REST_TOKEN = "fake-redis-token";
}
function uninstall() {
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
}

module.exports = { URL: URL_, store, calls, handle, run, install, uninstall, reset: () => (store.clear(), (calls.length = 0)) };
