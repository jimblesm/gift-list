// Vercel serverless function: the HTTP API for the wish list page (and for agents; see openapi.json).
// All the real work is in api/_lib/gifts.js; this file only maps HTTP to those functions.
// Env vars: NOTION_TOKEN (internal integration secret), NOTION_DATA_SOURCE_ID (optional).
//
//   GET    /api/gifts                        list (filters: status=available|taken|all, category, max_price, q)
//   GET    /api/gifts/{id}                   one gift            (also /api/gifts?id={id})
//   POST   /api/gifts/{id}/claim             mark it taken       body { boughtBy }   409 already_taken
//   POST   /api/gifts/{id}/unclaim           put it back on the list
//   POST   /api/gifts                        add a gift; status "purchased" claims a new idea -> { gift, created }
//   PATCH  /api/gifts?id={id}                edit (edit mode)    status "purchased" on a taken gift -> 409
//   DELETE /api/gifts?id={id}                move to Notion trash (edit mode)
// The list also returns hiddenExtras: keys of snow globe ideas, stocking stuffers and add-ons to leave out,
// and hits, the visitor count. GET /api/gifts?hit=1 (the page's first load) adds one visitor first.
//
// Claims return { claimToken }. Undoing a claim (unclaim, PATCH status "idea", DELETE of a row the claim created)
// needs it back as the X-Claim-Token header. Everything else that changes the list needs Jimmy's key.
//
// Jimmy's workshop page (not linked anywhere) sends his key as the X-Admin-Key header. With it:
//   GET    /api/gifts?all=1                  hidden gifts too, each with hidden: true/false
//   PATCH  /api/gifts?id={id}                body { hidden: true|false } hides or shows a gift
//   POST   /api/gifts?action=hide_extra      body { key: "idea:10", hidden: true|false }
// A wrong key is 403 forbidden. Without a key, hidden gifts don't exist (404) and hiding is 403.
// Every write (POST, PATCH, DELETE) first passes _lib/guard.js: JSON from this site's own pages only, from
// Washington state only (Jimmy's key skips that), small bodies, and a per-IP rate limit. The list says
// canChange: false when this visitor's writes would be refused, so the page can say so up front.
// Errors are always { error: "message for people", code: "stable_code" }.
"use strict";

const lib = require("./_lib/gifts");
const guard = require("./_lib/guard");

function route(req) {
  const q = req.query || {};
  const path = String(req.url || "").split("?")[0];
  const m = /^\/api\/gifts\/([0-9a-f-]{32,36})(?:\/(claim|unclaim))?\/?$/i.exec(path);
  return { id: q.id || (m && m[1]) || "", action: q.action || (m && m[2]) || "", q };
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method === "OPTIONS") {
      // no CORS headers on purpose: other websites' pages can't send changes here
      res.setHeader("Allow", "GET, POST, PATCH, DELETE");
      return res.status(204).end();
    }
    if (!lib.configured()) throw new lib.GiftError("not_configured", "The server isn't set up yet: NOTION_TOKEN is missing.");
    let body;
    try {
      body = req.body;
    } catch {
      throw new lib.GiftError("bad_input", "The request body isn't valid JSON.");
    }
    const rawSize = Math.max(
      Number((req.headers && req.headers["content-length"]) || 0) || 0,
      typeof body === "string" ? Buffer.byteLength(body) : body ? Buffer.byteLength(JSON.stringify(body)) : 0
    );
    if (typeof body === "string") {
      try {
        body = JSON.parse(body || "{}");
      } catch {
        throw new lib.GiftError("bad_input", "The request body isn't valid JSON.");
      }
    }
    body = body && typeof body === "object" ? body : {};
    const { id, action, q } = route(req);
    const key = String((req.headers && req.headers["x-admin-key"]) || "");
    const admin = !!key && lib.isAdmin(key);
    if (key && !admin) throw new lib.GiftError("forbidden", "That secret link isn't right.");
    if (req.method !== "GET") guard.checkWrite(req, { admin, rawSize });
    const token = String((req.headers && req.headers["x-claim-token"]) || "");
    const receipt = (g, kind) => (g && g.status === "purchased" ? { claimToken: lib.claimToken(g.id, kind) } : {});
    // the family never sees the hidden flag (everything they get is visible anyway)
    const out = (g) => {
      if (!g) return g;
      const { hidden, hits, ...rest } = g;
      return admin ? { ...rest, hidden } : rest;
    };

    if (req.method === "GET") {
      if (id) return res.status(200).json({ gift: out(await lib.getGift(id, { admin })) });
      const filters = { status: q.status, category: q.category, maxPrice: q.max_price, minPrice: q.min_price, q: q.q };
      const countVisit = q.hit === "1" && guard.visitOk(req);
      const r = await lib.pageData(filters, { includeHidden: admin && (q.all === "1" || q.all === "true"), countVisit });
      return res.status(200).json({ gifts: r.gifts.map(out), hiddenExtras: r.hiddenExtras, canChange: admin || guard.placeAllowed(req), hits: r.hits });
    }

    if (req.method === "POST") {
      if (action === "claim") {
        const g = await lib.claimGift(id, { boughtBy: body.boughtBy });
        return res.status(200).json({ gift: out(g), ...receipt(g, "claim") });
      }
      if (action === "unclaim") return res.status(200).json({ gift: out(await lib.unclaimGift(id, { admin, token })) });
      if (action === "hide_extra") {
        if (!admin) throw new lib.GiftError("forbidden", "Only Jimmy can hide things.");
        return res.status(200).json(await lib.setExtraHidden(body.key, body.hidden));
      }
      if (action) throw new lib.GiftError("bad_input", "Unknown action.");
      const r = await lib.addGift(body, { admin });
      return res.status(r.created ? 201 : 200).json({ ...r, gift: out(r.gift), ...receipt(r.gift, r.created ? "made" : "claim") });
    }

    if (req.method === "PATCH") {
      const g = await lib.updateGift(id, body, { admin, token });
      return res.status(200).json({ gift: out(g), ...(body.status === "purchased" ? receipt(g, "claim") : {}) });
    }

    if (req.method === "DELETE") return res.status(200).json(await lib.removeGift(id, { admin, token }));

    res.setHeader("Allow", "GET, POST, PATCH, DELETE");
    return res.status(405).json({ error: "Method not allowed", code: "bad_input" });
  } catch (e) {
    const known = e instanceof lib.GiftError;
    const status = known ? e.status : 502;
    return res.status(status).json({ error: known ? e.message : e.message || "Something went wrong", code: known ? e.code : "notion_error" });
  }
};
