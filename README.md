# Family Christmas gift list

The 90s-style gift page, hosted on Vercel, saving to your Notion database
"🎄 Christmas Gift Ideas". Family members open the link and edit with no account.

- `index.html`: the page
- `api/gifts.js`: the backend that reads and writes Notion (list, add, edit, mark purchased, delete)

## Setup (about 10 minutes)

1. **Create a Notion integration.** Go to https://www.notion.so/profile/integrations,
   choose New integration, pick your workspace, type Internal. Copy the
   Internal Integration Secret.
2. **Share the database with it.** Open "🎄 Christmas Gift Ideas" in Notion,
   select ••• > Connections > add your integration.
3. **Deploy to Vercel.** In this folder run:
   ```
   npm i -g vercel
   vercel
   vercel env add NOTION_TOKEN        (paste the secret, pick Production, Preview and Development)
   vercel --prod
   ```
   Or push the folder to GitHub and import it at https://vercel.com/new, then add
   `NOTION_TOKEN` under Settings > Environment Variables and redeploy.
4. Open the URL Vercel gives you and share it with family.

Optional: `NOTION_DATA_SOURCE_ID` overrides the database (defaults to the gift list's).

## Notes

- Family see a simple view: **Buy it here** and **I'll get this** on every gift. Claimed gifts
  move into "Already taken".
- Each phone or computer remembers what it claimed in the browser's own database (IndexedDB,
  database `jimmys-wish-list`, store `claims`, with a copy in localStorage). Those gifts show under
  "You're getting" at the top of the list with **↩ Unclaim**, which puts a gift back on the list.
  Only the device that claimed a gift can unclaim it; your edit mode can clear any claim.
- If someone taps **Buy it here** and comes back without claiming, the page asks if they bought it.
- Your add / edit / delete tools are hidden. Open "Jimmy's edit mode" at the bottom of the page
  (or add `#edit` to the address) to show them. Deleted gifts go to Notion's trash.
- The page refreshes every 15 seconds, so other people's changes show up within that.
- Photos are uploaded into the Notion Photo column. Notion's free plan caps uploads at 5 MB;
  the page shrinks photos well under that.

## Extras

- Music: `carol_of_the_bells.mid` is a General MIDI arrangement of "Shchedryk" (Leontovych, 1916,
  public domain). `carol.mp3` is that MIDI played through the GeneralUser GS sound bank and cut as a
  seamless 30-second loop (the page loops 1.0 s to 31.0 s of the file). The page waits 5 seconds, then plays
  it at full volume. Browsers block sound until a visitor taps the page, so on a first visit it usually
  starts on their first tap. "Stop the music" is remembered on that device.
- To change the music, edit `_build/music/compose.py`, then run `compose.py` and `render.py`
  (needs `pip install mido tinysoundfont` and the GeneralUser GS .sf2), and encode with
  `ffmpeg -i carol_loop.wav -b:a 128k carol.mp3`.
- The visitor counter counts visits per device on top of a made-up starting number. It's decoration.

## Agents and MCP

The repo is ready for an MCP server or an AI agent connector without one being built yet:

- `api/_lib/gifts.js` holds all the logic; `api/gifts.js` is a thin HTTP layer over it.
- `api/_lib/tools.js` describes the family actions (list, claim, unclaim, stocking stuffers) as MCP-style tools.
- `openapi.json` (live at `/openapi.json`) describes the public API, so Meta Muse or an OpenAPI-to-MCP tool can use it.
- Claiming is safe for agents: a gift that's already taken comes back as `409 already_taken`, and errors are
  always `{ "error": "...", "code": "..." }`.
- `AGENTS.md` explains the layout and how to add a server; `npm test` runs the API tests with a fake Notion.

## Snow globe and bundles

- `globe.js` + `ideas.json` + `ideas/`: the "Shake for gift ideas!" snow globe. It preloads every
  idea photo and shows one on the gift tag inside the globe. "+ Add to wish list" saves it to Notion.
- `bundles.json` + `bundles/`: when someone marks a gift purchased, a pop-up offers 3 add-ons that go
  with it. Bundle items stay hidden (not in the globe or the list) until someone picks one.
- To change ideas or bundles, edit `_build/data.py` and run `python3 _build/data.py`, which rewrites
  `ideas.json` and `bundles.json`. Photos are 360x360 JPEGs named by id.
- `.vercelignore` keeps `_build/` and `_fetch/` off the live site.

To ship changes: run `vercel --prod` in this folder.

## Sorting, filters and "what's hot"

- `Category` (Notion select: Cars & F1, Watches & Style, Tech & Tools, Food & Drink, Fitness & Outdoors)
  drives the category filter. Anything with "gift card" in its name also shows under Gift cards
  and counts as "any amount" for the price filter.
- `Hot` (Notion number, 0 to 100) drives the "What's hot" sort; 80+ gets a "Hot right now" badge.
  Change the numbers in Notion any time.

## Stocking stuffers

- `stocking.js` + `stuffers.json` + `stuffers/`: the skyscraper ad of items under $15. Photos are
  cut out (transparent WebP, with PNG fallbacks) so they sit inside the rendered stocking.
- Every 4 seconds the item plops down out of sight into the stocking and the next one pops out.
  It pauses while someone hovers, taps, or uses the arrows, and stays still for reduced-motion users.
- To change the lineup, edit `stuffers.json` (name, price, link, category, note, image size).
