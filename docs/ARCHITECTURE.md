# Architecture

Status: **proposed**, waiting for approval. Nothing here is built yet. Provider limits and prices were read from the providers' own pages on 2026-12-24 and are linked at the end; check them again before launch.

Related: [CONTRACTS.md](CONTRACTS.md) has the exact types, routes and tables. [MIGRATION.md](MIGRATION.md) has the cutover and rollback steps. [SWARM_LOG.md](SWARM_LOG.md) tracks progress and open decisions.

## 1. The plan in short

- Move from Databricks Apps to **Cloudflare Workers** on the paid plan (US$5 a month). Databricks keeps running, pinned to today's code, until the cutover is approved.
- Keep the React app and its look. The changes are behind it: a database, a daily job, permanent AI cards and data sources whose terms allow a public app.
- Replace both geocoders with an offline gazetteer we host ourselves (GeoNames), so naming a place costs nothing and never hits someone else's rate limit.
- Write each AI card once, from sources our server fetched, then serve that same card to everyone.
- Keep the daily sticker's location on the server only. No response, log, file name or script carries it.
- Cap AI spending in our own database and again at the provider.

## 2. What exists today

```mermaid
flowchart LR
  subgraph Browser
    UI["React app and globe"]
    LS[("localStorage: passport, cards")]
    GEO["Bundled coastline and sea polygons"]
  end
  subgraph Databricks["Databricks Apps: server.js"]
    CARD["/api/card"]
    GC["/api/geocode"]
    H["/api/health"]
    MEM[("Memory caches")]
  end
  UI --- LS
  UI --- GEO
  UI --> CARD --> LLM["Llama 4 Maverick"]
  UI --> GC --> NOM["Nominatim"]
  CARD --- MEM
  GC --- MEM
  UI --> WIKI["Wikipedia, Wikivoyage, Wikidata, Commons"]
  UI -. "fallback" .-> BDC["BigDataCloud"]
```

**One dig, step by step.** A click on the globe calls `lookupPlace`. That names the spot (`/api/geocode`, or the bundled sea polygons for water), then reads Wikipedia, Wikivoyage and Commons straight from the browser for the summary, facts and photo. Starting the dig does the same for the antipode while the animation plays. The surface view then gathers reference text for each topic and asks `/api/card` to write its opening card. By reading the code, one dig makes roughly 25 to 40 requests to Wikimedia.

**External services today**

| Service | Used for | Called from |
|---|---|---|
| Databricks Foundation Model API, or Anthropic | Topic cards | Server |
| Nominatim (OpenStreetMap) | Place names | Server, 1 request a second |
| BigDataCloud client endpoint | Place names when Nominatim fails | Browser |
| Wikipedia, Wikivoyage, Wikidata | Summary, facts, grounding text | Browser |
| Wikimedia Commons | Photos and credits | Browser |

**Where state lives today**

| State | Where | Survives |
|---|---|---|
| Passport stickers and their positions | `localStorage`, `idig:passport:v1` | Until the browser clears it; one device only |
| AI cards | `localStorage`, `idig:card:v2:*` | Same |
| AI cards (up to 1,000), geocodes (up to 2,000) | Server memory | Until a restart, which Free Edition forces every 24 hours |
| Places, article text, requests in flight | Browser memory | One visit |
| Today's Dig | Source code, one place, picked by the player's local date | n/a |

There is no database, account, cookie, test suite or CI. A baseline check passed: the type check is clean, and the client build is 2,321 KB of JavaScript in one main file (662 KB compressed).

**What stops this from going worldwide**

1. Databricks Apps can't be made public, and Free Edition is limited to non-commercial use, has no uptime guarantee and stops apps after 24 hours [1][2].
2. Two of the data sources don't permit this use at scale (section 5).
3. The server writes cards from text the browser sends it. That is fine for a card held in memory for a day. It is not fine for one stored for good and shown to everyone.
4. Different players can get different cards for the same place, and a passport lasts only as long as one browser's storage.

## 3. Target

```mermaid
flowchart TB
  P["Player's browser: React app"]

  subgraph CF["Cloudflare"]
    ASSETS["Static assets, content-hashed, free to serve"]
    W["Worker: /api routes"]
    CRON["Scheduled jobs, UTC"]
    GOV["Governor: Durable Object that paces Wikimedia calls"]
    CONTENT[("D1 content: gazetteer, places, sources, cards, AI spend")]
    GAME[("D1 game: players, digs, stamps, stickers, daily")]
    R2[("R2: sticker art, photos of daily places")]
  end

  AI["AI provider through ai/provider.ts"]
  WM["Wikipedia, Wikivoyage, Commons"]

  P --> ASSETS
  P --> W
  W --> CONTENT
  W --> GAME
  W --> R2
  W --> GOV --> WM
  W --> AI
  CRON --> CONTENT
  CRON --> GAME
  CRON --> AI
  P -. "photos, and text if our server is over budget" .-> WM
```

| Part | Job | Why this and not something else |
|---|---|---|
| Worker | Every `/api` route | The handlers already take a `Request` and return a `Response`, so they port with small changes |
| Static assets | The app, textures, objects | Requests for static files are free and unlimited [3] |
| D1 `content` | Things about the world | Can be rebuilt from public sources. A bad import can't touch players |
| D1 `game` | Things about players | Small and precious. Restorable to any minute in the last 30 days [4] |
| R2 | Sticker SVGs, photo copies for daily places | No charge for data leaving it [5] |
| Governor | One queue for all Wikimedia calls | The limit is per client, so every location has to share one counter |
| Scheduled jobs | Pick the sticker, clean up old digs, refresh candidates | Cloudflare's schedules run on UTC [6], which is what the brief asks for |

No KV cache at launch. D1 reads are close to free at our size, and Cloudflare's own cache covers the busy routes.

### Looking up a place

1. `GET /api/place?lat&lon` checks the sea polygons, then finds the best named place near the point in the gazetteer. It weighs distance against population, so a click near Madrid says Madrid and not a suburb.
2. If nothing is near (deserts, ice), it uses the country and region polygons: "Northern Territory, Australia".
3. The place's summary, sources and photo come from the `places` table. The first visit fetches them through the Governor and stores them.
4. If Wikimedia is slow, or our own hourly allowance is spent, the reply is marked `thin`. The browser then loads the summary and photo itself, exactly as it does today. Text fetched that way is shown but never stored.

I tested step 1 on a full GeoNames extract: 5.0 million populated places in a 340 MB SQLite file. All ten test cities and towns resolved correctly. Four empty regions (Australian outback, Sahara, Greenland, Siberia) returned nothing, which is why step 2 exists.

### Writing a card

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Worker
  participant D as D1 content
  participant M as AI model
  B->>W: POST /api/card (placeId, topicPath)
  W->>D: Stored card for this place, path, language?
  alt Already written
    D-->>B: The same card everyone gets
  else First visitor
    W->>D: Is this path offered by the stored parent card?
    W->>D: Take the lease, reserve budget
    W->>M: Write, using only the stored source text
    W->>M: Check each claim against the sources
    alt Every claim is supported
      W->>D: Store card and sources
      D-->>B: New card
    else Rejected, over budget or failed
      W-->>B: Encyclopedia text with its source
    end
  end
```

- The browser sends only a place ID and a topic path. The server gathers the source text.
- A sub-topic can be opened only if the stored parent card offers it. That keeps the number of cards finite.
- Opening cards are still written ahead of the click, as now, while the day's AI spending is under half its cap. Past that, only a click writes a new card.

### The daily sticker

```mermaid
sequenceDiagram
  participant C as Schedule
  participant W as Worker
  participant G as D1 game
  participant B as Browser
  C->>W: 12:00 UTC the day before
  W->>G: Pick from candidates, write hints, draw the art
  Note over W,G: Status "ready". An admin can preview or skip it.
  Note over G: 00:00 UTC, the day changes and the sticker is live
  B->>W: POST /api/digs (origin)
  W->>G: Store the start time and the antipode
  B->>W: POST /api/digs/:id/surface
  W->>G: Distance from the antipode to the sticker
  alt Inside the radius
    W-->>B: Found, with the sticker
    B->>W: POST /api/daily/claim
  else Outside
    W-->>B: "You surfaced 3,400 km away", warmer or colder
  end
```

The pick is made 12 hours early so that a failed model call, a slow source or a bad pick never leaves the world without a sticker at midnight. "Live" is decided by comparing dates on each request, not by a job firing on time. A seven-day reserve of ready picks covers a longer outage.

The original MadHacks sticker stays where it is, on Madison's bedrock card, and can be collected on any day.

## 4. Platform comparison

Planning assumptions, not measurements: each daily player makes 4 digs, 40 API requests and 50 database row writes a day, at 5 ms of CPU per request. Vercel also counts static files, taken as 8 requests per player per day.

**Hosting and database, US$ a month, before AI**

| Daily players | API requests a month | Cloudflare | Vercel + Supabase |
|---|---|---|---|
| 1,000 | 1.2 million | **$5** | about $65 |
| 10,000 | 12 million | **about $6** | about $145 to $150 |
| 100,000 | 120 million | **about $160** | about $555 |

At 100,000 players, Cloudflare's $160 is $5 for the plan, $33 for requests, $11 for CPU, $100 for database writes and about $10 for storage and photos. The Vercel figure is $20 for one seat, $300 for its flat-rate CDN tier, about $109 for functions, and about $125 for Supabase with a Large database.

| | Cloudflare | Vercel + Supabase | Stay on Databricks |
|---|---|---|---|
| Public, commercial use | Yes | Needs Vercel Pro; the free plan is personal and non-commercial only [7] | No [1][2] |
| Free plan enough? | No. 10 ms of CPU per request and 100,000 row writes a day are too little for our gazetteer import | No. Supabase also pauses free projects after a week of inactivity [8] | No |
| Scheduled jobs | Built in, UTC, up to 15 minutes of CPU [6] | Both have them; Vercel's free plan runs once a day at most | None suitable |
| Database | SQLite, 10 GB per database [4] | Full Postgres, the stronger database | None on Free Edition for this use |
| Cold starts | Very small | Small to moderate, plus a trip to one database region | Slow after a stop |
| Hard spending stop | A Workers limit that blocks requests [9], plus our own AI cap | Spend caps on both | n/a |
| Lock-in | Moderate. The database is SQLite and the handlers are standard, so what we'd rewrite is the Governor and the bindings | Low for Postgres, moderate for Vercel | High |

**Recommendation: Cloudflare.** It costs less at each size, serves the globe's heavy textures for free and puts the schedule, database and storage in one place. The real trade-off is the database: D1 has a hard 10 GB limit per database and handles one query at a time. We stay well inside both by deleting raw digs after 30 days. If the game outgrows that, players can be split across databases by ID.

### Full monthly estimate

| | 1,000 daily | 10,000 daily | 100,000 daily |
|---|---|---|---|
| Hosting, database, storage | $5 | $6 | $160 |
| AI cards, at the daily cap | up to $30 ($1 a day) | up to $90 ($3 a day) | up to $300 ($10 a day) |
| Daily hints | about $5 | about $5 | about $5 |
| **Total, at most** | **about $40** | **about $101** | **about $465** |

A domain adds roughly $10 to $15 a year (not checked). The AI rows are caps, not forecasts. A card costs an estimated $0.0015 to write and check on Claude Haiku 5.5, so $1 buys about 660 new cards. A stored card costs nothing to serve again, so spending falls as the popular places fill in.

## 5. Data sources and their rules

| Source | Verdict for a public app | What we do |
|---|---|---|
| **Nominatim** | Not suitable. One request a second across *all* our users [10] | Replace with GeoNames, hosted by us |
| **BigDataCloud** client endpoint | Not suitable. It is only for the visitor's own current location, with their permission [11] | Remove |
| **GeoNames** | Allowed with credit (CC BY 4.0) [12] | New source of place names. Credit in the app and README |
| **Natural Earth** | Public domain | Keep for seas and coasts; add country and region outlines |
| **Wikipedia, Wikivoyage, Wikidata** | Allowed within limits: 200 requests a minute per identified client, few at once, obey `Retry-After` [13] | Fetch once per place on our server at 120 a minute or less, store, show the source |
| **Wikimedia Commons** photos | Allowed with author and licence shown. Linking straight to their image servers is permitted but discouraged [14] | Keep the credit on every photo. Copy only the daily places' photos to R2 |
| **Anthropic API** | Allowed. Apps used by minors need extra safeguards, disclosure that AI is used, and COPPA compliance [15] | Label AI cards, filter input to known places and topics, publish a privacy page |
| **Databricks model endpoint** | Free Edition is non-commercial [2] | Legacy app only |

**Limit to know about.** 120 calls a minute fills in roughly 14,000 to 17,000 new places a day. At 100,000 daily players that won't cover every obscure town on the day it is first clicked. Those places show as `thin`, load in the browser as they do today, and are stored later. If that becomes common, the next step is loading Wikipedia summaries in bulk from Wikimedia's published dumps.

## 6. Keeping the sticker secret, and honest limits

What the design guarantees:

- The location exists only in the `game` database. Hints, art and candidate choice are made on the server with a cryptographic random source, never from the date.
- Sticker art has a random 128-bit address, returned only once a player has found it.
- No response, header, timing shortcut, public log or build file marks the daily place as special. The security review tests this specifically.
- Clicking near the sticker does nothing. Only surfacing there counts.

What it can't guarantee:

- **Distances alone can locate it.** In a simulation of 400 hunts per setting, a computer solver using rounded distances found the 250 km circle in a median of 5 digs. Wider bands ("warm", "cold") raised that to 8 but give players much less to enjoy. So missed digs cost points along with hints, and the number of digs that give a distance is limited each day.
- **Anyone can post the answer online, or scout with a second anonymous passport.** Every daily game has this problem. We don't collect the identity data that would prevent it. We make scripted claims harder with rate limits, digs timed by the server and a bot check when a network looks unusual.

## 7. Players, children and privacy

- Play needs no account. The server sets one random, HttpOnly cookie. No name, email, location or advertising ID is collected.
- Public names come from a safe generated list ("Brave Ammonite 412"). There is no free text anywhere, including card reports.
- Raw IP addresses are never stored. Rate limits use a hash whose salt changes daily.
- US children's privacy law (COPPA) allows such an identifier without parental consent only to run the service itself, and requires a notice [16]. An email address for an under-13 generally needs a parent's consent.
- For that reason the recommended way to sync devices is a **passport key**: six random words the player writes down, with no email. The contract keeps a slot for email sign-in behind an age question, if it is preferred.
- Players can export their passport as a file and delete everything at any time.

This is an engineering reading of the rules, not legal advice.

## 8. Cost and abuse controls

| Risk | First control | Second control |
|---|---|---|
| AI spending | Daily cap reserved in the database *before* each call | Monthly limit set in the provider's console |
| Hosting spending | Cloudflare's Workers spending limit, which blocks API calls while static files keep serving [9] | Billing alert at half the limit |
| Free use of our AI | Only known places and paths offered by a stored card are accepted | Per-player and per-network limits on new cards |
| Request floods | Cloudflare rate limiting at the edge | Per-player limits in the database |
| Scripted sticker claims | Digs timed by the server, a daily limit on distance readings, one claim a day | Bot check (Turnstile) when one network creates many passports |

Limits per network must stay generous. A whole classroom often shares one address.

At the cap, the app keeps working: stored cards are served as usual, and new ones show encyclopedia text.

## 9. AI model

**Recommendation: Claude Haiku 5.5 to write and check cards, Claude Sonnet 5.6 for the once-a-day hints.** Both go through the existing `ai/provider.ts`. Haiku is $0.10 per million input tokens and $0.50 per million output; Sonnet is $2 and $10 [17]. If the evaluation set shows Haiku passing unsupported claims, the checker moves up to Sonnet.

The brief asks for a low temperature. Current Claude models reject any custom temperature, so consistency comes from four other things: low effort, a strict JSON schema, source-only prompts and storing each card once. Temperature is still sent to models that accept it, such as Llama.

## 10. Performance

| | Today | Target |
|---|---|---|
| JavaScript before the globe appears | 662 KB compressed, one file | Page shell under 100 KB, globe loaded separately |
| Coastline and sea data sent to the browser | 414 KB compressed | None in normal use; loaded only if our server is unreachable |
| Globe textures | 1.8 MB | WebP or AVIF copies, sharper texture loaded after the first view |
| Topic object pictures | 1.9 MB on a land page, 2.1 MB at sea | Smaller copies at display size, if the team agrees |
| Largest contentful paint, mid-range phone | Not measured | Under 2.5 seconds |

The team rule is to use the supplied PNGs exactly as they are. Smaller copies would be generated at build time and the originals left alone, but that still needs the team's agreement.

## 11. Dependencies to approve

Development only, so none reach the player's browser:

| Package | Why |
|---|---|
| `wrangler`, `@cloudflare/vite-plugin` | Run and deploy the Worker. The plugin supports our Vite 8 |
| `vitest` 4.1, `@cloudflare/vitest-pool-workers` | Tests inside the real Workers runtime. The Cloudflare package doesn't support Vitest 5 yet |
| `@playwright/test` | The end-to-end test of the full loop |

Nothing new is needed in the browser. Translations use a small module of our own, since English is the only language at first.

## 12. Not yet verified

- How Wikimedia counts requests that leave from Cloudflare's shared addresses. Test on staging first; the browser fallback stays until we know.
- The real cost and quality of a card. The figures are estimates until the evaluation set runs.
- The traffic assumptions in section 4. Compare them with real usage after the first week.
- Whether D1 answers a gazetteer lookup as fast as it did on a laptop.
- The origin and licence of several bundled pictures (see the open decisions in [SWARM_LOG.md](SWARM_LOG.md)).

## Sources

Read on 2026-12-24.

1. Databricks Apps permissions: https://docs.databricks.com/aws/en/dev-tools/databricks-apps/permissions
2. Databricks Free Edition limitations: https://docs.databricks.com/aws/en/getting-started/free-edition-limitations
3. Cloudflare Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
4. Cloudflare D1 [pricing](https://developers.cloudflare.com/d1/platform/pricing/), [limits](https://developers.cloudflare.com/d1/platform/limits/) and [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
5. Cloudflare R2 pricing (storage goes from $0.015 to $0.0185 per GB-month for new subscriptions from 2027-01-01): https://developers.cloudflare.com/r2/pricing/
6. Cloudflare Cron Triggers: https://developers.cloudflare.com/workers/configuration/cron-triggers/
7. Vercel [terms](https://vercel.com/legal/terms), [Pro plan](https://vercel.com/docs/plans/pro-plan), [flat-rate CDN](https://vercel.com/docs/pricing/flat-rate-cdn), [function pricing](https://vercel.com/docs/functions/usage-and-pricing)
8. Supabase [pricing](https://supabase.com/pricing) and [billing](https://supabase.com/docs/guides/platform/billing-on-supabase)
9. Cloudflare Workers spend management: https://developers.cloudflare.com/workers/platform/spend-management/
10. Nominatim usage policy: https://operations.osmfoundation.org/policies/nominatim/
11. BigDataCloud fair use policy for the free client endpoint: https://www.bigdatacloud.com/docs/article/fair-use-policy-for-free-client-side-reverse-geocoding-api
12. GeoNames export and licence: https://download.geonames.org/export/dump/readme.txt
13. Wikimedia [API rate limits](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits) and [User-Agent policy](https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy)
14. Reusing Commons content: https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia
15. Anthropic guidance for organizations serving minors: https://support.claude.com/en/articles/9307344
16. COPPA rule, [16 CFR 312.2](https://www.law.cornell.edu/cfr/text/16/312.2) and [312.5](https://www.law.cornell.edu/cfr/text/16/312.5)
17. Claude API pricing: https://platform.claude.com/docs/en/about-claude/pricing
