# Deploying Guild Street

Eight public addresses, all under `guildstreet.site`:

| What | Where it runs | Address |
| --- | --- | --- |
| The desk (main site) | Vercel | `https://guildstreet.site/` |
| Four member sites | Vercel, one project each | `https://mina.guildstreet.site/`, `tomas.`, `aiko.`, `jp.` |
| Two sample sellers | Vercel, one project each | `https://harbor-inn.guildstreet.site/`, `https://lantern-walks.guildstreet.site/` |
| The arbiter: API and its own site, one origin | Fly.io, one always-on machine | `https://arbiter.guildstreet.site/` |

The addresses come from `shared/site-addresses.json`. The arbiter keeps its attempt
counters in memory, so it runs as exactly one machine that never stops
(`deploy/fly/fly.toml`); the static sites need no server.

Files here:

| File | What it is |
| --- | --- |
| `fly/Dockerfile` | The arbiter's image: `node:22-alpine`, only the files the server imports or serves (checked by `services/arbiter/tests/deploy.test.mjs`), no key. |
| `fly/.dockerignore` | An allowlist, so the builder receives nothing else from the repository. |
| `fly/package.json` | `"type": "module"` for the image. |
| `fly/fly.toml` | One `shared-cpu-1x` machine with 256 MB in `iad`, never stopped; the issuer; the proxy's address header; a health check on `GET /`. The model relay's key is a secret, not here. |
| `vercel.md` | The seven Vercel projects, their headers, and the commands. |
| `check-production.mjs` | Checks the deployed sites from outside, as a calling site would. |

## Before you start (once)

- Node.js 22 or later, and this repository with `npm run keys:arbiter` done once (the
  development keys; the local build needs them).
- The Fly.io CLI, signed in: `brew install flyctl`, then `fly auth login`. Docker is not
  needed: Fly builds the image on its own builder.
- The Vercel CLI, signed in: `npm install --global vercel`, then `vercel login`.
- The domain `guildstreet.site`, bought (on Vercel, so Vercel's DNS serves it).

Every block below is meant to be pasted as it is, from the repository root, in one
terminal. Start that terminal with:

```shell
cd "$(git rev-parse --show-toplevel)"
export DOMAIN=guildstreet.site
export FLY_APP=guildstreet-arbiter
export KEYS_DIR="$HOME/.guildstreet-arbiter-keys"
```

`FLY_APP` is a placeholder: Fly app names are global, so if `guildstreet-arbiter` is
taken, pick another, and put the same name in `app = "..."` in `deploy/fly/fly.toml`.
`KEYS_DIR` is where the production keys will live: any folder outside the repository.

## 1. DNS for the arbiter

The static sites get their DNS records when their domains are added in Vercel (step 5).
The arbiter's subdomain points at Fly:

```shell
vercel dns add "$DOMAIN" arbiter CNAME "$FLY_APP.fly.dev"
```

With DNS elsewhere than Vercel, add the same record there: `arbiter` CNAME
`<your app>.fly.dev`.

## 2. Production keys

```shell
node services/arbiter/scripts/production-keys.mjs --out "$KEYS_DIR"
```

It makes the arbiter's production key pair in `$KEYS_DIR` (`arbiter-private-key.json`
and `fly-secrets.env`, both readable by you only), and writes only their public halves
under `"production"` in `shared/arbiter-keys.json`. It prints the two key ids, never a
key, and refuses a folder inside the repository. Run it again and it keeps the keys.

Copy `$KEYS_DIR` somewhere safe and offline (a password manager's file attachment, an
encrypted drive). If it is lost, the production keys are gone: make new ones (delete the
folder, run the command again) and do steps 3 to 6 again, since every site is sealed to
the key and pins it.

## 3. Build every site for production

```shell
GUILD_USE=production npm run build
GUILD_USE=production npm run check
```

`GUILD_USE=production` picks the production addresses and keys for this build without
editing a committed file: the desk's directory and arbiter address, the arbiter's site and
examples, and every member's and sample seller's sealed terms, now sealed to the
production key. `check` must end without an error (five `allowed_peers` warnings are expected: the page's code, not an agent, calls the listed sites).

The repository now holds production builds of the generated files. Deploy (steps 4 and 5)
before you change anything else, and go back to local builds afterwards (step 6). Do not
commit in between, except `shared/arbiter-keys.json` (public keys only).

## 4. The arbiter on Fly.io

```shell
fly apps create "$FLY_APP"
fly secrets import --app "$FLY_APP" < "$KEYS_DIR/fly-secrets.env"
fly deploy . --config deploy/fly/fly.toml --dockerfile deploy/fly/Dockerfile --ignorefile deploy/fly/.dockerignore --ha=false
fly certs add "arbiter.$DOMAIN" --app "$FLY_APP"
```

- `fly secrets import` reads the one line `ARBITER_PRIVATE_KEY=...` from the file, so the
  key never shows on screen or in your shell history. The server refuses to start
  without it.
- `--ha=false` keeps it to one machine. `fly machines list --app "$FLY_APP"` should show
  one; if it shows two, run `fly scale count 1 --app "$FLY_APP"`.
- The certificate is issued once the CNAME from step 1 resolves. Check it with:

```shell
fly certs check "arbiter.$DOMAIN" --app "$FLY_APP"
```

Until then the arbiter answers at `https://$FLY_APP.fly.dev/` too: its pages call the API
on whatever origin they were loaded from. Receipts always name
`https://arbiter.guildstreet.site/` (`ARBITER_ISSUER` in `fly.toml`).

`fly logs --app "$FLY_APP"` shows one line per request, with the calling page's origin
and, for settlements from the arbiter's window, `via=<the calling site>`. The first lines
after a start say which keys it holds ("These are the production keys of
shared/arbiter-keys.json").

### The model relay's key

The arbiter also runs Guild Street's model relay at `https://arbiter.guildstreet.site/llm/v1`
(`services/arbiter/README.md`, "Paying for visitors' model calls"). The desk's and the
members' manifests name it as their publisher-funded router, so a visitor chats without a
key and Guild Street pays. It forwards to hosted Otari with Guild Street's Otari key, held
as the Fly secret `OTARI_API_KEY`. Set it without the key appearing on screen or in your
shell history:

```shell
read -rs OTARI_API_KEY && printf 'OTARI_API_KEY=%s\n' "$OTARI_API_KEY" | fly secrets import --app "$FLY_APP"; unset OTARI_API_KEY
```

Paste the key at the silent prompt and press Enter. `fly secrets import` reads it from
standard input, so it is not in the command line either, and the machine restarts with it.
`fly secrets list --app "$FLY_APP"` should then list `OTARI_API_KEY` (its digest, never the
value). The first log lines after a start say "Model relay at ...: ... key from
OTARI_API_KEY"; without the secret they say "no key (OTARI_API_KEY is not set), so it
answers a chat by saying so", and visitors without a key of their own are told to connect one in
**⚙ AI model settings**.

The relay stops at $5 of model calls a UTC day (and $1 per caller address), counted from
the usage the provider reports. Those counts live in the process's memory, so a restart
(every deploy) starts the day again.

A call the provider does not answer is tried again, up to three tries in all, and only
before any byte has gone to the visitor. After an error that comes at once (a 5xx, a dropped
connection, an empty answer, an error inside a 200) the tries are sent 0, 2 and 12 seconds
into the call, so about 12 seconds of provider trouble are outlasted. A provider that stays
silent gets two tries of 25 seconds, and the relay gives up at 52. An answer must have begun
within 55 seconds and the whole call ends within 75 (a member's card on the desk waits 90).
There is no retry after a 4xx, a redirect, or one of the relay's own limits. Every read from
the provider ends at those limits, also when it has sent its headers and then gone quiet.

What a failed try counts against the caps: nothing when the provider refused it before any
byte (a 5xx, a 4xx, a redirect, a call that never connected), up to 30 such tries per caller
address in 10 minutes; past that, and always for silence, a dropped connection, an empty
answer or an error inside a 200, the most the call could have cost. The log line of such a
call carries `fault=provider|account|relay` and `retry=<every earlier try's reason>` (or
`no-retry=daily-cap` / `address-cap`), and the answer carries `Guild-Relay-Attempts: 2` or
`3`. One `fault=account` or `fault=relay` line needs a person to look; `fault=provider` is
the provider's trouble. `reason=stream-broken` is an answer the
provider broke off in the middle; the page asks again by itself.

A second provider can be set and is off: `LLM_RELAY_BACKUP_URL`,
`LLM_RELAY_BACKUP_KEY_VARIABLE`, `LLM_RELAY_BACKUP_MODEL`, `LLM_RELAY_BACKUP_INPUT_PRICE`
and `LLM_RELAY_BACKUP_OUTPUT_PRICE` (`services/arbiter/README.md`, "A second provider").
With none of them set the relay behaves exactly as without the feature. When they are set, the relay turns to the second provider at once after an error, or after
8 seconds without a first event, and calls begin with it for the next 60 seconds; then one call
tries the first provider again. All tries together stay within the limits above. Before setting
them, decide what the pages say about the model: they name the first provider's model, and
visitors' messages would then go to the second provider too.

The organizers' Stage 1 check and a failing relay: for a page that takes a visitor's key
(ours do), the check falls back to its own key when the site's router fails, and passes
with a warning. Checked on 2026-12-25 with a real Otari key against a relay whose provider
always answered 500 (`qa/p17-relay/keyed-run-2026-12-25.txt`). Run without a key, the same
outage ends a single-site run in FAIL, so run the production check with
`CONFORMANCE_OTARI_API_KEY` set when the result matters.

Tally House's own pages get their page policy from this server
(`services/arbiter/src/static-site.mjs`), the same text the Vercel sites send
(`deploy/vercel.md`); `examples/buyer.html` keeps its script inside the page, and the server
allows exactly that script by its hash. Set a hard limit on the provider side too, so a bug
or a restart cannot spend more:

- On otari.ai, give the key a spending limit, for example $10 for the judging weeks.
- Optional, when Otari reaches Claude through your own Anthropic key (Otari's BYOK): in the
  Anthropic Console, set a spend limit on the workspace that key belongs to (the
  workspace's limits page), or make a workspace just for this key with its own limit.

To move the relay to another OpenAI-compatible provider, such as Anthropic's own
OpenAI-compatible endpoint, set `LLM_RELAY_UPSTREAM_URL` (its `.../chat/completions` URL)
and `LLM_RELAY_KEY_VARIABLE` (the name of the secret that holds its key) in `fly.toml`'s
`[env]` or with `fly secrets set`, set that secret as above, and redeploy. The relay passes
the model name on unchanged, so the provider must accept `anthropic/claude-haiku-5.5`;
if it names the model differently, change the model in `RELAY_MODELS`
(`services/arbiter/src/policy.js`) and in the networks (`sites/desk/guild_desk.hocon`,
`members/template/network.hocon`) together, and rebuild (step 3). A test keeps them equal.

## 5. The static sites on Vercel

Follow `deploy/vercel.md`, "First deploy": one pasted block creates the seven projects
(`vercel project create`), links each folder, deploys it to production and adds its domain.
Each `vercel` command there reads from `/dev/null`, so one that stops to ask (for a team,
say) fails with a message instead of eating the rest of the list; with more than one team,
add `--scope <your-team>`.

## 6. Back to local builds

```shell
npm run build
npm run check
git status --short
```

`git status` should list nothing from the production build: only
`shared/arbiter-keys.json` (its new `"production"` block, public keys only), which you can
commit.

## 7. Check it from outside

```shell
node deploy/check-production.mjs
```

It runs the agentify skill's `check_partner.mjs` on the desk, each member and the
arbiter's site, the way a calling site's browser reads them; then reads the arbiter's
`/rules`, `/keys` (they must be the keys this build pinned), `/api`, its landing page and
`registered-origins.json` (`no-store`); then asks `POST /check-seller` for each sample
seller (ready, sealed terms `used`); then checks the model relay without calling a model:
the desk's served manifest names it as the publisher-funded router, a preflight from the
desk's origin is allowed and one from elsewhere refused, and `GET /llm/v1/models` lists the
desk's model and says the key is set. It settles nothing, sends no budget and spends
nothing on models. To see what it
would check without sending anything: `node deploy/check-production.mjs --dry-run`. The dry
run works at any step: before step 2 it warns that there are no production keys yet,
leaves the key check out of the plan, and still exits 0. The real run needs the keys.

A few checks by hand:

```shell
node tools/agentify/scripts/check_partner.mjs "https://arbiter.$DOMAIN/guild_arbiter"
curl -s "https://arbiter.$DOMAIN/rules" | head -n 20
curl -s -X POST "https://arbiter.$DOMAIN/check-seller" -H "Content-Type: application/json" --data "{\"site\": \"https://harbor-inn.$DOMAIN/\"}"
```

Then open `https://arbiter.guildstreet.site/`, press **Settle** under "Try it" (no key
needed) and check the term sheet: EUR 302.60 with its signature checked.

## Deploying again

- **Any site's content or a generator changed:** steps 3, 4 (only the `fly deploy` line)
  and/or 5 ("Later deploys" in `deploy/vercel.md`), then 6 and 7.
- **Another team registers for the settle window:** add its origin to `"production"` in
  `sites/arbiter/registered-origins.json`, then deploy the arbiter again (steps 3, 4's
  `fly deploy` line, 6). The file is part of the image.
- Every arbiter deploy restarts the process and so resets its in-memory attempt counters
  and the model relay's spending count for the day.
- **A new Otari key for the relay:** set it again as in "The model relay's key" (step 4);
  `fly secrets import` restarts the machine. Nothing is rebuilt.

## Uptime

Watch the arbiter until judging ends, since the deal needs it and nothing else restarts
it if the machine is stuck. A free external monitor is enough, such as UptimeRobot or
Better Stack (each has a free plan with checks every few minutes and e-mail alerts; the
account is yours to make). Check `https://arbiter.guildstreet.site/api` for the word
`Guild Street arbiter`, and `https://guildstreet.site/` for a 200. Fly's own health check
(`GET /` every 30 seconds) restarts the machine when it fails, and
`fly status --app "$FLY_APP"` shows it.
