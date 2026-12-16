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
// Errors are always { error: "message for people", code: "stable_code" }.
"use strict";

const lib = require("./_lib/gifts");

function route(req) {
  const q = req.query || {};
  const path = String(req.url || "").split("?")[0];
  const m = /^\/api\/gifts\/([0-9a-f-]{32,36})(?:\/(claim|unclaim))?\/?$/i.exec(path);
  return { id: q.id || (m && m[1]) || "", action: q.action || (m && m[2]) || "", q };
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (!lib.configured()) throw new lib.GiftError("not_configured", "The server isn't set up yet: NOTION_TOKEN is missing.");
    let body = req.body;
    if (typeof body === "string") {
      try {
        body = JSON.parse(body || "{}");
      } catch {
        throw new lib.GiftError("bad_input", "The request body isn't valid JSON.");
      }
    }
    body = body && typeof body === "object" ? body : {};
    const { id, action, q } = route(req);

    if (req.method === "GET") {
      if (id) return res.status(200).json({ gift: await lib.getGift(id) });
      return res.status(200).json({ gifts: await lib.listGifts({ status: q.status, category: q.category, maxPrice: q.max_price, minPrice: q.min_price, q: q.q }) });
    }

    if (req.method === "POST") {
      if (action === "claim") return res.status(200).json({ gift: await lib.claimGift(id, { boughtBy: body.boughtBy }) });
      if (action === "unclaim") return res.status(200).json({ gift: await lib.unclaimGift(id) });
      if (action) throw new lib.GiftError("bad_input", "Unknown action.");
      const r = await lib.addGift(body);
      return res.status(r.created ? 201 : 200).json(r);
    }

    if (req.method === "PATCH") return res.status(200).json({ gift: await lib.updateGift(id, body) });

    if (req.method === "DELETE") return res.status(200).json(await lib.removeGift(id));

    res.setHeader("Allow", "GET, POST, PATCH, DELETE");
    return res.status(405).json({ error: "Method not allowed", code: "bad_input" });
  } catch (e) {
    const known = e instanceof lib.GiftError;
    const status = known ? e.status : 502;
    return res.status(status).json({ error: known ? e.message : e.message || "Something went wrong", code: known ? e.code : "notion_error" });
  }
};
