# Swarm log

The running record: status, decisions, open questions. Newest entries at the top of each list.

## Status

| Phase | State |
|---|---|
| 0. Audit and plan | Done, approved 2026-12-24 |
| 1. Swarm | Done 2026-12-26 |
| 2. Integration | All five merged. **Next: the staging checkpoint**, which waits for the owner |
| 3. Cutover | Not started |

| Agent | Branch | State | PR |
|---|---|---|---|
| Lead: contracts in code, first migrations, stubs | `swarm/foundation` | Done | [#3](https://github.com/efe-ozalp/iDigTheWorld/pull/3) |
| 1 Platform | `swarm/platform` | Merged | [#5](https://github.com/efe-ozalp/iDigTheWorld/pull/5) |
| 2 Passport | `swarm/passport` | Merged | [#6](https://github.com/efe-ozalp/iDigTheWorld/pull/6) |
| 3 Sticker | `swarm/sticker` | Merged | [#7](https://github.com/efe-ozalp/iDigTheWorld/pull/7) |
| 4 AI | `swarm/ai` | Merged | [#8](https://github.com/efe-ozalp/iDigTheWorld/pull/8) |
| 5 Data | `swarm/data` | Merged, in two parts | [#9](https://github.com/efe-ozalp/iDigTheWorld/pull/9), [#12](https://github.com/efe-ozalp/iDigTheWorld/pull/12) |
| 6 Review | `swarm/qa` | Reviews posted on #5 to #9 | |

## The owner's decisions, 2026-12-24

| # | Question | Decision |
|---|---|---|
| 1 | Platform and budget | Cloudflare Workers Paid, with an AI cap of $1 a day at launch |
| 2 | Moving a passport between devices | A passport key of six words, with no email |
| 3 | Ranking | **None.** Stickers to collect every day, and the only stake is missing that day's sticker |
| 4 | AI in production | Claude Haiku 5.5 for cards, Sonnet 5.6 for the daily hints |
| 5 | Bundled pictures | Keep them for now. The owner will look for free replacements. Settle before the public launch |
| 6 | `CLAUDE.md` | Restored |
| 7 | Development dependencies | The five in ARCHITECTURE.md, section 11 |
| 8 | Domain | Later, but before the first public player |
| 9 | Databricks | **Dropped**, for hosting and for AI. The old server is removed now, not after the cutover |

Decision 3 replaces the leaderboards in the original brief. Streaks, scores, hint penalties and generated display names went with them: each would add a stake, or only existed for the boards.

## Pictures that need an answer

These stay in place for now. Before the public launch, each needs an origin and a licence, or a replacement from a public-domain or CC0 source.

| File | Known today |
|---|---|
| `public/objects/culture.png` | To be replaced |
| `public/objects/cuisine.png`, `history.png`, `land-biosphere.png`, `water-biosphere.png` | Origin not recorded |
| `public/particles/dirt.png`, `water.png` | Origin not recorded |
| `public/stickers/madison.png` | The team's MadHacks sticker. Confirm it may be used in a public product |
| Globe textures | Probably NASA imagery by way of the globe library's examples. Confirm, and add a credit |
| `icons/` | Copies of the pictures in `public/objects/`. No code refers to the folder, so it can probably go |

## Decisions made

| Date | Decision | Why |
|---|---|---|
| 2026-12-26 | The Golan Heights, East Jerusalem, Aksai Chin and the Paracel Islands show no country, until the owner decides otherwise | GeoNames gives them to one side, and a children's app should not. The list is in `server/places/naming.ts` |
| 2026-12-26 | Surfacing and hint writing don't wait for a place's photo and article | They only use its name, and it cost up to 4 seconds |
| 2026-12-26 | #9 was squashed | It had 1.8 MB of build files in its history |
| 2026-12-25 | One "unkind" report takes a card down at once, for the first 20 such cards a day worldwide. After that it needs three players | Review showed one person could take 60 cards down in one go |
| 2026-12-25 | Only wrong passport keys count as tries, 100 an hour per network | A whole class moves its passports from one address. Six words are far beyond guessing at that rate |
| 2026-12-25 | The flood limit is 2,000 requests in 10 seconds per network | One school can share one address |
| 2026-12-25 | A third daily job, just after 00:00 UTC, fills today if it is empty | The 23:00 rescue had one try, and a day without a sticker is the worst thing that can happen |
| 2026-12-25 | "Delete everything" also erases the hackathon passport kept in that browser | It should mean what it says |
| 2026-12-24 | The browser sends a place ID and a topic path, never source text | A card stored for good and shown to everyone can't rest on text a browser supplied |
| 2026-12-24 | The sticker is picked 12 hours early, with a 7-day reserve | A failed job never leaves a day without a sticker |
| 2026-12-24 | Foundation PR before the swarm starts | Agents build against real types and stubs, not a document |
| 2026-12-24 | No passport hand-off from the old site | It was never public, and its only sticker, Madison's, can be collected again on any day |
| 2026-12-24 | New handlers live in `worker/routes/`, and `api/` is deleted | One server instead of two |
| 2026-12-24 | Tests use `@cloudflare/vitest-plugin`, and the Vite plugin stays on 1.x | Cloudflare renamed the approved test package. Version 2 of the plugin needs a different tool, `cf`, in place of Wrangler |
| 2026-12-24 | "Low temperature" becomes low effort, a strict schema and one stored copy | Current Claude models reject a custom temperature |

## Checked in phase 0

| Check | Result |
|---|---|
| Type check | Clean |
| Client build | Passes. One main file, 662 KB compressed |
| Server build, `npm start`, the app in a browser | **Not run** in this phase |
| Types and SQL in CONTRACTS.md | The types compile together. The tables, spending cap and single-claim statements were run in SQLite and behave as described |
| Offline place names | 10 of 10 test towns correct, 4 of 4 empty regions need the region fallback |
| Finding the sticker from distances alone | Median 5 digs in simulation, which is fine without a ranking |

## To settle before launch

- **Owner:** which countries, if any, can't hold a sticker, for example places at war. The list in `config/sticker.ts` is empty.
- **Owner:** replacement pictures, listed above. Put off until just before the public launch (2026-12-27).
- **Owner:** what to do about other claimed places. PR #9 lists how each appears today, for example Crimea as Ukraine and Kunashir as Russia.
- **Owner:** a contact address for Wikimedia (`CONTACT`). Without one it allows 10 requests a minute for the whole world.
- **Owner:** a legal check of the privacy page, which is a draft.
- **Lead:** load the full gazetteer (383 MB, 5.2 million rows) into Cloudflare. The loader has only been run locally.
- **Lead:** browsers keep a place for a day, so taking a photo or text down reaches recent visitors late. Cards already written from a hidden text need the card actions.
- **Lead:** choosing a spot on the globe with the keyboard. There is no way to do it yet.
- **Owner:** connect the domain, `idigtheworld.com` (owned since 2026-12-27), before the first public player. Passports belong to the web address they were made on.
- **Owner:** whether production gets its own Cloudflare account. A Cloudflare token can't be limited to one database, so with one account only settings keep staging away from players' data.
- **Lead:** three made-up players on one address can still take down about 20 cards an hour. Readers then see the encyclopedia text, and an admin can restore them all in one call.
- **Lead:** the hint writer looks up the pick's antipode without the decoys the plain hints now use.
- **Lead:** a day that was given plain hints keeps them, even when the model is back a week ahead.
- **Lead:** load a small globe picture first and the sharp one after it, as ARCHITECTURE.md section 10 asks. On a slow phone the globe waits 10 seconds for its picture.

## Open questions

- How does Wikimedia count requests that leave from Cloudflare's shared addresses? Tested in migration stage 2.
- Why do so many hints fail? The live run on 2026-12-27 ($1.34 in all) got a safe set for only 4 of 12 places, at about $0.08 a place tried. At that rate a day's hints cost about $0.24, not the $0.045 estimated. The run doesn't say why a set failed, so it has to print the reasons before it is worth running again.
- Are the cards checked too strictly? In the same run Haiku 5.5 wrote 21 of 31 cards (the rest show encyclopedia text), at about $0.0033 a place, so $1 buys about 300. The checker caught every planted mistake. Sonnet 5.6 disagreed with 9 of the 21, mostly over wording ("soon", "followed by"), with a few real slips. The introductions are also dull for children.
- Another live run costs about the same and needs the owner's yes.
