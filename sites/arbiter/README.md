# Guild Street Arbiter: the agentic site

The arbiter as a public service (`planning/arbiter-service-design.md`, sections 3 to 5 and
8): a landing page with "Try it", an agent network of one agent that other sites call as a
partner, the arbiter's own settle window where a visitor types their limits, a seal tool for
sellers, and a copyable page-code buyer. The HTTP API itself is `services/arbiter/`
(`POST /deal`, `/quote`, `/check-seller`); this site calls it.

Built with the agentify skill (`tools/agentify/SKILL.md`). `runtime/` is a copy of
`tools/agentify/runtime/` with the shared runtime fixes laid on; this site changes nothing more
in it.

## Run it locally

From the repository root, each in its own terminal:

```shell
npm run keys:arbiter       # once, on a new checkout: development keys
npm run build              # writes the generated files below, seals the sample sellers
npm run serve:arbiter      # the API and this site, http://127.0.0.1:8090, allowed to read this machine's sites
npm run serve:arbiter-site # this site on its own origin too, http://localhost:8091
npm run serve:harbor       # http://127.0.0.1:8092
npm run serve:lantern      # http://[::1]:8093
```

The arbiter's server serves this site on its own origin, as in production
(`services/arbiter/README.md`, "One origin"): open http://127.0.0.1:8090/. The pages then
call the API on that origin. The addresses the build writes are those of `arbiterService`
and `arbiter` in `shared/site-addresses.json`, where the local site is
http://localhost:8091/, a second origin, as another team's static host would be: open it
to try the two-origin path, where the pages call the API at http://127.0.0.1:8090/. Links
to "this site" in the pages and the network URL name the 8091 address. "Try it" works
without a key on either: it settles the worked example (design 2.8) from the page's own
code. The site and the sellers are on different host names.

Tests (no server needed; they run the real server code in memory):

```shell
node --test "sites/arbiter/tests/*.test.mjs"
node tools/gen-arbiter-site.mjs --check
node tools/agentify/scripts/check_partner.mjs http://localhost:8091/guild_arbiter   # with the site served
```

To try the assistant with your own key, open AI model settings. On `localhost`,
`127.0.0.1` and `[::1]` the runtime also keeps saved keys in a cookie any local site can
read, so use a key with a low spending limit; afterwards select **Delete setup** under
**Advanced settings (optional)**, then close the tab. The assistant sends your messages, and
the facts it reads, to the LLM provider you choose. It never takes a budget.

The assistant on the page is the talk, the settings and the developer switch, as in the
members' shops: the runtime's own title ("Guild Street Arbiter"), its key badge, its list of
website actions and its list of agents are off (`styles.css`, under "What a visitor uses"),
since the heading already names the house and the line under it says whether a key is needed.
**Developer** still opens the trace.

## Files

| Path | What it is |
| --- | --- |
| `index.html` | Tally House, the visitor's page. Its first screen is one table: the sellers' letter and the buyer's, what Tally House does with them in two short sentences, "Try it" between them, and the scale a price is worked out on. The price comes to hang where the button was and the sentence that explains it where the two stood, so the page does not scroll. Under the table: the signed sheet, the visitor's own limits and the sellers' public prices (`#try-inputs`), all after the first settlement; then where to check a receipt, the assistant, folded (`#assistant-fold`), and the way back to the street. |
| `developers.html` | "For developers": everything another site or its agent needs (design 8.1) - the rules, what each side can learn, selling through it, the snippets, checking a receipt, the comparison, limits and trust. Each heading is a link to itself. |
| `js/old-places.js` | The two were one page until 12/25. A plain script, first in `index.html`: an address that names a place that moved (`#learn`, `#sell`, `#trust` and the rest) opens `developers.html` at it, in place of this page. `#try` and `#assistant` stayed. A place added to or taken from the developers' page goes into its list (`tests/old-places.test.mjs`). |
| `styles.css` | Both pages and the seal tool. |
| `js/landing.js` | The visitor's page: "Try it". One press is one settlement: "Try it" and "Settle again" are held until the table stands still and the sheet is shown. After the first one the budget's gold counter can be dragged (`#budget-slide`, a range input in whole euros from 25% off to the public price). Dragging and the arrow keys only set the budget, here and in the form: Tally House is asked once, when the counter is let go, or on Enter or the button. The discount itself still comes in the rule's 2.5% steps. **Private**: holds the try-it limits. |
| `js/counting-board.js` | The scale under the letters: 11 columns from 25% (the sellers' side) to 0% (the buyer's), as wide as the window takes. The brass counter goes to what the budget needs as soon as a settlement is asked for, the wax is laid on the band the answer tells of the sellers' limit, and the pewter counter goes to the price. It draws positions, never prices, and is laid out again when the window's width changes. |
| `js/price-line.js` | The string from one letter to the other and the slip with the price on it. **Private**: only `js/landing.js` uses it. |
| `js/letters.js`, `art/coil.png`, `art/field-private.png` | Generated: the street's own picture of a settlement (`sites/desk/js/letters.js`, `sites/desk/assets/qb/deal/coil.png`) and its frame round a private field (`sites/desk/assets/qb/field-private.png`), so the letters, the string and the slip are drawn the same here as there, and what the visitor types in private looks the same on both. The generator changes the two lines that name the desk, and fails if they are no longer there. |
| `js/developers.js` | The developers' page: fills in addresses, keys and limits from `js/arbiter-config.js`, the snippets, and "Check my folder". |
| `js/early-press.js` | A plain script, before anything a visitor can press on either page, and the same file as `members/template/early-press.js`: "Check my folder" or "Try it" pressed before the page's own code has loaded is held, the page says it is still loading, and that code acts on it once. The browser never sends a form of these pages (it would reload it with the field in its address); without scripts the forms, `method="dialog"`, do nothing. |
| `js/page-place.js` | A plain script after it: a place named in the address (`#learn`), or by a link inside the page, keeps its heading at the window's top while the parts above it are still getting their height (the prices, the frames sized to the pixel grid, the assistant). It lets go for good once the visitor moves the page or presses anything. A page left at its place is held there again after a reload, back or forward; one the visitor had moved is the browser's (this visit's history entry says which: `{moved: true}`). |
| `js/pixel-scale.js` | How the page looks: the art pixel's size, the frames, the planks' lettering. A lettered plank's word is a `::after` of its button, so every such button is `position: relative` (the assistant's Send too: without it the word was drawn far below a blank button). Where an art pixel is one CSS pixel (`data-fine`: a phone whose screen draws one dot for each) that painted hand is 7 pixels high, so there the planks show their own text in Pinboard Eleven. `FirstScreen` keeps the whole counting table in the first screen: on a phone or an upright tablet, and where the table would end below the window's edge, the page gets the class `is-short`, and `styles.css` shows less of the street and the cornice and draws in the space around the table; in a wide window shorter still, `is-shorter` draws it in further and the street gives up as many of its top rows as are missing. A window with room for all of it is unchanged. |
| `fonts/` | Self-hosted, each with its SIL OFL licence beside it: Atkinson Hyperlegible Next for the text, Nunito for the figures (its zero is plain, as on Guild Street's board), and Guild Street's lettering (Pinboard Eleven and Seven, built from `shared/type/` by `npm run build`; sites/desk/README.md, "The lettering") for "What the sellers publish" and "Try it". Those are real text, at 16 and 10 art pixels to the em and no other size; the oak planks keep their painted words. |
| `seal.html`, `js/seal-tool.js` | The seal tool (design 5.2). Seals in the browser; sends nothing. An amount is digits with a dot for cents; one with a comma or a space is refused, never read as another ("68,50" was once 6850). It reads an `offer.json`, or the `member.json` of a Guild Street member or a moved shop (p48, `MemberOffer`): then one lowest hourly rate, at most the public one, and the four terms every member lists, checked by the arbiter's own `private-terms.js` and sealed as a member's `sealed-terms.json`. |
| `js/seal-steps.js` | Takes the visitor to a step of the seal tool that opens. It was a script inside `seal.html`; no page of this site has one now but the example `examples/buyer.html`, which is one file to copy. |
| `guild_arbiter.hocon` | The network: one agent, `arbiter_desk`. Source of `guild_arbiter.network.json`. |
| `agent-manifest.json`, `links.json` | The bundle files. `allowed_peers` is empty and the peer policy closed: this page calls no other site's agents. A seller's site is read by the arbiter's server, never by this page. |
| `site.js`, `site-actions.js` | The template's mount, and the page's three reads (local-only). Until the visitor has a key, the AI model settings are folded: the page is not a form. Send without a key opens them, as the runtime does everywhere. The assistant is folded until a visitor wants it; the address `#assistant` and the return from a model's sign-in open it. |
| `js/arbiter-actions.js` | The reads: `quote_sellers`, `check_seller` (shared too) and `get_arbiter_facts` (page only). |
| `js/api.js` | `fetch` wrappers for the API. |
| `js/registered-origins.js`, `registered-origins.json` | The sites that may open the settle window, read when the bridge loads. |
| `js/settle-form.js` | **Private**: the limits form (budget cap, what the visitor could give). |
| `js/quote-view.js`, `js/term-sheet.js`, `js/dom.js` | The public prices, the receipt check and term sheet, element helpers. A member's own rule that a quote or a receipt gives with a package (`conditions`) is shown with that package, in quotation marks. |
| `bridge/bridge-actions.js` | What other sites' assistants get: the two reads (`"*"`) and `settle_terms` (registered sites). |
| `bridge/settle-window.js` | The settle window, from the skill's `templates/bridge/write-window.js`. |
| `examples/buyer.html`, `examples/verify.js` | Generated: the page-code buyer (design 5.4) and the file it imports. |
| `js/arbiter-config.js` | Generated: the API's and this site's addresses, the pinned keys, the SHA-256 of `verify.js`, the sample sellers, the worked example, the rules' step and limits. |
| `js/verify.js`, `js/keys.js`, `js/sealed-terms.js`, `js/offer-data.js`, `js/private-terms.js`, `js/terms.js` | Generated copies of the server's browser-safe files. |
| `guild_arbiter.network.json`, `agent-mcp.json`, `.well-known/`, `bridge/action-bridge.html`, `bridge/agent-manifest.json` | Written by the agentify build, but for `.well-known/agent-phonebook.json`. |
| `.well-known/agent-phonebook.json` | Tally House's entry for the Agent Phonebook, and nothing else. Written by `tools/gen-directory.mjs` (`tools/site-listings.mjs`). |
| `runtime/` | Copy of `tools/agentify/runtime/` with the shared runtime fixes laid on (`shared/runtime-fixes/`), written by the generator. See "What differs from the design and the skill". |
| `tests/` | Node tests; the `stub_*.mjs` and `scripted_model.mjs` helpers are generated copies of the skill's. |

Every generated file comes from `tools/gen-arbiter-site.mjs`, which also runs the agentify
build on the network. Never edit them: change the source and run `npm run build`.

## Where a private limit goes

1. Another site's assistant calls `website_settle_terms` with the public request only:
   sellers, items, an optional deadline. Its input has no field for money.
2. The visitor clicks the chat's button, and the arbiter's window opens on this site.
3. The window asks the API for public prices (`POST /quote`), then shows them and the
   private form. A request the arbiter cannot settle gets no form: the window says why,
   with a **Close** button, and returns `ok: false` with the same reason when the visitor
   clicks it. A seller whose files cannot be read is told as "The arbiter could not read a
   seller's offer. Nothing was sent." and the host; the low-level error (a refused
   connection, a DNS or TLS failure) goes to the console only.
4. The visitor types the budget cap and what they could give. The window sends one
   request with them, `POST /deal`, with a fresh nonce and `via` (the calling page's origin,
   for the arbiter's log line, `via=<origin>`; the server uses it for nothing else).
5. The window checks the receipt with the signing key pinned at build time, checks issuer,
   format, request and nonce, and shows the term sheet.
6. **Send this result** returns code-written summary lines and the receipt id; **Don't send**
   and **Cancel** return `ok: false` with a reason. A receipt that does not check is never
   returned as a result.

**Time.** The calling runtime waits 3 minutes for the window's answer
(`runtime/action-transport.js`) and closes the window when it comes. The window keeps a
shorter limit, 2 minutes 30 seconds from when it got the request (`SettleWindow.LIMIT_MS`):
then it shows "Time is up" with a **Close** button and returns
`{ok: false, outcome: "timed-out", reason}` on Close or 10 seconds later (`GRACE_MS`), so
the assistant gets the window's own reason, not the runtime's "timed out; outcome unknown".

`tests/arbiter-site.test.mjs` checks this path: one request carries the cap, the result
holds no limit, the summary lines are the receipt's own texts, the window's limit stays
under the runtime's, and a failed quote waits for Close.

## Registered sites: adding a team

A shared write must list exact callers, never `"*"` (`references/linking.md`, "Share
writes"). So `settle_terms` is shared with the sites in `registered-origins.json`:

- `local`: used when the site runs on `localhost`, `127.0.0.1` or `[::1]`: Guild Street's desk
  and member sites, and port 8086 on `127.0.0.1` and `[::1]` for a scratch copy of another
  team's site.
- `production`: used everywhere else: Guild Street's desk and its four member sites at
  their production addresses (`services/arbiter/tests/deploy.test.mjs` keeps them equal to
  `shared/site-addresses.json`), then each team that registers.

To add a team, add its exact origin (scheme, host and port; https, no path) to
`production` and upload this one file. Nothing is rebuilt: the bridge reads the file each
time it loads (`cache: "no-store"`). A file that cannot be read or is not valid shares the
window with nobody; the reads stay shared with every site, and any page can still settle
with `POST /deal` directly. `tests/arbiter-site.test.mjs` refuses `"*"`, paths, http or
loopback in `production`, and public hosts in `local`.

## Network URL and callers

The network URL is the folder of `agent-manifest.json`, then `guild_arbiter`:
http://localhost:8091/guild_arbiter here, `https://arbiter.guildstreet.site/guild_arbiter` in
production (the domain is to be pointed at the host: `deploy/README.md`). Another site that calls it gets the
two reads, and the settle window if it is registered; never the page's own read. Its visitor
sees the consent card, then the chat's button for the window. This site calls no partner's
agents: its server reads the public files of the sellers a request names.

## Hosting

Serve these with `Access-Control-Allow-Origin: *`: `agent-manifest.json`,
`guild_arbiter.network.json`, `links.json`, `agent-mcp.json`, `.well-known/nsdeploy.json`,
`.well-known/nsdeploy-agent.json` and `.well-known/agent-phonebook.json`. Serve `runtime/sandbox-worker.js` with
`Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'`.
Serve every other file with the pages' own policy (`PAGE_POLICY` in
`services/arbiter/src/page-policy.mjs`): only this site's script files run, so no page here has an
inline script but `examples/buyer.html`, whose policy names that script by its hash.
Send no `X-Frame-Options` or `frame-ancestors` for `bridge/`. `registered-origins.json` needs
no CORS header (the bridge reads it on its own origin) and must not be cached for long.
`serve_site.mjs` does this locally but for the pages' policy, and the arbiter's own server does
all of it: it serves this folder on the API's origin, in production too
(`services/arbiter/src/static-site.mjs`;
`registered-origins.json` with `Cache-Control: no-store`). Use HTTPS in production. The
deploy steps are in `deploy/README.md`: the server and this folder go to Fly.io as one
image (`deploy/fly/`), built after `GUILD_USE=production npm run build`.

## What differs from the design and the skill

- `settle_terms` lists the registered sites from `registered-origins.json`, not `"*"`
  (decided against design section 10). The template's
  `testSharedWritesListExactCallers` is replaced by
  `testSharedWriteListsRegisteredSites` in `tests/agentified.test.mjs`.
- The page registers a fourth read, `get_arbiter_facts` (the sample sellers' addresses and
  item ids, and the site's links), so its own assistant can quote the worked example. The
  bridge shares only the three actions of design 4.4.
- No `links.json` slot or partner: this page calls no other site's agents.
- The runtime carries upstream PRs #293 and #175 (2026-12-22): in `runtime/engine.js`, an
  unknown answer from the consent hook is a decline, and an address supplied for a link must
  pass the published peer policy before that site is contacted. Neither comes up on this page,
  which calls no other site. `tests/peer-policy.test.mjs` fails without them.
- The runtime carries upstream PR #213 (`be495ff2`, 2026-12-14), which came after the
  vendored copy: `runtime/llm.js` and `runtime/provider-http-error.js` remove the visitor's
  key from a provider's error reply, so a provider that repeats the key does not put it in
  the chat or in `agent-trace.json`. The generator takes both files from
  `shared/runtime-fixes/` (`tools/runtime-fixes.mjs`); each is marked on its first line.
  `tests/key-leak.test.mjs` fails without the fix. `llm.js` also has Guild Street's own
  change for its model relay's refusals (`shared/runtime-fixes/README.md`), which this site,
  on the visitor's own key, never meets.
- The runtime carries fixes of Guild Street's own in `runtime/runner.js` and `runtime/ui.js`
  (`shared/runtime-fixes/`): a visitor's message whose agent uses up its steps, or whose model
  sends back an empty answer, ends in a sentence that says which, instead of nothing, and the
  chat shows the reason of any failed turn in a notice of its own shape, not in the bubble
  answers come in.
  `tests/steps-used-up.test.mjs` fails without it. `ui.js` also rests the chat's log where an
  answer starts, not at its end.
- One origin in production: the arbiter's Node server serves this site (design 10, item 2,
  with the headers of `bundle_and_hosting.md`). Locally it also runs on its own origin, and
  the window then posts to the API across origins (CORS `*`, no cookies).
