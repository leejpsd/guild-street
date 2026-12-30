# Putting the shops' service on Vercel

These steps were followed on 2026-12-30, and the service is live. No script here creates anything on
Vercel by itself. Everything is on the Hobby plan. Read 2026-12-30:
[Blob's amounts](https://vercel.com/docs/vercel-blob/usage-and-pricing),
[private storage](https://vercel.com/docs/vercel-blob/private-storage),
[the plan](https://vercel.com/docs/plans/hobby),
[functions' amounts](https://vercel.com/docs/functions/usage-and-pricing),
[their memory](https://vercel.com/docs/functions/configuring-functions/memory),
[fair use](https://vercel.com/docs/limits/fair-use-guidelines),
[the firewall's commands](https://vercel.com/docs/cli/firewall),
[rate limits](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting),
[wildcard domains](https://vercel.com/docs/domains/working-with-domains/add-a-domain),
[taking a domain off a project](https://vercel.com/docs/domains/working-with-domains/remove-a-domain),
[wildcards for tenants](https://vercel.com/docs/platforms/multi-tenant-platforms/configuring-domains),
[DNS records](https://vercel.com/docs/domains/managing-dns-records),
[request headers](https://vercel.com/docs/headers/request-headers),
[cron jobs](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs).

> **Never run `vercel domains rm` (or `remove`) here, for any name.** It does not undo
> `vercel domains add`: it removes the team's ownership of the domain, and every address of Guild
> Street with it. "To take the wildcard off again", below, is the way back. Never add a name with
> `--force` either: that takes it away from the project that has it.

## Before anything: what a project of its own does not keep apart

A project of its own keeps faults, the store and its amounts apart from the desk. It does **not** keep
apart what the plan counts for the whole team. Each of these is one amount a month for every project:

| Amount | What the shops take of it |
| --- | --- |
| 1,000,000 function calls | A first visit makes about 5, and none for the next 3 minutes. |
| 4 hours of CPU | A first visit took about 3 ms on this computer (`qa/share-link-gate/runs/cost.txt`). Starting a new copy of the function comes on top; how much, only Vercel shows. |
| 360 GB-hours of function memory | A function has 2 GB on this plan and is counted while requests are on their way: 180 hours of running. |
| 1,000,000 CDN requests | A first visit asks for 48 files (counted 2026-12-30): about 20,000 first visits. |
| 100 GB from the CDN to visitors | |
| 10 GB between the CDN and the function (Fast Origin Transfer) | A first visit takes about 21 KB: about 470,000 of them. |

Vercel may pause a Hobby team that is over: every site of the team then answers
`503 DEPLOYMENT_PAUSED`, and it does not come back by itself. So many requests to shops could take
the desk down with them. The limits of the service protect Blob; the rule in step 4 is what protects
the rest. A second Vercel team for the shops would keep them apart entirely, but one domain's
wildcard would then have to be served by another team than the domain's own.

## The order

The service first, then the desk. The desk's button then finds something to talk to, and until the
desk is deployed nobody sees the service. **A step that does not end as written here is where to stop.**
Steps 2 to 5 run in the project's folder, everything else at the repository's root; step 5 ends by
going back there.

1. Make the project's folder from a production build:

   ```shell
   GUILD_USE=production npm run build
   node services/shops/deploy/pack.mjs          # writes services/shops/deploy/out/, not in the repository
   npm run build
   ```

2. The project and its store:

   ```shell
   cd services/shops/deploy/out
   vercel project create guildstreet-shops
   vercel link --yes --project guildstreet-shops
   vercel blob create-store guildstreet-shops --access private --region iad1 --environment production --yes
   ```

   The store must be **private**. `vercel.json` has the function in the same region, `iad1`.

3. Three secrets, each made with `openssl rand -hex 32`, for production only, before the first deploy (a
   deployment keeps the values it was built with): `SHOPS_SECRET` (the
   networks' hashes; without it nothing can be saved), `SHOPS_OPERATOR_TOKEN` (the operator's
   command) and `CRON_SECRET` (Vercel sends it with the daily call). `vercel env add <name>
   --environment production` asks for each; keep `SHOPS_OPERATOR_TOKEN` somewhere of your own too.

4. The firewall, before anything can be asked for. One rate limit for the whole project (Hobby has
   one), so one visitor cannot use up the team's amounts:

   ```shell
   vercel firewall rules add "Requests per address" --condition '{"type":"path","op":"pre","value":"/"}' \
     --action rate_limit --rate-limit-window 60 --rate-limit-requests 300 --rate-limit-keys ip --rate-limit-action deny
   vercel firewall diff                  # the rule, as a draft: "rules add" alone changes nothing yet
   vercel firewall publish               # asks, then makes it live
   vercel firewall diff                  # nothing left to publish
   vercel firewall rules list --expand   # the rule is there, on, and not marked as a draft
   ```

   Should the firewall want a deployment first, run `vercel deploy --prod` of step 5, then this, and
   only then add the domain.

5. The service, at its own address only. No shop's address exists yet:

   ```shell
   vercel deploy --prod
   vercel domains add shops.guildstreet.site guildstreet-shops
   cd ../../../..                        # back to the repository's root, for everything from here on
   ```

   ```shell
   export SHOPS_OPERATOR_TOKEN=…
   node services/shops/scripts/operator.mjs status --service https://shops.guildstreet.site/
   node services/shops/scripts/operator.mjs open --service https://shops.guildstreet.site/
   seq 320 | xargs -P 8 -I{} curl -s -o /dev/null -w '%{http_code}\n' https://shops.guildstreet.site/ | sort | uniq -c
   ```

   - `status` says that saving is open and 0 shops are online.
   - `open`, this once, writes the list of shops for the first time. Until it is there, every visit to
     an address nobody has costs one of Blob's 10,000 reads; with it, about none.
   - The 320 requests show the firewall at work: about 300 answers of `404`, the rest `403`. It
     counts per region and minute, so a run across the turn of a minute can be all `404`: run it once
     more. All `404` twice means the rule is not live: go back to step 4.

6. The wildcard, with every existing address written down before and compared after:

   ```shell
   vercel dns ls guildstreet.site        # any other name in use? Then look at it by hand too
   node services/shops/scripts/check-live.mjs hosts ~/hosts-before.json
   vercel domains add '*.guildstreet.site' guildstreet-shops
   node services/shops/scripts/check-live.mjs hosts ~/hosts-before.json    # now, and again ten minutes later
   ```

   The script opens the desk, the four members, the two sellers and the arbiter
   (`shared/site-addresses.json`) and compares the status, the page, its policy **and the
   certificate**. If anything differs, take the wildcard off at once, as below. (Only a new
   certificate for the same names can be a renewal; the script says so.)

   The desk's hosts are explicit names on other projects, and the arbiter an explicit CNAME; DNS
   gives an explicit name before a wildcard (RFC 4592). Vercel's documents do not say how a wildcard
   on one project lives beside explicit names on others, nor that Hobby has or lacks it, and their own
   example has the wildcard and the domain itself on one project, which here is the desk's. A
   wildcard's certificate needs the domain on Vercel's nameservers, where this one is. If the wildcard
   is refused, use the second address form (`../README.md`, "The two address forms").

7. A test shop, before anyone can press the button. First the certificate, which costs nothing to ask:

   ```shell
   curl -sI https://nobodyhere.guildstreet.site/ | head -1     # until it says 404, without a certificate error
   node services/shops/scripts/check-live.mjs shop
   ```

   It puts a shop online as the desk would, opens its own `https` address, takes it offline and
   measures how long it still shows. **If the address does not open, stop: do not deploy the desk.**
   Every line must begin with `OK`. Each run is one of the network's three new shops of the day (UTC),
   also a run that fails: a `429 network` is that limit, not a fault of the service, and the next run
   needs another network, such as a phone's.

8. Deploy the desk, from a production build as always.

### To take the wildcard off again

Only the project lets go of it; the domain stays the team's.

- In the dashboard: the project `guildstreet-shops`, Settings, Domains, **Edit** at
  `*.guildstreet.site`, **Remove**, and confirm that it is removed from the project.
- Or, documented as
  [Remove a domain from a project](https://vercel.com/docs/rest-api/projects/remove-a-domain-from-a-project):

  ```shell
  vercel api "/v9/projects/guildstreet-shops/domains/*.guildstreet.site" -X DELETE
  ```

  It asks first. With more than one team, add `--scope <your-team>`.

Then look: `vercel api /v9/projects/guildstreet-shops/domains` no longer lists it, `vercel domains ls`
still lists `guildstreet.site`, and `check-live.mjs hosts ~/hosts-before.json` finds every address as it was.
`shops.guildstreet.site` comes off the same way.

The documents advise adding a domain to the Public Suffix List when others run code under it, because
such a page can set cookies for its neighbours. No shop's page runs a script of its maker's, and
Guild Street sets no cookies, so this is not needed; it would be the day either changes.

To undo all of it: deploy the desk's last version again, or `operator.mjs close`. The shops can stay.

## What to look at first in production

What only the public service can show, most important first. The first three are what
`check-live.mjs` asks.

1. **How long a page taken offline really stays** (`check-live.mjs shop`). The page says up to 5
   minutes; the sum of every wait is 4 minutes 20, and the CDN should drop the page at once when told
   (`dangerouslyDeleteByTag`). More than 300 seconds: `operator.mjs close`, and correct
   `OFFLINE_MINUTES` before it is opened again.
2. **`HEAD`, then `GET` of the same file** (`check-live.mjs shop`): a kept answer without a body must
   never be given for the page.
3. **`x-real-ip` is the visitor's** (`check-live.mjs networks`). Vercel writes it itself over whatever
   was sent, so a fourth new shop of a day is refused also when it claims another network; and from
   a phone without Wi-Fi a shop can still be put online. This uses up the network's three new shops of
   the day, so run it last, after the button has been pressed on the live desk.
4. That a rewrite to the function keeps the address the visitor asked for in `request.url`, and the
   shop's host in `Host`; that a file of `public/` comes before the rewrites on every shop's host, with
   `vercel.json`'s headers; and that the function's own headers are left as they are. A test shop
   that passes shows most of it.
5. That Blob's conditional write takes the ETag as it was read, and says "already exists" for a file
   that is there. A failure shows as `store` or `again` when a shop is saved.
6. That the daily call comes, with its secret: a line `GET sweep 200` in the project's logs the next
   day.
7. What Blob really counts: `status` says what the service counted, the dashboard what Vercel did.
