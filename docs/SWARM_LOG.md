# Swarm log

The running record: status, decisions, open questions. Newest entries at the top of each list.

## Status

| Phase | State |
|---|---|
| 0. Audit and plan | Done, approved 2026-12-24 |
| 1. Swarm | **In progress** |
| 2. Integration | Not started |
| 3. Cutover | Not started |

| Agent | Branch | State | PR |
|---|---|---|---|
| Lead: contracts in code, first migrations, stubs | `swarm/foundation` | Done | [#3](https://github.com/efe-ozalp/iDigTheWorld/pull/3) |
| 1 Platform | `swarm/platform` | In progress | |
| 2 Passport | `swarm/passport` | In progress | |
| 3 Sticker | `swarm/sticker` | In progress | |
| 4 AI | `swarm/ai` | In progress | |
| 5 Data | `swarm/data` | In progress | |
| 6 Review | `swarm/qa` | Starts when PRs open | |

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

## Open questions

- How does Wikimedia count requests that leave from Cloudflare's shared addresses? Tested in migration stage 2.
- What does a card really cost, and how good is it? Answered by the evaluation set.
