# Swarm log

The running record: status, decisions, open questions. Newest entries at the top of each list.

## Status

| Phase | State |
|---|---|
| 0. Audit and plan | **Done, waiting for approval** |
| 1. Swarm | Not started |
| 2. Integration | Not started |
| 3. Cutover | Not started |

| Agent | Branch | State | PR |
|---|---|---|---|
| Lead: contracts in code, first migrations, stubs | `swarm/foundation` | Waiting for approval | |
| 1 Platform | `swarm/platform` | Waiting for foundation | |
| 2 Passport | `swarm/passport` | Waiting for foundation | |
| 3 Sticker | `swarm/sticker` | Waiting for foundation | |
| 4 AI | `swarm/ai` | Waiting for foundation | |
| 5 Data | `swarm/data` | Waiting for foundation | |
| 6 Review | `swarm/qa` | Starts when PRs open | |

## Decisions waiting for the owner

| # | Question | Recommendation |
|---|---|---|
| 1 | Platform and budget | Cloudflare Workers Paid, $5 a month, with an AI cap of $1 a day at launch |
| 2 | How players move a passport between devices | A passport key of six words, with no email. Email sign-in brings parental-consent duties for under-13s |
| 3 | How the daily board ranks | One score: hints, missed digs, and time since the player *started*, so no time zone has an advantage |
| 4 | AI provider in production | Claude Haiku 5.5 for cards, Sonnet 5.6 for the daily hints |
| 5 | Bundled pictures | Replace any picture whose origin and licence the team can't confirm. Allow smaller copies generated at build time |
| 6 | `CLAUDE.md` was removed from `main` on 2026-11-15 | Restore it. The swarm's rules depend on it |
| 7 | New development dependencies | Approve the five in ARCHITECTURE.md, section 11 |

## Pictures that need an answer

Each needs an origin and a licence, or a replacement from a public-domain or CC0 source.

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
| 2026-12-24 | "Low temperature" becomes low effort, a strict schema and one stored copy | Current Claude models reject a custom temperature |

## Checked in phase 0

| Check | Result |
|---|---|
| Type check | Clean |
| Client build | Passes. One main file, 662 KB compressed |
| Server build, `npm start`, the app in a browser | **Not run** in this phase |
| Types and SQL in CONTRACTS.md | The types compile together. The tables, spending cap and single-claim statements were run in SQLite and behave as described |
| Offline place names | 10 of 10 test towns correct, 4 of 4 empty regions need the region fallback |
| Finding the sticker from distances alone | Median 5 digs in simulation, so missed digs cost points |

## Open questions

- How does Wikimedia count requests that leave from Cloudflare's shared addresses? Tested in migration stage 2.
- What does a card really cost, and how good is it? Answered by the evaluation set.
- Which commit is deployed on Databricks right now? Needed for migration stage 0.
