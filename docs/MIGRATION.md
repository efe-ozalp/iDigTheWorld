# Migration: from the hackathon app to Cloudflare

Status: **approved** on 2026-12-24. The cutover itself (stage 5) still needs its own go-ahead. See [ARCHITECTURE.md](ARCHITECTURE.md) for why and [CONTRACTS.md](CONTRACTS.md) for what.

**Owner** steps need someone with the Cloudflare, GitHub or domain account. **Lead** steps are done by the lead engineer through pull requests. Nobody starts stage 5 without the owner's written go-ahead.

Two facts shape this plan:

- **There is nothing to copy.** The hackathon app had no database, and it was never open to the public.
- **A passport belongs to a web address.** The cookie and the old browser storage don't follow players to a new domain. So the final domain must be chosen *before* the first public player, not after.

## Stage 0. Keep the hackathon version

*Done on 2026-12-24.* The code as it was at MadHacks is kept as the tag `madhacks-2026` and the branch `legacy/databricks`. It is a record only: Databricks is no longer used, so nothing has to be kept working there, and `main` is free to change.

Until staging is up, the app runs only on a developer's machine.

## Stage 1. Accounts and secrets

All **owner**. Secrets go into the services named here, never into the repo, a PR or a chat.

| What | Setting |
|---|---|
| Cloudflare account | Workers Paid plan, US$5 a month |
| Cloudflare spending limit | Workers spending limit at US$25 a month to begin with, with a billing alert at half |
| Domain | `idigtheworld.com`, owned since 2026-12-27. Its nameservers must point at Cloudflare before stage 4. A custom domain for a Worker needs an active Cloudflare zone |
| Cloudflare API token | Workers, D1 and R2 edit rights on this one account only |
| Anthropic API key | One for staging, one for production, each with a monthly limit in the console |
| GitHub secrets | `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, in protected environments. The Anthropic keys are not kept on GitHub; the owner enters them straight into Cloudflare |
| GitHub branch rule | `main` needs a pull request and passing checks |
| Contact address | A shared address, not a personal one. It is sent to Wikimedia and shown on the privacy page |

*Undo:* cancel the plan and delete the keys. Nothing is public yet.

## Stage 2. Staging

1. **Lead:** create the staging databases, storage bucket and Worker. Production gets its own separate set later. Previews never touch production data.
2. **Lead:** apply migrations, then load the gazetteer (about 5 million rows) and the sticker candidates. The load uses about a tenth of the plan's monthly row-write allowance.
3. **Lead:** merge the swarm's PRs in order: platform, data, passport, AI, sticker. After each one, run the full test suite and deploy to staging.
4. **Lead:** answer the open question from the architecture: how does Wikimedia treat requests from Cloudflare? Run 30 minutes at the planned rate and count refusals.

*Undo:* deploy the previous version. Staging data can be deleted and rebuilt.

**Checkpoint (Phase 2).** The owner gets the staging link, the test checklist and an updated cost estimate.

## Stage 3. Rehearsal on staging

Everything here must pass before production is set up.

- [ ] Midnight UTC passes with the tab open, and the sticker changes for everyone.
- [ ] A day with a deliberately broken pick falls back to the reserve.
- [ ] The AI cap is set to one cent: the app keeps working with encyclopedia text.
- [ ] Wikimedia is blocked: digs still finish, with thin pages.
- [ ] The database is unavailable: digs still finish, without stamps.
- [ ] A bad release is rolled back, and the time it took is written down.
- [ ] The `game` database is restored to an earlier minute, and the time it took is written down.
- [ ] The leak test passes: the daily place appears in no response, header or built file.
- [ ] A load test at three times the expected launch traffic, against staging only.
- [ ] The owner has played the whole loop on a laptop and a phone.
- [ ] Every picture listed in [SWARM_LOG.md](SWARM_LOG.md) has a recorded origin and licence, or has been replaced.

## Stage 4. Production, before anyone knows

1. **Lead:** create production resources and secrets, then load the gazetteer and candidates.
2. **Owner:** attach the domain to the Worker in Cloudflare (Workers > the Worker > Settings > Domains). Cloudflare creates the DNS record and certificate.
3. **Lead:** deploy with `noindex` on and no announcement. Let it run for **two full UTC days**, so that two real stickers go live and change over.
4. **Lead:** turn on the uptime check on `/api/health` and the error alerts.

*Undo:* detach the domain. No player is affected.

## Stage 5. Cutover

**Only after the owner's go-ahead (Phase 3).** The new address is new, so there is no old DNS record to switch and no downtime.

1. **Lead:** note the live version ID and the time. This is the restore point.
2. **Lead:** deploy the approved commit from `main`, and turn `noindex` off.
3. **Lead:** run the smoke test below on the real domain.
4. **Owner:** announce it. Update the link on GitHub and the hackathon page.
5. **Lead:** watch errors, spending and Wikimedia refusals for the first two hours, then daily for a week.

**Smoke test, about 10 minutes**

- [ ] The globe loads on a laptop and a phone.
- [ ] Dig from Madrid. It surfaces in New Zealand with a photo, credit, notes and four topic objects.
- [ ] Dig from Madison. It surfaces in the Indian Ocean, and swimming reaches a named coast.
- [ ] Open one card on two devices. The text is identical and shows its sources.
- [ ] Open hint 1. Dig somewhere wrong. A distance appears.
- [ ] Reload. The stamp is still in the passport.
- [ ] Make a passport key and use it on a second device. Both show the same passport.
- [ ] The Madison history bedrock card still gives the MadHacks sticker.
- [ ] `/api/health` answers 200.
- [ ] The privacy page and credits open.

## Stage 6. After launch

1. **Lead:** update the README (live link, how to play, architecture, credits, "Built at MadHacks 2026, 1st place") and `CLAUDE.md`.
2. **Lead:** after the first week, compare real traffic and spending with the estimates in the architecture, and adjust the limits.
3. **Owner:** the Databricks app can be deleted whenever it suits. Nothing depends on it.

## Rolling back after launch

| What went wrong | Do this | What is lost |
|---|---|---|
| A bad release | `wrangler rollback` to the noted version | Nothing |
| Cards are wrong or unkind | Retire them in admin, or raise `cardPromptVersion`. Places show encyclopedia text meanwhile | Nothing |
| A bad sticker, before its day | `POST /api/admin/daily/skip` | Nothing |
| A bad sticker, during its day | The same with `force`. Stickers already found are kept | Nothing |
| AI spending runs away | Set `AI_DAILY_CAP_USD` to 0 | New cards, for now |
| Hosting spending runs away | The Cloudflare limit blocks API calls. The globe still digs, without stamps | Stamps and claims while blocked |
| `game` data damaged | Close the API, restore with Time Travel to the minute before, reopen | Play since that minute |
| `content` data damaged | Reload the gazetteer. Places and cards refill as they are visited | Stored cards, about $0.0015 each to rewrite |
| Everything is down | There is no older site to fall back to. Serve the static app alone | Stamps, cards and the daily sticker until fixed |

**A rollback doesn't undo database changes.** So every schema change comes in two releases. The first only adds, and works with both the old and new code. The second removes the old part at least a week later. A PR that adds and removes in one go is refused.

## Sources

Read on 2026-12-24.

- Cloudflare, rollbacks and their limits: https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/
- Cloudflare, custom domains: https://developers.cloudflare.com/workers/configuration/routing/custom-domains/
- Cloudflare, deploying from GitHub Actions: https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/
- Cloudflare, D1 Time Travel: https://developers.cloudflare.com/d1/reference/time-travel/
