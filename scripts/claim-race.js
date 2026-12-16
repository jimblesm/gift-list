#!/usr/bin/env node
// Checks the claim lock against a real deployment: fires n simultaneous claims at one gift.
// Usage: node scripts/claim-race.js <site-url> <gift-id> [n=8]
//
// WARNING: this really claims a gift on the live list (as "Race Test"). Use a throwaway gift, and undo it
// afterwards from the workshop page. Set ADMIN_KEY in the environment to skip the Washington-only write lock.
// PASS = exactly one 200 and the rest 409. Exit code 1 on FAIL.
"use strict";

const [site, id, count] = process.argv.slice(2);
const n = Math.max(2, parseInt(count, 10) || 8);
if (!site || !id) {
  console.error("Usage: node scripts/claim-race.js <site-url> <gift-id> [n=8]");
  process.exit(2);
}

async function claim(i) {
  const headers = { "Content-Type": "application/json" };
  if (process.env.ADMIN_KEY) headers["X-Admin-Key"] = process.env.ADMIN_KEY;
  try {
    const r = await fetch(site.replace(/\/+$/, "") + "/api/gifts/" + encodeURIComponent(id) + "/claim", { method: "POST", headers, body: JSON.stringify({ boughtBy: "Race Test" }) });
    const j = await r.json().catch(() => ({}));
    return { i, status: r.status, code: j.code || "" };
  } catch (e) {
    return { i, status: 0, code: "network: " + e.message };
  }
}

(async () => {
  const results = await Promise.all(Array.from({ length: n }, (_, i) => claim(i + 1)));
  for (const r of results) console.log("#" + r.i, r.status, r.code);
  const wins = results.filter((r) => r.status === 200).length;
  const taken = results.filter((r) => r.status === 409).length;
  const ok = wins === 1 && taken === n - 1;
  console.log((ok ? "PASS" : "FAIL") + ": " + wins + " won, " + taken + " already taken, " + (n - wins - taken) + " other");
  if (!ok) process.exit(1);
})();
