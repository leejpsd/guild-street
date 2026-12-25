# {{name}}: member site

{{name}}'s own agentic website: a profile page and the agent network `{{networkName}}`,
which other agent sites, such as Guild Street's main site, can run in their own visitor's
browser.{{sampleReadmeLine}}

This folder is generated. `tools/gen-member.mjs` writes it from `members/data/{{handle}}.json`
and `members/template/`, and `package-kinds.js` comes from Guild Street's shared table,
`shared/package-kinds.json`. Do not edit it: change the data file, the template or the
shared table, then run `npm run build` from the repository root (`npm run check` checks
without writing).

## Run it

From the repository root:

```shell
node tools/agentify/scripts/serve_site.mjs sites/members/{{handle}} --port <port> --open-as <host>
```

Open the address it prints. Use the local server, not `index.html` from disk: browsers do
not run JavaScript modules from `file://` pages. Linked sites on this machine are best given
different host names (`127.0.0.1`, `localhost` or `[::1]`), or the runtime's key cookie
reaches the other site; only those three work over plain http. Guild's own sites share them
out as `members/README.md` ("Where members live") says. For `[::1]`, bind the server there
with `--host ::1` instead of `--open-as`.

To try the agent, ask it, for example, "{{firstSampleQuery}}" With no key, the chat runs on
Guild Street's model relay (`llm_router.base_url` in `agent-manifest.json`,
`publisher_funded: true`; `services/arbiter/README.md`, "Paying for visitors' model
calls"): Guild Street pays, up to a daily limit, the relay passes your messages and the
page data the agent reads to its AI provider, or to a second one, when one is set and the
first does not answer, and stores neither, and the first line of
**⚙ AI model settings** says "paid for by this site, no key needed". Locally the relay
needs the arbiter running (`npm run serve:arbiter`) with a provider key; without one it
answers that it is not set up. The note above the chat (`#ai-note`) says which it is now:
the page reads the relay's `GET /models` as Guild Street's desk does, and says "Guild Street
pays for this demo's AI, up to a daily limit. …" while it is on, and "No AI
model is available from Guild Street right now: its free AI is off. …" while it is off, the
same first sentences as the desk (`RELAY_NOTES` in `site.js`). To use your own account
instead, open **⚙ AI model
settings** and select **Connect with Otari** or add your own key: the chat then goes to
`byok_router`, and your key never goes to the relay. On `localhost`, `127.0.0.1` and
`[::1]` the runtime also keeps the key in a cookie that other local sites can read, so use a
key with a low spending limit. Afterwards, select **Delete setup** and close the tab: the
tab keeps using the key until it is closed.

The quote form works without the agent. It calls the same function as the agent's
`quote_work` action. Pick a kind of work and a size: the form shows {{shortName}}'s own hours
for each size, and the quote uses them. Hours typed in the form replace the size's hours.
Leave the deadline empty to get the earliest finish. "Start no earlier than" (optional) is
the `notBefore` date: for work that follows another package, {{shortName}} starts on the
first working day on or after it.

## The agent

- Network URL: the folder that holds `agent-manifest.json`, then `{{networkName}}`, such
  as `http://localhost:8081/{{networkName}}` when served there.
- One agent, `{{frontAgent}}`, with three reads, all `read` effect. They change nothing and
  run the rules in `member-rules.js`:
  - `get_profile`: roles, skills, languages, the public rate and rush surcharge, the
    minimum hours, each kind of work with {{shortName}}'s own hours for each size
    (`small`, `standard`, `large`) and `startsAfter` (the kinds of work it starts after,
    such as `["design"]`, or `[]`), the working rules, portfolio links and today's date.
  - `get_availability`: when {{shortName}} can start, and with `hours`, the earliest finish.
  - `quote_work`: takes `packageId`, then exactly one of `size` or `hours`, and optionally
    a `deadline` and a `notBefore` (`YYYY-MM-DD`). `notBefore` is for a package that
    follows another one in the same request: the work cannot start before it, and each
    quote gives `nextStart`, the day after its earliest finish, to use for the next
    package only (it says so in `use`): this work itself starts on `start`. With `size` it uses {{shortName}}'s own hours for that kind
    and size. With no deadline it gives the earliest finish, with no rush. The result says
    how many hours it used and where they came from (`hours`, `size`, `hoursFrom`). The
    deadline's description lists ready-made dates from today; the agent takes a date from
    the request or that list and never works one out. Shared with another site, it also
    takes an optional `label`, the package's label from the request, for that site's own
    code: when one of {{shortName}}'s `labelRules` (`members/README.md`) covers the kind and a
    word of the label, the quote is refused with `field: "label"` and the working rule as
    written in `rule` and in the reason. When the package has a `language` (copy or a translation
    done in one language only) and the label does not name it, the quote gives it back as
    `language`. The agent leaves the label out, and judges the working rules itself.
- A request from Guild Street's desk names a kind, a size and a due date, such as "Can you
  take a standard design package (Landing page design) due 2026-12-15?", or several
  packages in one sentence (`docs/08-member-reply-protocol.md`). The agent answers it in two
  model calls: one reply with `website_get_profile` and `website_quote_work`, then the
  answer. The answer starts with three lines, `TAKES:`, `DECLINES:` and `CONDITIONS:`, then
  at most three short sentences. `TAKES:` and `DECLINES:` name each kind by its kind word
  only, such as `copy`, never its size or label. The agent reads each package's label
  against {{shortName}}'s working rules itself; no quote tells it the outcome. A package a
  working rule excludes, or whose quote has `ok: false`, is declined, and the agent quotes the rule word for word, in quotation marks, as {{shortName}} wrote it. The desk names only the packages {{shortName}} is asked about, so the agent takes it that
  others have the rest of the job, and names it only in a rule that sets a term, such as when work starts. A quote with `feasible: false` (the deadline is in the way) is
  not a refusal: the package is taken, with the condition that the deadline moves to the
  quote's earliest finish date. A quote with `ok: false` is a refusal. Packages the agent takes run one after another: each later one is quoted
  again with `notBefore`, which takes one more model call for each. A visitor's own question
  on this page ("What do you charge?", or "Can you take a logo job?") is not in that form
  and gets an ordinary answer, with no three lines.
- `bridge/bridge-actions.js` shares the three reads with every site (`callerOrigins: ["*"]`),
  `quote_work` with its `label` for the calling site's code: they return only what this page
  shows. A calling site's agent runs this network on its
  own visitor's key and gets exactly these reads. Each runs here, in a hidden frame on this
  site's origin.
- The network calls no other site: `allowed_peers` is empty and the peer policy is closed.

## Files

| Path | What it is |
| --- | --- |
| `index.html`, `styles.css`, `assistant.css` | The page and its styles. The room (`<main data-room>`) goes with the kinds of work: `studio`, `build`, `words` or `workshop`. In each, the place to ask the agent comes straight after the headline, inside a phone's first window |
| `fonts/` | Guild Street's lettering, on the quote form's button: two pixel fonts, each inside a style sheet, with its SIL OFL licence beside it. Built from `shared/type/` by `npm run build` |
| `page.js` | The page's script: start date, addresses and the quote form, and the sign over the door, which shows the whole address this site is served from, on more than one line where a phone has no room for it on one |
| `early-press.js` | A plain script, first in the page: "Get a quote" pressed before `page.js` has loaded is never sent by the browser (which would reload the page with the form in its address); the page says it is still loading and answers once it can. The form is `method="dialog"`, so without scripts it does nothing |
| `member-data.js` | `{{handle}}`'s public data, copied from `members/data/{{handle}}.json` |
| `member.json` | The same public data as plain JSON, for servers such as Guild Street's arbiter, which reads it to work out quotes |
| `street.png`, `street-phone.png` | Only for a member with a house on Guild Street: the street seen from this member's door, on the wide street and on a phone's, drawn by the street's own code when the site was made (the page opens with it) |
| `walk-in.js` | Only for a member with a house on Guild Street: a visitor who pressed the house there gets the page at its door, up close, and it settles from there. It reads the mark the street puts on the address, takes it off, and keeps nothing |
| `sealed-terms.json` | Only when the member has private terms: those terms, sealed to the arbiter's public key and bound to this member and this `member.json`. Only the arbiter that holds the matching private key can open it. The format is in `services/arbiter/README.md` |
| `member-rules.js` | The rules: profile, availability and quotes by size or hours, with `notBefore`. No DOM |
| `package-kinds.js` | Guild Street's package kinds and sizes, generated from `shared/package-kinds.json` |
| `member-actions.js` | The three reads, shared by `site-actions.js` and the bridge |
| `site-actions.js` | Registers the reads for this page's agent |
| `site.js` | Boots the assistant in the page |
| `{{networkName}}.hocon` | The network's source |
| `{{networkName}}.network.json` | Built from the `.hocon` by the agentify skill's build |
| `agent-manifest.json`, `links.json` | The public bundle files |
| `agent-mcp.json`, `.well-known/` | Discovery files the build writes |
| `bridge/` | The action bridge other agent sites load; `bridge-actions.js` lists the shared reads |
| `vercel.json` | The headers below, for Vercel (`deploy/vercel.md`); other hosts ignore it |
| `runtime/` | The agentify skill's browser runtime, with Guild Street's shared runtime fixes laid on (`shared/runtime-fixes/`): `llm.js` and `provider-http-error.js` carry upstream PR #213, so a provider that repeats the visitor's key in an error reply does not put it in the chat or the trace; `llm.js` also takes a chat reply with a `Guild-Relay-Limit` header from the relay as the refusal it is, never as the agent's answer; `engine.js` carries upstream PRs #293 and #175, so an unknown answer from the consent hook is a decline, and an address supplied for a link must pass the published peer policy before that site is contacted; `runner.js` ends a visitor's message whose agent used up its steps, or whose model sent back an empty answer, with a sentence that says which, instead of nothing; `ui.js` shows that sentence, and the reason of any other failed turn, in a notice of its own shape, not in the bubble answers come in, rests the log where a finished answer starts, not at its end, and keeps the chat box's hint while an agent works short enough for a narrow box; `turn-status.js` says who is working by the name `site.js` gives (`AGENT_NAMES`), not by the agent's id. Each fixed file is marked on its first line |
| `tests/` | Node tests |

## Test

From the repository root:

```shell
npm run check
node --test "sites/members/{{handle}}/tests/*.test.mjs"
```

`tests/key-leak.test.mjs` runs the runtime's model client against a stand-in provider
that repeats a fake key in its error, and fails if the key reaches the chat's message or
the trace. `tests/relay-refusal.test.mjs` fails if the relay's sentence, sent as a chat reply
with `Guild-Relay-Limit`, is taken for the agent's answer. `tests/peer-policy.test.mjs` fails if
this site's published peer policy lets an address through that it does not list, or if anything
but a plain yes opens a call. `tests/steps-used-up.test.mjs` fails if a message that uses up the
agent's steps, or gets an empty answer, ends with nothing in the chat.

`npm run check` checks every generated file, this site's included, and runs the agentify
skill's build check on this network:
`node tools/agentify/scripts/build_network.mjs sites/members/{{handle}}/{{networkName}}.hocon --manifest sites/members/{{handle}}/agent-manifest.json --check`.

## Hosting

Any static host works. Serve `agent-manifest.json`, `{{networkName}}.network.json`,
`links.json`, `agent-mcp.json`, `.well-known/nsdeploy.json` and
`.well-known/nsdeploy-agent.json` with `Access-Control-Allow-Origin: *`. Serve
`runtime/sandbox-worker.js` with
`Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'`.
Do not block framing for `bridge/`. Use HTTPS.

Serve every other file with the page's own `Content-Security-Policy`, the one in the `<meta>`
line near the top of `index.html`: only this site's own script files run, since a visitor who
connects their own AI account has a key in this browser's storage for this address. The page
keeps the policy without the header; the header gives it to `bridge/action-bridge.html` too. It
lets the page call any https address, because the visitor chooses the AI provider, and frame
nothing, because this agent calls no other site. An inline `<script>`, an `on...` attribute or a
script from another host does not run. The policy and the reasons are in
`services/arbiter/src/page-policy.mjs`, and a test keeps every copy the same.

`vercel.json` says all of this for Vercel, where Guild Street hosts this site
(`deploy/vercel.md`).

Serve `member.json` and `sealed-terms.json` as plain files, next to `agent-manifest.json`:
the arbiter reads them from this site's address every time it settles terms, from its own
server, so they need no CORS header (`vercel.json` adds one anyway: they are public, and a
page may read them too). Publish both from the same build: the sealed terms
are bound to this exact `member.json`, and a changed one makes the arbiter refuse them
until they are sealed again.
