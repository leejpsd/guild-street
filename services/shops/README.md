# The shops visitors put online

A visitor who opened a shop on Guild Street presses "Put it online" and gets a page of their own at
`<name>.guildstreet.site`, with its agent. This service takes the shop's **data**, checks it, keeps
it as one JSON file, and serves the shop's complete site from the member generator's own code. It
never takes a file, a page or a script from anyone. Node 22, no framework.

It runs apart from everything else: its own Vercel project and store in production
(`deploy/README.md`), so a fault or a full store here does not touch the desk, the members' sites,
Tally House or the model relay. The desk's side is `sites/desk/js/online-shop.js` and
`online-panel.js` (`sites/desk/README.md`, "Put your shop online").

## Run it here

```shell
node services/shops/server.mjs                 # http://127.0.0.1:8095/<name>/, kept in services/shops/data/
node --test "services/shops/tests/*.test.mjs"
```

Only pages of the desk's own address may save (`http://127.0.0.1:8080/` after a local build), so run
`npm run serve:desk` beside it.

## What is where

| File | What it does |
| --- | --- |
| `src/input.mjs` | Checks what a browser sent. The generator's rules, then the form's own code makes the shop again and any difference refuses it. |
| `sites/desk/js/kept-names.js` | The names no shop may take: one list, which the desk reads too, so it never offers one. `src/names.mjs` is the service's way to it. |
| `src/register.mjs` | One small file: who has which name until when, and the counts the limits need. |
| `src/shops.mjs` | Saving, taking offline, showing, clearing what is over, the operator's orders. |
| `src/pages.mjs` | The shop's site and its headers, from the member template. |
| `src/handler.mjs` | All of it over HTTP, from a web `Request` to a `Response`. |
| `src/limits.mjs` | Every limit, in one place. |
| `src/folder-store.mjs`, `deploy/blob-store.mjs` | The store: a folder here and in the tests, Vercel Blob in production. |
| `scripts/operator.mjs` | The operator's command. |
| `scripts/check-live.mjs` | What only the public service can show, asked of it and measured (`deploy/README.md`). |
| `deploy/` | The Vercel project, and the steps that put it online. No script in it creates anything by itself. |

## What keeps it safe

- **Data only.** Known fields, the generator's ranges and lengths, https links up to 500 characters,
  16 KB in all. What is kept is what this code made, not what was sent.
- **Nothing invisible in a text.** Control, direction and zero-width marks, soft hyphens, fillers and
  tag characters are refused, and a text with nothing to see in it; a joiner or a variation selector
  is taken only where an emoji or its script needs it. The form refuses the same, on the field, with
  the same code (`ShopData.offline()`), so a maker does not meet it first here.
- **No script from data.** Every value is escaped by the template's own code; the pages have the
  member sites' policy, `script-src 'self'`, and no inline script.
- **The right to change a shop** is a random token its maker's browser keeps. The service keeps its
  SHA-256. There is no account and no way to get a lost token back.
- **Writes come from the desk's origin only**, exactly. No cookies.
- **A name gives nothing.** The relay, Tally House's settle window, the desk's peers and the bridges
  go by exact origins, and no shop's is among them (`tests/trust.test.mjs`).
- **Every page says** that a visitor made it and that Guild Street has not checked who they are,
  with a link to report it as an issue on the public repository. `noindex, nofollow` on everything.
- **Limits** (`src/limits.mjs`): 200 shops at once; 3 new shops and 20 saves a day from one network
  (an IPv4 address or an IPv6 /64); 60 saves a day and 1,900 writes in 31 days from everyone. They
  are held in the register, which every save writes anyway, so they cost no operation of their own.
  Whoever is refused costs none either.
- **Nothing typed is logged**, and no address: a line has the method, the kind of request, the
  status and the time. A network is a hash made with a secret and the day, dropped the day after.

A shop goes offline 60 days after its last save (`KEEP_DAYS` in `sites/desk/js/shop-address.js`). From
then on nobody can open it; its file is removed by the next save of anyone's or by the daily call to
`/v1/sweep`, usually within a day (Vercel's daily call can be missed; the next one then does it). A
shop its maker takes offline is removed at once. A name that is free again is free for anyone at
once.

A name that is taken is refused, and the desk fills in the shop's own handle, which ends in four
characters of its own. Look-alikes within a to z and 0 to 9 ("rnina" for "mina") are not looked for;
the line on every page is there for them, and the operator's command.

## The operator

```shell
SHOPS_OPERATOR_TOKEN=… node services/shops/scripts/operator.mjs status --service https://shops.guildstreet.site/
SHOPS_OPERATOR_TOKEN=… node services/shops/scripts/operator.mjs delete <name> --service https://shops.guildstreet.site/
SHOPS_OPERATOR_TOKEN=… node services/shops/scripts/operator.mjs close --service https://shops.guildstreet.site/
```

`delete` takes one shop offline, removes what was kept of it, and keeps its name from being taken for
60 days. `close` stops every save; what is online stays, and its makers can still take it offline;
`open` undoes it.

## The two address forms

`shared/site-addresses.json`, `shops.address`, is the one place that says where a shop is. Change it,
run `npm run build`, deploy both sides; no code changes.

- `https://{name}.guildstreet.site/`, a host for every shop. The default. Each shop is an origin of
  its own, as a member's site is.
- `https://shops.guildstreet.site/{name}/`, a folder of one host. The fallback, if Vercel does not
  give this plan a wildcard domain. **All shops then share one origin.** So a visitor's AI key and
  chats, which the browser keeps per origin, are one set for every shop, and another site that
  approves one shop's bridge has approved the origin of all. That is acceptable only because no
  shop can run a script of its own: every page's code is Guild Street's. A shop's `.well-known`
  files are then in its folder and not at the host's root, where a checker that takes only a host
  looks for them.

Shops move between the two only by being saved again: an address given out in one form does not
answer in the other.
