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
- Your add / edit / delete tools only open from your workshop page: tap **✏️ Edit the list** there.
  That tab gets edit mode (and a "Jimmy's edit mode" switch at the bottom); it's gone when the tab closes.
  Nobody else sees the switch, and the server refuses edits, deletes and new gifts without your code.
  Deleted gifts go to Notion's trash.
- Hiding: your workshop page has a **Hide** button for every gift, snow globe idea, stocking stuffer
  and add-on. Hidden things vanish for everyone within about 15 seconds; nothing is deleted. Nothing on
  the main page links to it. The link (with its secret code) is in `_secret-link.txt`, which is never
  deployed. Hidden gifts are ticked in Notion's **Hidden** column; hidden extras are listed in one
  "⚙️ Site settings" row in the same database (leave that row alone). The code is the `ADMIN_KEY`
  env var in Vercel (`vercel env add ADMIN_KEY`), which must be set or the workshop won't open. To change
  it, set a new value and redeploy; the link becomes `/workshop#<new code>`.
- On claimed gifts the giver's name is hidden until someone taps **Show name**.
- Who can change what (enforced on the server, `api/_lib/guard.js` and `api/_lib/gifts.js`):
  - Claiming and unclaiming only work from **Washington state** (Vercel's IP location). Everyone else can
    browse and use the Buy links; the page tells them why the buttons don't work. Your code skips this.
    `ALLOWED_REGIONS` (e.g. `US-WA,US-OR`) widens it; `GEO_LOCK=0` turns it off.
  - A claim hands that device a token; only it (or you) can undo the claim. Claims made before this
    update have no token, so only you can undo those (edit mode, "mark not taken").
  - The family can only add the site's own ideas (globe, stocking, add-ons); the server fills in the
    name, price, link, note and picture itself. The only thing they type is their name, and it has to
    look like a name (no links, code or "ignore your instructions" text).
  - Changes must come from this site's own pages as JSON (other websites can't post here), bodies are
    small, and one place can make at most 30 changes per 10 minutes.
  - The pages send a Content-Security-Policy and other security headers (`vercel.json`).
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
- The visitor counter is real: each browser's first visit in a tab adds one (at most once per half hour per
  browser, so reloads don't pump it up), stored in the **Hits** column of the "⚙️ Site settings" row in Notion.
  It was seeded with 1,100, the page loads Vercel recorded before it existed. Edit Hits in Notion to change it.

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

## WhatsApp bot

Family can also use the list from WhatsApp: browse, claim, unclaim their own claim and get the buy link, all by
tapping buttons. It only ever answers messages (it never messages anyone first) and has no AI in it.

- `api/whatsapp.js`: the webhook Meta calls. `api/_lib/bot.js`: the conversation. `api/_lib/whatsapp.js`:
  Meta's signature check and the message builders.
- Who's who: the sender's WhatsApp number. Only numbers in `GIVERS` get the bot. Anyone else gets one
  "This is a private family gift list." reply, ever. Jimmy is simply not in `GIVERS`.
- Nobody is told who claimed what. You see your own claims; gifts other people took just aren't offered.
- Claims made in WhatsApp show on the page like any other (the giver's name from `GIVERS` is the buyer name).
  Only the number that claimed a gift in WhatsApp can unclaim it there.
- It needs Redis (Upstash): it remembers who claimed what, and skips messages Meta sends twice.

### Setup

1. **Redis.** In Vercel, add the Upstash Redis integration (Storage > Upstash), or set `UPSTASH_REDIS_REST_URL`
   and `UPSTASH_REDIS_REST_TOKEN` yourself.
2. **Meta app.** At https://developers.facebook.com/apps make a Business app and add the WhatsApp product.
   Under WhatsApp > API Setup note the **Phone number ID** (not the phone number) and make an access token.
   The temporary token lasts 24 hours; for real use make a System User token in Business Settings with
   `whatsapp_business_messaging`. App Settings > Basic has the **App Secret**.
3. **Env vars in Vercel** (Production), then `vercel --prod`:
   ```
   vercel env add WA_TOKEN            (the access token)
   vercel env add WA_PHONE_NUMBER_ID  (the Phone number ID)
   vercel env add WA_APP_SECRET       (the App Secret)
   vercel env add WA_VERIFY_TOKEN     (any long random text you make up)
   vercel env add GIVERS              {"15555550100":"Mom","15555550101":"Dad"}
   ```
   `GIVERS` is JSON: full number with country code (digits; spaces, + and dashes are ignored) to first name.
   Names follow the page's name rules. `.env.example` lists every variable.
4. **Webhook.** In the Meta app, WhatsApp > Configuration > Webhook: callback URL
   `https://<your site>/api/whatsapp`, verify token = your `WA_VERIFY_TOKEN`. Verify and save, then subscribe
   to the **messages** field.
5. **Test numbers.** While the Meta account is unverified, it can only message numbers added under
   API Setup > "To" (up to 5). Add each family member's number there.
6. Message the bot's number "hi" from a number in `GIVERS`.

### How it works

- Any text gets the menu: **Browse gifts** · **My claims**.
- Browse is a list of available gifts, best first, 9 at a time with **More gifts** at the bottom.
- A gift shows its name, price and notes (with its photo when WhatsApp can fetch it, otherwise without),
  and **Claim** · **Buy link** · **Back**.
- Claim: "It's yours!" with **Buy link** · **Unclaim** · **Menu**. If someone beat you: "Someone just took this one."
- Unclaim asks first ("Put … back on the list?").
- Buy link sends a button that opens the store page.

### Limits

- WhatsApp lets a business reply freely only within 24 hours of the person's last message. The bot only replies,
  so that's fine; it never sends reminders.
- Button labels are cut to 20 letters, list titles to 24 and list descriptions to 72 (Meta's limits).
- Notion photo links expire after about an hour. If WhatsApp can't fetch a photo, the bot sends the same card
  without it.
- Someone who has turned on a WhatsApp username may reach the bot without their phone number (Meta hides it unless
  the two have chatted in the last 30 days). The bot can't tell who they are then and stays quiet.
- Tests: `node --test test/whatsapp.test.js` (fake Notion, fake Redis, fake WhatsApp; no network).
