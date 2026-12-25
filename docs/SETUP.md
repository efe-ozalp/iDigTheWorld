# Setting up Cloudflare and GitHub

For the owner, who has never used Cloudflare. Follow the parts in order. Parts 1 to 5 give a working staging site and a preview of every pull request. Part 6 is production, and can wait. [MIGRATION.md](MIGRATION.md) says when each part is due.

Nothing here has been done for you, and until it is, nothing breaks: the deploy jobs on GitHub say what is missing and stop.

**Three rules**

- Secrets go only where this page says. Never into the repo, a pull request, a chat or a screenshot.
- Keep a copy of every secret in a password manager. Neither Cloudflare nor GitHub will show it to you again.
- Type the commands in a terminal, in the project folder, after `npm ci`. If one offers to change `wrangler.jsonc` for you, answer **no**.

Wrangler, the Cloudflare tool used below, comes with the project. It may advertise another tool called `cf`. Ignore it.

## What you will end up with

| | Staging | Previews | Production |
|---|---|---|---|
| For | Trying out `main` | One per pull request | The players |
| Worker | `idigtheworld-staging` | part of staging | `idigtheworld` |
| Databases | `idig-content-staging`, `idig-game-staging` | `idig-content-preview`, `idig-game-preview` | `idig-content`, `idig-game` |
| Picture storage | `idig-art-staging` | `idig-art-preview` | `idig-art` |
| AI | Staging key, US$0.25 a day at most | None | Production key, US$1 a day at most |
| Deployed | On every merge | On every push to a pull request | On a merge, once you have switched it on and approve it |

## 1. The Cloudflare account

1. Sign up at https://dash.cloudflare.com and turn on two-step login (My Profile > Authentication).
2. Open **Workers & Pages**. Cloudflare asks for a `workers.dev` name. Your addresses will end in it, and anyone can see it, so choose something like `idigtheworld` and not your own name.
3. Buy the **Workers Paid** plan (US$5 a month).
4. Open **R2 Object Storage** and switch it on. It has a free allowance of 10 GB, far more than the app needs.
5. Under **Manage Account > Billing**, find **Spend Management** and set a Workers spending limit of US$25 a month. Set one for Durable Objects too. At the limit, Cloudflare stops running our code: the globe still digs, but without cards or stamps.
6. In the same place, **Billable Usage > Create budget alert**: US$12, to your email address.

The limit is shared by staging and production, and it is not exact, because usage is counted with a delay.

## 2. The staging and preview databases

Log in. This opens your browser:

```
npx wrangler login
npx wrangler whoami
```

The second command shows your **account ID**. You need it in part 4.

Create four databases and two buckets:

```
npx wrangler d1 create idig-content-staging
npx wrangler d1 create idig-game-staging
npx wrangler d1 create idig-content-preview
npx wrangler d1 create idig-game-preview
npx wrangler r2 bucket create idig-art-staging
npx wrangler r2 bucket create idig-art-preview
```

Each `d1 create` prints a `database_id`. In `wrangler.jsonc`, put each one in place of its marker. The two preview markers appear twice each. Replace both.

| Marker | The id of |
|---|---|
| `REPLACE_STAGING_CONTENT_ID` | `idig-content-staging` |
| `REPLACE_STAGING_GAME_ID` | `idig-game-staging` |
| `REPLACE_PREVIEW_CONTENT_ID` | `idig-content-preview` |
| `REPLACE_PREVIEW_GAME_ID` | `idig-game-preview` |

These ids are not secret. Don't merge the change yet: part 3 comes first, because a deploy stops while a secret is missing.

Cloudflare places a database near whoever creates it, and it can't be moved later. For a mostly American audience, creating it from the United States is right.

## 3. The staging secrets

Make three random secrets by running this three times. Save each in your password manager under its name:

```
openssl rand -base64 32
```

| Secret | What it is |
|---|---|
| `CONTACT` | A shared email address. Wikimedia and OpenStreetMap ask for one with every request, and it is shown on the privacy page. Not your personal one |
| `ANTHROPIC_API_KEY` | A key made for staging alone, with a low monthly limit, at https://console.anthropic.com |
| `COOKIE_SECRET` | Random. **Never change it later**: every player would lose their passport |
| `NETWORK_SALT` | Random. Hides visitors' network addresses in the rate limits |
| `ADMIN_TOKEN` | Random. Opens the admin pages |

Then run these one at a time, and paste the value when asked. The first one asks whether to create a Worker. Answer **yes**.

```
npx wrangler secret put CONTACT --env staging --config wrangler.jsonc
npx wrangler secret put ANTHROPIC_API_KEY --env staging --config wrangler.jsonc
npx wrangler secret put COOKIE_SECRET --env staging --config wrangler.jsonc
npx wrangler secret put NETWORK_SALT --env staging --config wrangler.jsonc
npx wrangler secret put ADMIN_TOKEN --env staging --config wrangler.jsonc
```

Previews get their own. Make three **new** random values. There is no AI key here on purpose: a preview can't spend money.

```
npx wrangler preview base-config secret put CONTACT --env staging --config wrangler.jsonc
npx wrangler preview base-config secret put COOKIE_SECRET --env staging --config wrangler.jsonc
npx wrangler preview base-config secret put NETWORK_SALT --env staging --config wrangler.jsonc
npx wrangler preview base-config secret put ADMIN_TOKEN --env staging --config wrangler.jsonc
```

If Cloudflare says the Worker has to be deployed first, do these four after part 5, step 2.

## 4. GitHub

**The deploy token.** In the Cloudflare dashboard, go to **Manage Account > Account API tokens > Create Token**. Under **Permission policies**, open **Custom** and choose **Edit Cloudflare Workers**. Then:

- Make sure it includes **D1: Edit**. Add it if not.
- Remove everything except Workers Scripts, D1 and Workers R2 Storage. If a deploy later says a permission is missing, add that one back.
- Limit it to this one account, and give it an end date a year from now.

Give GitHub the token and the account ID. Each command asks for the value:

```
gh secret set CLOUDFLARE_API_TOKEN
gh secret set CLOUDFLARE_ACCOUNT_ID
```

**What this token can reach.** Cloudflare can't limit a token to one Worker or one database, so the staging token could, in the wrong hands, also change production. The project keeps the two apart by its settings, not by permission. Anyone who can push a branch to this repository can use the token, so give write access only to people you trust. Pull requests from forks never get it. If that is not enough, put production in a second Cloudflare account. Nothing in the code has to change, only the values in part 6. It costs a second US$5 a month.

**Protect `main`.** On GitHub, **Settings > Rules > Rulesets > New branch ruleset**, for the default branch: require a pull request, and require the checks **Types**, **Tests**, **Build** and **Browser**. Block force pushes.

## 5. The first staging deploy

1. Merge the pull request with the ids from part 2.
2. On GitHub, open **Actions > Deploy** and watch it. It runs every check, updates the databases, deploys, and asks the new version whether it is well. The address is on the **Staging** job.
3. Open the address and dig somewhere.
4. Open `/api/health` at the same address. It answers 503 with `"ok": false` until the sticker schedule has its first day, which is normal on a first deploy. The next step tells you whether the database is well.
5. Look at the admin health page, which needs the token. The first command waits for you to paste it, without showing it:

   ```
   read -s ADMIN_TOKEN
   curl -H "Authorization: Bearer $ADMIN_TOKEN" https://YOUR-STAGING-ADDRESS/api/admin/health
   ```

6. In Cloudflare, open **Workers & Pages > idigtheworld-staging > Observability** and look at a few log lines. They should hold no visitor's network address and no coordinates. If they do, stop and tell the lead.

From now on, every pull request gets a comment with the address of its preview.

## 6. Production

Do this at stage 4 of the migration plan, after the rehearsal on staging. Nothing is announced yet, and search engines are told to stay away.

**Resources.** As in part 2, for production:

```
npx wrangler d1 create idig-content
npx wrangler d1 create idig-game
npx wrangler r2 bucket create idig-art
```

Put the ids in place of `REPLACE_PRODUCTION_CONTENT_ID` and `REPLACE_PRODUCTION_GAME_ID`, through a pull request.

**Secrets.** Run the first five commands of part 3 again with `--env production` in place of `--env staging`. Make new random values, and a new Anthropic key with its own monthly limit. Never reuse one from staging.

**The GitHub environment.** On GitHub, **Settings > Environments > New environment**, called `production`:

- **Required reviewers**: you.
- **Deployment branches**: selected branches only, `main`.

Make a second Cloudflare token as in part 4, and store it in that environment. Releases can use it only after you approve them:

```
gh secret set CLOUDFLARE_API_TOKEN --env production
gh secret set CLOUDFLARE_ACCOUNT_ID --env production
```

**The switch.** Production is off until you say so:

```
gh variable set PRODUCTION_DEPLOYS --body on
```

From the next merge, once staging has worked, GitHub asks you to approve the release under **Actions > Deploy**. To switch production deploys off again, use `--body off`.

**The domain.** Buy one, or move one you have, under **Domain Registration** in Cloudflare. When it shows as active, open **Workers & Pages > idigtheworld > Settings > Domains & Routes > Add > Custom domain**. Cloudflare makes the DNS record and the certificate. Then ask the lead to set `workers_dev` to `false` for production in `wrangler.jsonc`, so that the site has one address.

**The uptime check.** GitHub then asks the site how it is every 15 minutes, and emails you when it isn't well:

```
gh variable set UPTIME_URL --body https://YOUR-DOMAIN
```

GitHub may run it late at busy times, and stops it after 60 days without any change to the repository. For anything stricter, use an outside service.

**Going public.** Only at stage 5: change `NOINDEX` to `"false"` for production in `wrangler.jsonc`, through a pull request. That lets search engines in.

## When something goes wrong

Go back to the version before. This takes seconds and loses nothing:

```
npx wrangler rollback --name idigtheworld
```

Put the `game` database back to an earlier minute, up to 30 days ago. **Everything played since then is lost**, so read [MIGRATION.md](MIGRATION.md), "Rolling back after launch", first:

```
npx wrangler d1 time-travel restore idig-game --timestamp 2027-01-31T12:00:00Z
```

| Problem | What to do |
|---|---|
| The deploy token leaked | Cloudflare > Account API tokens > Roll. Then `gh secret set` again |
| The Anthropic key leaked | Delete it in the console, make another, and run `wrangler secret put` again |
| `ADMIN_TOKEN` leaked | Make another and run `wrangler secret put` again. Players notice nothing |
| `COOKIE_SECRET` leaked | Ask the lead first. Changing it cuts every player off from their passport |
| A branch damaged the previews' databases | Delete and create both `-preview` databases again, and put in the new ids. Nothing real is in them |

## To undo all of this

Delete the Workers, the databases and the buckets in the dashboard, cancel the plan, and delete the tokens and the Anthropic keys. Deleting `idig-game` deletes every player's passport for good.

## Sources

Read on 2026-12-24 and 2026-12-25.

- Cloudflare, deploying from GitHub Actions: https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/
- Cloudflare, API token permissions: https://developers.cloudflare.com/fundamentals/api/reference/permissions/
- Cloudflare, settings for previews: https://developers.cloudflare.com/workers/previews/configuration/
- Cloudflare, spending limits: https://developers.cloudflare.com/workers/platform/spend-management/
- Cloudflare, budget alerts: https://developers.cloudflare.com/billing/manage/budget-alerts/
- Cloudflare, custom domains: https://developers.cloudflare.com/workers/configuration/routing/custom-domains/
