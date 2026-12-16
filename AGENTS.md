# AGENTS.md

Notes for AI agents and anyone adding an MCP server, a Muse connector or another integration.

## What this is

Jimmy's Christmas wish list. Family open one page, see gifts, and claim one so nobody buys the same thing twice.
A static page on Vercel plus one serverless function; the data lives in a Notion database.

## Layout

| Path | What it is |
|---|---|
| `index.html`, `globe.js`, `stocking.js` | The page (no build step). |
| `api/_lib/gifts.js` | **All gift logic.** Plain async functions in, plain objects out, errors as `GiftError` with a stable `code`. Talks to Notion. |
| `api/_lib/tools.js` | The family-facing actions as **MCP-style tool definitions** (name, title, description, JSON Schema `inputSchema`, `annotations`) plus `run(args)`. Not a server. |
| `api/gifts.js` | Thin HTTP adapter over `api/_lib/gifts.js`. The only deployed function. |
| `openapi.json` | OpenAPI 3.1 for the public REST surface, served at `/openapi.json`. `operationId`s match the tool names. |
| `ideas.json`, `bundles.json`, `stuffers.json` | Static data for the snow globe, the add-on pop-up and the stocking stuffers. |
| `test/gifts.test.js` | `npm test`. Node's built-in runner with a fake Notion; no network, no packages. |
| `_build/` | Scripts that made the data, photos and music. Not deployed. |

Underscore folders under `api/` are not turned into functions by Vercel, so `api/_lib` is safe for shared code.

## Rules

- Put behavior in `api/_lib/gifts.js`. HTTP, MCP and any other adapter stay thin and call it.
- Errors: throw `new GiftError(code, message)`. Codes: `bad_input` 400, `not_found` 404, `already_taken` 409,
  `not_configured` 500, `notion_unreachable` 502, `notion_error` 502, `busy` 503. The message is written for people.
- Claims are safe against races: claiming a taken gift fails with `already_taken`, and claiming a new idea that is
  already on the list claims that entry instead of making a copy (`created: false`).
- There is no sign-in. It's a family list, and the page's "only you can unclaim it" is enforced in the browser
  (IndexedDB), not on the server. So `tools.js` only has family actions; don't add edit or delete tools without auth.
- Never return or log `NOTION_TOKEN`. Notion photo URLs expire after about an hour; tools leave them out.
- Keep `openapi.json`, `tools.js` and the tests in step when the API changes, then run `npm test`.

## Tools (api/_lib/tools.js)

| Tool | Does | Annotations |
|---|---|---|
| `list_gifts` | Gifts, most wanted first; filters: status (default available), category, max_price, search | read-only |
| `get_gift` | One gift by id | read-only |
| `claim_gift` | Mark taken; `already_taken` if someone beat them to it | write |
| `unclaim_gift` | Put back on the list; safe to repeat | write, idempotent |
| `list_stocking_stuffers` | Ideas under $15 with an `available` flag | read-only |
| `claim_stocking_stuffer` | Claim one by `stuffer_id` | write |

`definitions()` returns them without `run` (an MCP `tools/list` body). `callTool(name, args)` validates the
arguments and returns the result, or `{ error: { code, message } }` instead of throwing.

## Adding an MCP server later

Nothing in `api/_lib` needs to change. A new function such as `api/mcp.js` would:

1. Use the MCP SDK's low-level server (the tool schemas are plain JSON Schema, not zod) over the streamable HTTP
   transport, since Vercel functions are stateless.
2. Answer `tools/list` with `definitions()`.
3. Answer `tools/call` with `callTool(name, args)`, returned as
   `{ content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result, isError: !!result.error }`.

Meta Muse doesn't need a server at all: a user can ask Muse to build a custom connector from `openapi.json`
(or from the MCP server URL once one exists). It has to be a public HTTPS address; a home PC won't work.

## REST surface

See `openapi.json`. Path routes come from rewrites in `vercel.json`; the page itself uses the query forms.

```
GET    /api/gifts?status=available&category=...&max_price=50&q=...
GET    /api/gifts/{id}
POST   /api/gifts/{id}/claim      { "boughtBy": "Grandma" }
POST   /api/gifts/{id}/unclaim
POST   /api/gifts                 { "name": "...", "status": "purchased", "boughtBy": "..." }  -> { gift, created }
PATCH  /api/gifts?id={id}         edit mode only
DELETE /api/gifts?id={id}         edit mode only
```

## Deploy and test

`npm test`, then `vercel --prod` from this folder (Jimmy's PC, birdperson). Env: `NOTION_TOKEN`, optional
`NOTION_DATA_SOURCE_ID`.
