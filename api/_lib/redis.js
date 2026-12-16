// A tiny Upstash Redis client over its REST API (plain fetch, no packages), plus a short lock.
// Used for the claim lock in gifts.js and by the WhatsApp bot (dedupe, who claimed what).
// Env: UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_URL + KV_REST_API_TOKEN, the
// names Vercel's Upstash integration sets). Without them configured() is false and nothing here is called.
"use strict";
const crypto = require("node:crypto");

const url = () => String(process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "").replace(/\/+$/, "");
const token = () => String(process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "");

function configured() {
  return !!url() && !!token();
}

/** Run one Redis command, e.g. cmd("SET", "k", "v", "NX", "PX", 10000). Returns the reply; throws on any failure. */
async function cmd(...args) {
  if (!configured()) throw new Error("Redis isn't set up: UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are missing.");
  const r = await fetch(url(), {
    method: "POST",
    headers: { Authorization: "Bearer " + token(), "Content-Type": "application/json" },
    body: JSON.stringify(args.map((a) => (typeof a === "number" ? String(a) : a))),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error("Redis error: " + (j.error || r.status));
  return j.result;
}

// delete the lock only if it's still ours (it may have expired and been taken by someone else)
const UNLOCK = 'if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("DEL", KEYS[1]) else return 0 end';

/**
 * Run fn while holding a lock on `key`. Returns { locked: true, value } when fn ran, or { locked: false }
 * when someone else holds the lock (fn is not run). The lock expires by itself after ttlMs, so a crashed
 * function can't hold it forever; keep ttlMs comfortably longer than fn takes.
 */
async function withLock(key, ttlMs, fn) {
  const mine = crypto.randomBytes(16).toString("hex");
  const got = await cmd("SET", key, mine, "NX", "PX", ttlMs);
  if (got !== "OK") return { locked: false };
  try {
    return { locked: true, value: await fn() };
  } finally {
    try {
      await cmd("EVAL", UNLOCK, 1, key, mine);
    } catch {
      /* it expires by itself */
    }
  }
}

module.exports = { configured, cmd, withLock };
