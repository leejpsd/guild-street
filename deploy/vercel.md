# The seven static sites on Vercel

Guild Street's static sites each go to their own Vercel project (Hobby plan), each on its
own origin under `guildstreet.site`. The arbiter is not here: it runs on Fly.io and serves
its own site (`deploy/README.md`).

| Project | Folder | Domain | `vercel.json` comes from |
| --- | --- | --- | --- |
| `guildstreet-desk` | `sites/desk` | `guildstreet.site` | `sites/desk/vercel.json` (written by hand) |
| `guildstreet-mina` | `sites/members/mina` | `mina.guildstreet.site` | `members/template/vercel.json`, through `tools/gen-member.mjs` |
| `guildstreet-tomas` | `sites/members/tomas` | `tomas.guildstreet.site` | the same template |
| `guildstreet-aiko` | `sites/members/aiko` | `aiko.guildstreet.site` | the same template |
| `guildstreet-jp` | `sites/members/jp` | `jp.guildstreet.site` | the same template |
| `guildstreet-harbor-inn` | `sites/arbiter-sellers/harbor-inn` | `harbor-inn.guildstreet.site` | `tools/gen-arbiter-site.mjs` |
| `guildstreet-lantern-walks` | `sites/arbiter-sellers/lantern-walks` | `lantern-walks.guildstreet.site` | `tools/gen-arbiter-site.mjs` |

The domains are the production addresses in `shared/site-addresses.json`. The project
names are only names: change them here and in the commands below together if you like.

## What each `vercel.json` sends

The headers `tools/agentify/references/bundle_and_hosting.md` ("Static hosting") asks for:

- `Access-Control-Allow-Origin: *` and `Content-Type: application/json; charset=utf-8` on
  the public bundle files: `agent-manifest.json`, the network file
  (`guild_desk.network.json`, `<handle>_agent.network.json`), `links.json`,
  `agent-mcp.json`, `.well-known/nsdeploy.json` and `.well-known/nsdeploy-agent.json`.
  Other agent sites and `check_partner.mjs` read them from their own origin. A member site
  also shares `member.json` and `sealed-terms.json`, and a sample seller `offer.json` and
  `sealed-terms.json`: public files, which any page may read.
- The same two headers on the desk's `.well-known/ai-catalog.json`, the AI Catalog of the six
  agent sites (`sites/desk/README.md`, "The AI Catalog"). The specification prefers
  `application/ai-catalog+json` and accepts `application/json`, which is what is sent. Vercel
  uploads `.well-known/` like any other folder, so the file needs no ignore rule.
- `runtime/sandbox-worker.js` with
  `Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'`.
- Every other file with the page policy (rule `/((?!runtime/sandbox-worker).*)` on the desk
  and the members, `/(.*)` on the two sellers). Its one source is
  `services/arbiter/src/page-policy.mjs`; `services/arbiter/tests/page-policy.test.mjs` fails
  when a `vercel.json`, the members' page or the desk's `my-shop-sw.js` carries another text.
  - The desk and the members: only the site's own script files run (`script-src 'self'`, no
    inline script, no `eval`). The visitor's chosen AI provider stays reachable
    (`connect-src 'self' https:` and the visitor's own computer), and the desk may frame
    other sites' bridges (`frame-src 'self' https:`); a member frames nothing.
  - The two sellers: no script at all (`script-src 'none'`).
  - Styles keep `'unsafe-inline'`: the agentify runtime's interface writes its own.
  - A preview deployment's Vercel toolbar is blocked by this policy. Production has none.
- Nothing that blocks framing, so other sites can load `bridge/action-bridge.html` in a
  hidden frame. Vercel sends no `X-Frame-Options` by default; no file adds one, and the page
  policy names no `frame-ancestors`.
- `node deploy/check-production.mjs` reads these headers from the deployed sites and fails
  when one differs from `page-policy.mjs`.
- `Cache-Control: public, max-age=0, must-revalidate` on everything, so a new deploy shows
  at once, and `X-Content-Type-Options: nosniff`.

The member and seller files are generated: change the template or the generator and run
`npm run build`, never the copies. `services/arbiter/tests/deploy.test.mjs` checks all
seven.

## First deploy: create, link, deploy, add the domain

Run from the repository root after the production build (`deploy/README.md`, step 3), with
`vercel login` done once. Paste the whole block:

```shell
while read -r project folder host; do
  vercel project create "$project" < /dev/null
  vercel link --yes --project "$project" --cwd "$folder" < /dev/null
  vercel deploy --prod --yes --cwd "$folder" < /dev/null
  vercel domains add "$host" "$project" < /dev/null
done <<'SITES'
guildstreet-desk sites/desk guildstreet.site
guildstreet-mina sites/members/mina mina.guildstreet.site
guildstreet-tomas sites/members/tomas tomas.guildstreet.site
guildstreet-aiko sites/members/aiko aiko.guildstreet.site
guildstreet-jp sites/members/jp jp.guildstreet.site
guildstreet-harbor-inn sites/arbiter-sellers/harbor-inn harbor-inn.guildstreet.site
guildstreet-lantern-walks sites/arbiter-sellers/lantern-walks lantern-walks.guildstreet.site
SITES
```

- `vercel project create <name>` creates the project; on a second run it says the project
  exists, which is fine.
- Every `vercel` command reads its input from `/dev/null`, not from the list of sites: a
  command that stops to ask something cannot swallow the next lines and silently skip
  those sites. It fails with a message instead. The usual cause is an account in more than
  one team, since `--yes` does not pick a team: add `--scope <your-team>` to each `vercel`
  command in the block and paste it again.
- `vercel link` writes a `.vercel/` folder inside each site folder. The root `.gitignore`
  already ignores `.vercel/`, and `tools/gen-member.mjs` leaves dot folders alone, so a
  rebuild keeps the links. If your Vercel CLI has no `--project` option for `link`, run
  `vercel link --cwd <folder>` and answer its questions (link to the existing project of
  that name).
- Each folder is a plain static site: no `package.json`, no build step. If Vercel asks for
  a framework, it is "Other", with no build command and the folder itself as the output.
- With the domain bought on Vercel, Vercel's own DNS answers for `guildstreet.site` and
  `vercel domains add` is enough. With DNS elsewhere, `vercel domains inspect <host>`
  prints the record to add (a CNAME for a subdomain, an A record for the apex).

## Later deploys

After a production build, deploy every folder again (the links are kept):

```shell
for folder in sites/desk sites/members/mina sites/members/tomas sites/members/aiko sites/members/jp sites/arbiter-sellers/harbor-inn sites/arbiter-sellers/lantern-walks; do
  vercel deploy --prod --yes --cwd "$folder"
done
```

Each project's Git integration stays off: the sites are deployed from this machine after
a production build, because the repository's committed state holds the local addresses.
