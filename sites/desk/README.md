# Guild Street desk (main site)

The Guild Street main site, called the desk. A client describes a project, the desk splits
it into work packages and finds members who take each kind of work. The client ticks up to
four members, under each package they want each one asked about, and approves once; each member's own agent, from that member's own site,
answers which parts it takes, declines or takes on a condition, by applying rules its
owner wrote in plain words. Code checks each answer against the member's own site and
turns the answers that stand into team options. The client chooses one and settles its
terms with Guild Street's arbiter (`services/arbiter/`), which answers with a signed term
sheet the page checks in the browser. It is plain HTML, CSS and JavaScript modules with no
dependencies or build step, built with the agentify skill in `tools/agentify/`.

From the repository root:

```shell
npm run serve:desk      # node tools/agentify/scripts/serve_site.mjs sites/desk --port 8080 --open-as 127.0.0.1
```

Open http://127.0.0.1:8080/. Use the local server, not `file://`: browsers do not run
modules from disk, and the server sends the CORS header that other agent sites need.

The page opens on the street (see "The first screen"); its notice board starts the board.
http://127.0.0.1:8080/#board opens the board directly, and
http://127.0.0.1:8080/?recorded runs the recorded run even when a model is available (see
"The recorded run").

## Try it without the assistant

1. Type a request and a deadline. The deadline can wait until you ask members, and not longer
   (see "No date, no asking" below).
2. Add packages by hand under **1. Scope**: pick a kind and a size (Small, Standard or
   Large), optionally a label, and what it starts after. Saving a kind that is already on
   the board changes it. The form is folded under **Add or change a package**. Each package
   has one **Edit**, which opens the form on it with **Remove this package**. After
   **Edit**, saving changes that package, even with another kind; packages that started
   after it then start after the changed one. Each package shows its size and Guild Street's typical
   range of hours for its kind and size ("Standard · 16–32 hours"); one line under them says that
   these are not quotes. A label is at most 40
   characters and six words, with no digits, currency signs, money words or email
   addresses (see "What a member is sent" below).
3. Press **Find members for each package**, at the end of the Scope step. The board moves
   to **2. Members**, with the people at the top of the window. Each person has one bill, with
   their name, their site's address and a box for each package they could take ("The middle of
   the board", below); the exact sentence the desk would send is in the approval right under the
   bills, for the members ticked (one sentence for every package ticked for that member).
   When nothing is ticked yet, the board ticks one member per package for you, by a fixed
   rule (v3, below: different members where possible, then the lowest total public
   price); on the video's request that is Mina's design, Tomás's build and Aiko's copy and
   translation. Ticking sends nothing.
   The assistant's member search gives it for each card too. A member whose own site would
   refuse the package at its size (their hours for that size are below their minimum) has
   **Not at this size** there, with their own numbers, and no box.
4. Change any tick on the bills, for up to four members. Each box is one package: a
   member found for the design and the build (Tomás) is asked only about the box or
   boxes ticked. The line beside the button names who is asked, and what: **Read what will be
   sent** opens each one's site address and exact sentence, about the ticked packages only. Press
   **Ask N agents**: that click is the approval (see "The round").
5. **Answers** shows a card per member as each answer arrives ("2 of 3 answered. No answer
   from Aiko Tanaka." when one gave none). Each card says "Asking localhost:8081…" until
   its answer is in (see "The board's steps and its waiting states"). **See teams** opens
   **3. Teams** once every member asked has answered or run out of time. **Choose** marks
   one and moves focus to the settle step it opens.
6. **4. Settle the terms** shows the chosen team: your private terms, the request exactly
   as it will go to the arbiter, and **Settle terms**, with a line under it that says what
   is missing while it is off. The answer is a signed term sheet, or "No deal" with the
   arbiter's hints (see "Settling terms"), shown as **5. Agreement**.
7. **What left this browser**, under the board, lists every request the page's own code
   sent on this visit, with exactly what it carried, and says in one line what it does
   not list (see "What left this browser").

The board shows one step at a time, with the step list above it: **Scope**, **Members**,
**Teams**, **Settle**, **Agreement**. **Back** on each step, or a step in the list, goes
back without losing anything (see the next section).

Mina, Tomás and Aiko are sample profiles; JP is Eddy Lee, who made Guild Street (T29). No card marks any of them: the page's foot says it once, with
the facts of the demonstration (see "The one notice").

Asking members needs the assistant loaded: each member's agent runs in this browser, on
the same AI model as the assistant (Guild Street's relay, or your own account; see "The
assistant"). Settling needs the arbiter running (`npm run serve:arbiter`,
`http://127.0.0.1:8090/`) and the members' sites it reads.

## The board's steps and its waiting states

`js/board.js` keeps the step the visitor is on (`App.page.step`) and shows one step at a
time. The step list (`#board-steps`) is five real buttons; the current one has
`aria-current="step"`, steps that cannot open yet are `aria-disabled` (still buttons: pressing one shows why in `#step-reason`), and "Step 2 of 5: Members"
says where the visitor is. Each button carries a short summary from the board ("4
packages", "3 of 3 answered", "1 option"). `renderSteps()` sets `data-step` on `<main
id="desk">`; `styles.css` reads it and shows only that step's panel (`.step-panel`).
Without the page's code every panel shows. The `hidden` attributes the board and the settle
step set are left as they were.

| Step | Opens when | Heading that takes focus |
| --- | --- | --- |
| 1. Scope | always | `#scope-heading` |
| 2. Members | packages are on the board and members were found for them | `#members-heading` |
| 3. Teams | the latest round is done (every member answered or ran out of time) | `#teams-heading` |
| 4. Settle | a team is chosen | `#settle-heading` |
| 5. Agreement | the settle step shows the arbiter's sheet (`setAgreementShown(shown, outcome)`, the one thing the board hears from `js/settle-step.js`: whether a sheet is shown and what it says; the step is named "Agreement", "No deal", "Unverified sheet" or "Not this request" for it) | `#settle-result-title` |

- **Moving.** **Find members for each package** moves to Members; **Ask** keeps the
  visitor there while the answers arrive; **See teams** moves to Teams; **Choose** (the
  page's button or the assistant's `choose_team_option`) moves to Settle; a sheet moves to
  Agreement. Each step has **Back**, and Teams has **Settle with this team** once a team is
  chosen. The Agreement step has its own heading ("5. Tally House's answer"). The page's own buttons put focus on the step's
  heading; the assistant's actions never move focus. A step that closes, such as Members
  once every package is removed, shows the latest open step before it.
- **Nothing is lost going back.** Moving changes nothing on the board: packages, members
  found, ticks, answers, the chosen team and the private terms stay. A change made on an
  earlier step keeps what still holds, as before: ticks a member's site still takes, and a
  round whose teams then say "The board changed after these answers". Coming back to
  Members finds members for any package added since, from the directory (no contact).
- **One red button in a recorded run (12/25).** While a recorded run plays, the board's own step
  buttons are oak planks and "Next step" is the one red one. The dates above Ask are slips, the
  chosen one pinned and ringed.
- **Waiting for the split.** From "Pin it" on, while the guildmaster has the request and no
  package is recorded, the Scope step says "Splitting your request into work packages…" with
  the seconds so far (`App.setReading()`), and the Scope button in the step list says
  "Splitting…". The request is the pinned paper from the first moment, not the form; it says
  no deadline until he has read one out of it. The line goes in the same redraw as the packages
  come in, though the scoper's run goes on for a while: it writes an answer after it recorded
  them, and that is the chat's (`App.packagesCame()`). "No work packages yet…" and "These hours are typical…"
  are not shown. Under 1100px, where his counter is not beside the board, he stands by the
  line. The scoper's own runs show the same line. `site.js` follows the runtime's trace: a
  visitor's `run` span starts and ends his turn (a turn that has not started after 8 seconds
  ends it too), a `tool` span named `scoper` on this site's host starts and ends a split, and
  the end of a turn ends any left open. A turn that recorded nothing leaves "Nothing changed
  on the board: the guildmaster's answer is in the chat."
- **A turn without an answer.** When the model's last message is empty, he uses up his steps, or
  a model call fails, the chat shows a notice ruled off in the ledger's red (`runtime/ui.js`, `.ns-stop`) and
  the board says the reason itself, since on a phone the chat is below the window: "The
  guildmaster's answer came back empty, so no packages were added. Ask again in the chat."
  (`App.endTurn()`, `App.noAnswerText()`; `site.js` `turnEnd()` reads the reason from the end
  of the turn's span). Packages recorded before that stay, with no such line. Nothing is asked
  again by itself: a model call costs whoever pays for it.
- **What he asks back.** A choice in the chat is slips of paper in his ledger, a form has the
  counter's fields and planks (`board-world.css`, `.ns-widget`); the markup is the runtime's.
- **Waiting for members.** Each answer card says "Asking localhost:8081…" (its site's
  address) with the seconds since the visitor approved the round, until the agent answers;
  then "Checking their own site" while the site is read, then the answer. The line above
  the cards says how many answered and how long the page waits for each, from the
  connector's limit: "1 of 3 answered. Each has 90 seconds." Who is still asked, whose site is
  being read and who gave no answer is on their own cards. Once all answered: "3 of 3 answered,
  each from its own site.", about as long, so the cards stay where they are.
  The seconds are real time from the clock, moved on once a second while anything waits
  and stopped when nothing does. There is no progress bar and no estimate. Beside "Asking …"
  they have the room of two digits from the first second, so a card's lines stay as many from
  0 to 99 s.
- **What stays, stays still.** The packages, the request's slips, the answer cards, the members not
  asked and the teams are redrawn through `js/still-list.js`: an item that is in the list already
  stays on the page, and only what differs from its last drawing is changed in it. So one member's
  answer changes one card, and the entrance (`qb-settle`) is for a card that is new. While members
  answer nothing over the cards changes height either: in the line over them only the number
  changes (`App.answersStatus()`); each slip has its second line from the start ("Still asking…",
  then "Mina takes it"; "Nobody took it." only when nobody asked about it can still take it), on one
  line on a phone too, and a slip torn off has the sides and the foot of one that hangs; and what a
  sheet's frame adds after a frame's scripts ran is made good before that frame is drawn
  (`App.travel()`).
- **No answer.** A card whose agent gave no answer, or whose site could not be reached,
  says why in plain words, from what the runtime noted: "Their agent's answer came back empty.",
  "Their agent used up its 12 steps before it could answer.", "Could not reach pia.example: …",
  "No answer from slow.example within 90 seconds." (`js/member-calls.js`, `silence()` and
  `outcome()`). Then the way on that is on the page: "To try again, open “Change who is asked”
  below the answers. Its Ask button asks every ticked member again."
  A retry of one card alone is not offered: a round is one approval and one
  set of calls in `js/member-calls.js`, so asking one member again while keeping the
  others' answers would need a change to the connector.
- **A package no member takes.** Under Members, a package whose kind no member takes says
  "No member takes this yet", why ("No member on Guild Street takes back-end development
  work yet. The members here take …", from the directory) and what to do next, with
  **Change this package** and **Remove it**; one every member refuses at its size says
  "No member takes this at its size". When other packages have members, the visitor can go
  on without it: every team leaves it out, and they confirm that before settling. With no
  package any member takes, the note offers **Change your request** and the approval says
  there is no one to ask yet. After a round, a package nobody was asked about is named so
  ("Nobody was asked about Back-end development (App backend), so settling any team leaves
  it out."), not "Nobody took". Under the team summary, **Next:** says what the visitor can
  do about packages nobody took, with buttons: choose a team and settle without them,
  **Change packages**, **Ask other members** when members who take them were not asked,
  and, with no team at all, **Change your request**.
- **Why a button is off.** **See teams** says why under it while it is off. **Settle
  terms** names what is missing in the line under it, which the button points to with
  `aria-describedby` (see "Settling terms", step 7).

## Where each number comes from

No number a visitor sees is made by a model:

| Number | Source |
| --- | --- |
| Today and the ready-made dates, days left to the deadline | The clock, in `js/board.js` (`App.now()`, `App.dates()`) |
| The seconds on a waiting line ("Asking localhost:8081… 12 s", "Splitting your request into work packages… 7 s") | The clock: real time since the visitor approved the round, or since the guildmaster got the request or the scoper's call started (`Date.now()` in `js/board.js`) |
| "Guild Street waits up to 90 seconds for each" | The connector's time limit, `timeLimitMs` in `js/member-calls.js` (`MemberCalls.TIME_LIMIT_MS`) |
| The counts in the step list ("4 packages", "3 of 3 answered", "1 option") | Code: the board's packages, the round's answers and its team options |
| A package's typical range, such as "16–32 hours" | Guild Street's reference table, `shared/package-kinds.json`, copied to `js/package-kinds.js`. An editorial table, shown as a typical range and never as a quote |
| The deadline | The visitor's own words, read by code (`js/deadline-words.js`; see "A deadline in the visitor's words"), or the date they set on the page; a date the assistant gives counts only when the visitor named that day |
| How many packages there are, in the board's summary and under a reply of the guildmaster's that says another number | Code (`App.summary()`, `site.js` `countChecked()`) |
| A member's price, hours, start and finish date on an answer card | The member's own site: its shared `quote_work`, read by the page's code through the member's bridge (`js/member-round.js`), for that package alone. The card says "Done … at the earliest": in a team the package can start later, after what it waits for, never sooner |
| A team's price, each package's price and dates, the finish date and the days past the deadline | Code (`js/team-options.js`): the member sites' quotes, each package dated by `js/team-schedule.js` (the arbiter's own scheduler, copied) and quoted again with `notBefore` when it waits, added up; the finish date is the latest package's |
| Members and conditions per team | Code: distinct members, and members whose answer has a condition |
| The chart's positions and axis ends | Code: each team's price and finish date against the cheapest, dearest, soonest and latest. An axis whose ends are the same shows the one value; with one team there is no chart |
| The figures in a rejection ("Their agent wrote $300. Their site quoted $360.") | The agent's text, read by code, and the member's quotes |
| Everything on a term sheet: each package's member, start, finish and what it waited for, the requested and agreed deadline, each member's public quote and agreed amount, the totals, the upfront, revisions and portfolio terms, what is not covered, the no-deal hints | The arbiter's signed receipt, word for word (`js/settle-terms.js` `sheet()`; a not-covered sentence only loses its own "Not covered:" start, which the sheet's line already has), checked in the browser with `js/verify-receipt.js`. The page adds no figure; the receipt's `display` texts are shown as they are |
| The budget cap and what the client can give, in the request to the arbiter | The client, in the settle step's private fields. The later-deadline and upfront choices are the arbiter's public steps (7 to 28 days; 25 to 100%) |
| "Not at this size" and its numbers, such as "Takes work of 20 hours or more. Their small design package is 14 hours." | The member's public hours for each kind and size and their minimum hours, from `members/data/<handle>.json` through `js/directory-data.js`; `js/directory.js` applies the same rule as the member's own site |

## Shared and generated files

- `js/package-kinds.js` is generated by `tools/gen-shared.mjs` from
  `shared/package-kinds.json`, the one list of package kinds (`design`, `logo`, `frontend`,
  `backend`, `copy`, `translation`, `illustration`) and sizes (`small`, `standard`,
  `large`), with Guild Street's reference hours for each kind at each size. The member sites
  get the same file. `js/packages.js` reads it and keeps no list of its own.
- `js/directory-data.js` is generated by `tools/gen-directory.mjs` from
  `members/data/*.json` and `shared/site-addresses.json`: each member's name, whether it is a
  sample profile (`sample`, not shown on the cards),
  roles, skills, kinds of work, their own hours for each kind at each size (`hours`), the
  least work they take (`minHours`), and site and network addresses. Each member's own
  site shows all of these too. `js/directory.js` matches members from it and copies no
  member fact.
- `js/team-schedule.js` is generated by `tools/gen-shared.mjs` from
  `services/arbiter/src/schedule.js`: the one function that turns a team's waits into
  start dates. The arbiter dates its signed receipt with the same file, so a team option's
  dates and the receipt's come from the same code (`docs/08-member-reply-protocol.md`,
  section 6). `js/team-options.js` calls it and keeps no scheduler of its own.
  `tests/contract.test.mjs` checks the result: see "Settling terms".
- `js/verify-receipt.js` is generated by `tools/gen-shared.mjs` from
  `services/arbiter/src/verify.js`: the arbiter's own signature check. The settle step
  checks each receipt with it in the browser.
- `js/arbiter-config.js` is generated by `tools/gen-shared.mjs` from `"arbiter"` in
  `shared/site-addresses.json` and from `shared/arbiter-keys.json`: the arbiter's address
  (`ARBITER_URL`, `arbiter.local` or `arbiter.production` as `"use"` picks, the same
  switch as the members' addresses) and its public signing key (`ARBITER_SIGNING_KEYS`,
  pinned at build time). It is the only place the page reads either: the approval shows
  that address, the settle step sends only there, and every receipt is checked with that
  key. To deploy against another arbiter, change `"arbiter"` (or `"use"`) and run
  `npm run build`; new arbiter keys (`npm run keys:arbiter -- --new`) also need a build, and
  `npm run check` fails until then. `tests/arbiter-config.test.mjs` checks the file and
  the `--check`.

- `js/member-rules.js` is generated by `tools/gen-member.mjs` from
  `members/template/member-rules.js`, and `js/member-template.js` from the template's
  `index.html` and `styles.css` (as text): the shop view checks, shows and quotes a shop made
  in this browser with the member template's own rules and page (see "Open a shop").
  `js/member-rules.js` imports this site's own `js/package-kinds.js`, the same table.
- `js/member-data.js` is generated by `tools/gen-member.mjs` from `shared/member-data.mjs`
  (T28, part B; before that the tool imported this site's file): the one place a member data
  file's checks (`validate()`, `problems()`) and the template's values (`values()`,
  `fillFile()`) live. `tools/gen-member.mjs` imports `shared/member-data.mjs` and runs it on
  every member's data file; the shop view runs this copy in the browser, the shared file
  under a "Generated" line. It has no imports (the template's `MemberRules` is passed in), so
  a page and Node can both load it. `npm run check` fails when the copy is out of date. Its
  two arbiter rules (`isMoneyAmount`, `isStartsAfter`) are checked against the arbiter's own,
  and the copy against the shared file, by `tests/shop.test.mjs`.
- `js/shop-site-template.js` is generated by `tools/gen-member.mjs` (`tools/shop-template.mjs`)
  from `members/template/` and the agentify build (T28, part C): the template's files as text,
  and the build's outputs for the template filled with sentinel values, which the page fills
  with a shop's own values (see "Your shop on the board"). The build runs in a temporary folder
  on the runtime the member sites copy; `npm run check` fails when the file is out of date.
- `js/shop-move-template.js` is generated by `tools/gen-member.mjs` (`tools/shop-move-template.mjs`,
  T28 part D): the member runtime's file list (path, size, SHA-256; a file this site's
  `runtime/` serves byte for byte is marked `"from": "desk"`, and a file this site's copy
  changes is given as text), `members/template/vercel.json`, and the agentify template's
  visitor-key `llm_router`. `npm run check` fails when it is out of date, including when this
  site's `runtime/` copy changes. See "Move to my own address".

- `"llm_router"` in `agent-manifest.json` is written by `tools/gen-shared.mjs` from
  `"arbiter"` in `shared/site-addresses.json`: `base_url` is the arbiter's model relay
  (`<arbiter>llm/v1`, `http://127.0.0.1:8090/llm/v1` locally), `publisher_funded: true`,
  and `byok_router` is hosted Otari. The script replaces that one block and keeps the rest
  of the manifest as it is, and `npm run check` fails when the block is out of date. See
  "The assistant".
- `"partner_sites"` in `agent-manifest.json` is written by `tools/gen-directory.mjs` from
  `shared/site-addresses.json` and `members/data/*.json`: the sites this desk works with (every
  member, then Tally House), each with its name, its address for this build's `"use"`, its
  network's name and one sentence on what it does. A sample member's entry carries the
  sentence their own page has. It is a field of our own, for a reader: the runtime, the
  build and the checker read nothing from it.
- `"allowed_peers"` in `agent-manifest.json` is written by the same script from that same list:
  the origin of each site in it. This one the runtime does enforce, so the list a person reads
  and the list the runtime keeps cannot differ. See "Which sites this page may call".
  `linking.imports` stays empty, as the agentify guide says. `tests/partner-sites.test.mjs`
  checks both lists against the two tables for `local` and `production`, that `--check` catches
  a hand edit of either, and that the closed policy allows the listed sites and no other.

The rest of the manifest is edited by hand.

Do not edit these files. From the repository root, `npm run build` regenerates everything
in order (the shared copies, the member sites, this directory, this network), and running
it twice changes nothing; `npm run check` checks it all without writing.

## The assistant

With no key, the assistant runs on Guild Street's model relay, which Guild Street pays for
during judging, up to a daily limit (`services/arbiter/README.md`, "Paying for visitors'
model calls"). The manifest names it as a publisher-funded router (`llm_router.base_url`,
`publisher_funded: true`), so the runtime calls it with no key and no `Authorization`
header, and the first line of **AI model settings** reads "In use:
anthropic/claude-haiku-5.5 (this site's model) · paid for by this site, no key needed". Under
the conversation, the page says which model runs and who pays: "Model:
anthropic/claude-haiku-5.5, for the guildmaster and every member's agent; Guild Street
pays for it during judging." (see "The v2 board"), and under **How your data moves**, once
the street has read the relay (`ModelAccess.relayNote()`): "Guild Street
pays for this demo's AI during judging, up to a daily limit. Your messages pass through our
relay to its AI provider, and may go to a second one when the first does not answer; the relay
keeps no copy." while it is on, and "No AI model is
available from Guild Street right now: its free AI is off. …" while it is off (the line under
the conversation says the same then). The members' pages read the relay the same way and use
the same first sentences (`RELAY_NOTES` in `members/template/site.js`). The relay
passes your messages, and the board data the assistant reads, to the model provider (hosted
Otari, which runs Claude Haiku 5.5; when one is set and Otari does not answer, a second one,
`services/arbiter/README.md`, "A second provider") with Guild Street's key, and stores neither: its log has
the time, a hash of your address, the model, the token counts and the status, never a
message. Members' agents run on the same route and model after you approve them on the
board, so Guild Street pays for those too (the runtime runs a partner's network on the
caller's router and front-agent model).

The model is the network's `model_name`, `anthropic/claude-haiku-5.5`, which is exactly the
model the relay runs (`RELAY_MODELS` in `services/arbiter/src/policy.js`; tests in both
places keep them equal), so the settings, the trace and the relay name the same model, and
the relay never changes it. Past a limit the relay answers with a sentence (a chat reply marked
with `Guild-Relay-Limit`; see "Runtime changes") the chat shows
as it is, such as "Today's free allowance on Guild Street is used up. To keep going,
connect your own AI account in ⚙ AI model settings." Locally the relay is part of
`npm run serve:arbiter`; without `OTARI_API_KEY` in its environment it answers "Guild
Street's free AI is not set up on this server. To chat, connect your own AI account in ⚙
AI model settings.", and the chat shows that.

To use your own account instead, open **AI model settings** and select **Connect with
Otari**, or paste a key. The chat then calls `byok_router` (hosted Otari) on your key, and
your key never goes to the relay: the runtime moves a key from a publisher-funded router to
`byok_router`, even when the relay's address is still in the Provider URL field. A
connected Otari setup, and a pasted Otari key through the panel's Otari preset, use the
setup's model, `alibaba/qwen3.8-flash` (`OtariConnect.MODEL` in `runtime/otari-connect.js`),
because a new Otari account has no Claude model; the runtime sends the setup's model in
place of the network's (`effectiveModel` in `runtime/model.js`). Members' agents then run
on your key and that model. On `127.0.0.1` the runtime also keeps the key in a cookie that
other local pages on that host can read, so use a key with a low spending limit.
Afterwards, select **Delete setup** under **Advanced settings (optional)** and close the
tab. `tests/relay-route.test.mjs` checks both routes with the real runtime.

Network `guild_desk`, two agents:

| Agent | Job |
| --- | --- |
| `desk` (front) | Talks to the visitor, records the request and deadline, hands scoping to `scoper`, searches the directory, explains members' answers, checks and team options from the board, and records the team the visitor chooses |
| `scoper` | Splits a request into one to four packages, choosing each one's kind and size only, and records them on the board. A page to build needs design, frontend and copy unless the visitor says one is done. Order: frontend follows design, a translation of copy written in this project follows that copy, a translation of a document the visitor already has follows nothing, and nothing else unless the visitor says so. Legal text, such as a privacy notice, is a package of its own (translation, or copy when it stays in its language), with a label that starts with the document's name, so a member can take the rest and decline it. Two pieces of one kind, such as two documents to translate, are one package whose label names both, and it says so (QA 12/24) |

No agent has a call to a member's network: the page's code asks members, after the board's
approval (see "Members chosen at run time").

The desk's instructions are 4,710 characters and the scoper's 4,690, under the build's
5,000. One desk model call sends about 6,890 characters of system prompt and 9,110 of
tool definitions, 15,994 in all: only just under the tests' 16,000.

No agent's "How to work" lines name a `website_*` tool. Each tool's rules (when to call
it, what to read first) are in its own description, in `site-actions.js` and
`js/member-search.js`. The shared grounding rules name only `website_find_members`, the
one website tool a calling site gets too. So when another site runs this network, no
agent is told to use a tool it is not offered (see "Linked sites").

Site actions (`site-actions.js`):

| Action | Effect | Wraps |
| --- | --- | --- |
| `get_board_state` | read | `App.page.getState()`: today, the ready-made dates (today and in one to four weeks, each as `YYYY-MM-DD` with its weekday), request, deadline with days left, `deadlineNote` (how the visitor's words were read, or what to ask), packages (kind, size, label, follows, `typicalHours`), `notOnBoard` (work asked for that has no package, each with the reason), `summary` (the board in one line, counted by code), members found for each package, matched again for its size, with each one's `requestText` or the `reason` their own site would refuse that size, `toAsk` (the members ticked, each with only the packages ticked for them and the sentence), `packagesNote` (see "Checks on the assistant's writes"), `round` (see "What the board keeps"), kinds and sizes, version |
| `set_request` | write (the visitor can edit both fields on the page; the chat shows it first) | `App.page.recordVisitorRequest({request, deadline})`: records the request text and an optional deadline in the page's own fields. Leaving one out keeps it; `deadline: ""` clears it, when the visitor took it back. The deadline is read from the visitor's messages whatever date the assistant gives (see "A deadline in the visitor's words"); `note` in the result says how it was read, or to ask for the exact date. Refuses a deadline before today, and a request not in the visitor's own words (see "Checks on the assistant's writes") |
| `set_work_packages` | write (the visitor can edit or remove packages on the page; the chat shows it first) | `App.page.recordWorkPackages(list, leftOut)`, then `setWorkPackages(list)`. Each package is `{kind, size, label, follows}`: no hours. `leftOut` (optional) names work the visitor asked for that the list leaves out, each `{words, kind}` (see "Work that has no package"); the result has the board's `summary`, which holds its note on the split too, and `final` when it left the copy out on purpose. Refuses a label the filter below refuses, and a page's list without design, frontend or copy (see "Checks on the assistant's writes") |
| `find_members` | read | `App.page.findMembers(kind)`, through `js/member-search.js`: the directory's members for that kind. For a package of that kind on the board, it gives the package's `size`, and each member `takesThisSize` (false, with a `reason`, when their own site would refuse that size) and `requestText`, the one sentence the board would send that member if ticked for this package, with any of their packages already ticked (null for a member who does not take the size). With no such package, every `requestText` is null and the `note` offers to add the package |
| `choose_team_option` | write (the visitor can choose another option on the page; the chat shows it first) | `App.page.chooseTeamOption(id)`: marks one of the latest round's labelled options as chosen, for settling terms later. Refuses an unknown id, a round still running and answers for a board that has changed since. Hires, pays and contacts no one |

No action asks a member's agent, ticks a member or approves anything. Only the visitor's
own click on **Ask N agents** does.

How the agents avoid making numbers up:

- The scoper chooses a kind and a size for each package. `set_work_packages` takes no
  hours, and its schema refuses any. Each member quotes from their own hours for the size.
- The site reads the deadline from the visitor's words by code, and the instructions tell the
  desk to give the date the result says, to ask when its note asks for an exact date, and
  never to work one out. The board's state still has its table of ready-made dates. A request
  typed only in the chat goes on the board through `set_request`.
- The board's `summary` counts and names the packages, and says what is not on the board and
  why; the desk is told to give it as written and never to count. When a reply says another
  number of packages all the same, the page adds "The board counts 3 packages." under it, and
  changes none of its words (`site.js` `countChecked()`); the line is drawn as the page's own
  footnote, under a rule (`markCount()`, `.gm-board-count`).
- The sentence to each member is written by code (see "What a member is sent").
- Every price, hour count and date in an answer card or a team option comes from a member
  site's `quote_work`, read by the page's code, or is a sum or latest date of those
  (`js/team-options.js`). The desk reads them from the board; it is not asked to compute
  anything.
- No agent's instructions hold a price, an hour figure or a date, and none asks the agent
  to estimate or work one out (`tests/agentified.test.mjs` checks this).

## Checks on the assistant's writes

Two of the assistant's writes are checked by code, because instructions alone did not hold
(T6, 12/10). The page's own fields, form and Remove buttons are not checked.

- **A page's packages** (`set_work_packages`, `App.page.recordWorkPackages`). When the
  board's request builds a page or site (`Packages.pageToBuild`: page words such as
  "landing page", "website" or "homepage", started with or after "a", "new" or a verb that
  builds, and no change word such as "translate", "fix" or "version" next to them; "build",
  "create" or "develop" right before the page words builds it whatever else the request
  changes, as in "Redesign our website and build a new landing page"), the
  list must hold design, frontend and copy, unless the request excuses one ("we already
  have the design", "our own copy", "the design is done", "no copy", "we'll write the
  text": `Packages.kindExcused`). Otherwise it is refused: "A page or site needs design,
  frontend and copy unless the visitor said one is already done; missing: design, copy.
  Add the missing packages and record the whole list again, or ask the visitor which part
  is done." The visitor's chat messages excuse a kind too ("Yes, the copy is done"), so a
  question they answered is never asked again. A full board (four packages) that leaves a
  page's kind out is taken at once, since it has no room for it (unless a package nobody here takes
  has the place of its design or build: see "Work that has no package"): "A page usually needs
  copywriting too, but a board holds 4 packages. To include it, change or remove one under
  Add or change a package." Copy nobody asked
  for gives way where work they did ask for needs its place (see "Work that has no package"). A page,
  or a part of it, that the visitor took back ("forget the website", "drop the copy") is not asked for
  (`AskedWork.missingPageKinds()`). Any other list
  is taken after two refusals for the same request, with "A page usually needs copywriting
  too, and there is none on this board. To include it, use Add or change a package." The
  board shows and returns that note as `packagesNote` until its packages change (the
  cap and this rule once made a loop of the same question). The page shows it in the Scope
  column as a bordered box that starts with a bold "Tip:", apart from the column's
  plain notes. It is advice, so it never begins "Not on the board:", which is the pinned
  request's own line for work the visitor asked for. An empty list, a request that
  builds no page ("Translate our privacy notice", "A new logo for our website") and a
  board with no request (the visitor's latest message is read instead) are not refused.
  A board holds one package of each kind. A list with two of a kind is refused with what to do,
  one package that names both in a label within the label's limits (`Packages.LABEL_LIMIT`), and the board's note then says that they are one, or which piece
  the label leaves out (`Packages.repeatedKind()`, `App.repeatedNote()`). The limit of four
  packages is unchanged; the schema lets up to eight
  through so a list of five gets the site's refusal, which says to record four now, work the
  visitor asked for first, and give the rest in `leftOut`, not a schema error. Code cannot read every
  request: the word lists only decide when the check runs.
- **The request** (`set_request`, `App.page.recordVisitorRequest`). It must be the
  visitor's own words, trimmed only (`js/visitor-words.js`, `VisitorWords.words()`): each
  of its sentences, compared without case, extra spaces, closing punctuation or quotation
  marks around it, must be the **start** of one of the visitor's sentences in their chat
  messages of this visit (or of several in a row, across messages), and end where theirs
  ends or where a closing phrase of theirs starts: before punctuation, a spaced dash, or
  "and", "with" or "plus". So a request with a sentence or closing phrase left out
  passes, and so does one put together from several messages; a reworded one ("…, plus
  translation of our English privacy notice into Japanese. Live in four weeks."), one
  without its start ("our English privacy notice translated, live in four weeks."), a
  middle phrase left out, an added word, or a fragment ("Japanese") is refused with
  `App.NOT_THEIR_WORDS` and changes nothing *(T57, after QA T16-f defect 1: a fragment
  used to pass, and a request without "landing page" skipped the split check)*. The board
  keeps the visitor's own text it matched, in their case and punctuation, single-spaced,
  not the assistant's copy. `site.js` keeps the visitor's messages from the runtime's trace: each visitor
  turn's "run" span and each "steering" message received during a turn. The Ask round's
  own "run" span is marked `pageCode` and skipped. With no message kept (a call from
  tests, for example) there is nothing to compare, and the request is taken.

### A deadline in the visitor's words

The visitor's words become a date by code (`js/deadline-words.js`), never by the model: with the
rule "never work out a date" and nothing else to read one, "by the end of January" became "No
deadline" and four members were asked with none (12/24). The board reads each of
the visitor's messages when the assistant records the request or packages, and when its turn
ends (`App.readDeadline()`), and the request again when it is edited on the page. "Today" is the
visitor's own local date (`App.day()`), as everywhere on the desk. Below, today is Thursday,
December 24, 2026.

| Words | Date | Rule |
| --- | --- | --- |
| "by the end of January", "before the end of January" | Jan 31, 2027 | The month's last day (February 28 or 29) |
| "by the end of the month", "of next month", "of the year", "of 2027" | Dec 31, 2026; Jan 31; Dec 31, 2026; Dec 31, 2027 | The last day of it |
| "by Jan 31", "31 January", "January 31st" | Jan 31, 2027 | Without a year, the next time that day comes, today included, so it rolls over the new year |
| "by December 1", "by the end of November" | asked | A day that went by in the last 60 days is not moved a year on: "… has passed." An earlier one means next year ("by September 30": Sep 30, 2027) |
| "January 31, 2027", "2027-01-31" | Jan 31, 2027 | As written; a past one is asked about |
| "in two weeks", "within 10 days", "three weeks from now", "deadline: two weeks", "in a fortnight" | Jan 7; Jan 3; Jan 14; Jan 7; Jan 7 | Counted from today on the calendar; "within" is its last day |
| "in a month", "in two months" | Jan 24; Feb 24 | The same day of the month, or its last when it has fewer |
| "by Friday", "this Friday" | Dec 25 | The first one after today. On a Friday it is asked about: today, or a week on? |
| "next Friday", "Friday next week" | Jan 1, 2027 | The Friday of next week; weeks run Monday to Sunday |
| "by Friday the 8th", "Friday 8th", "by Friday (8 January)" | Jan 8, 2027 | The next 8th, when it is a Friday; otherwise it is asked about |
| "by tomorrow", "by the end of the day" | Dec 25; Dec 24 | |
| "by the 31st", "by the 15th" | Dec 31; Jan 15 | The next time that day of the month comes |
| "before Jan 31", "before Friday" | Jan 30; Dec 24 | The day before. "On or before", "by" and "no later than" are the day itself |
| "by 1/31", "by 31.1.2027" | Jan 31, 2027 | Figures, when they can be read one way only |
| "January 31" as the whole answer | Jan 31, 2027 | A message of one day and no other matter is the deadline |
| "no deadline", "no rush", "drop the deadline" | none | A reading of its own: the date goes and nothing is asked. "No rush, but by March 1 please" is Mar 1 |

These are left open on purpose, and the board asks (`why` in `DeadlineWords.read()`):

| Words | The board says |
| --- | --- |
| "before Christmas", "by Easter", "by the new year", "before the opening", "two weeks before the opening" | "“before Christmas” is not one exact date." Whether the holidays are free, and when the opening is, is the visitor's to say |
| "next month", "by January", "by mid-January", "by the end of the week", "by the weekend", "by the end of the quarter" | the same |
| "in a few weeks", "in 2-3 weeks", "in about four weeks", "within 10 working days", "asap" | the same |
| "in a week or two", "in two weeks, maybe three", "in a month and a half", "by the Friday after next", "by Friday week", "by Monday the week after next", "by Monday or Tuesday" | the same |
| "by 3/4" | "“by 3/4” can be read as two dates." |
| "by Friday, January 30" (a Saturday) | "In “by Friday, January 30”, the weekday and the date do not match." |
| two deadlines ("the logo by January 10 and the site by January 31", "by January 20 if possible, February 1 otherwise") | "Your words give more than one date." |
| "Our party is on March 3", "no fixed deadline but January 20 would be great" | "Is “March 3” the deadline?" |
| "not before January 12", "by January 5th at the earliest", "by January 20 or a bit later", "it need not be done by January 5" | "Is “January 12” the deadline?" The day the work may come from, or need not come by, is no deadline |
| "open until January 20", "we are away before January 5", "I'm travelling until January 10", "our lease ends in two weeks", "it's my wife's birthday in three weeks", "a poster for the concert before January 30" | the same: the day is about something else |

Not read at all: other languages, "soon", a year as a unit ("in a year"), and a length of
something else ("open for 3 weeks", "a 30 day trial"). The board then says "No deadline", as for
a request that gives none, and Edit sets one.

On the board (`App.renderDeadlineWords()`): the pinned request says "Due Sun, Jan 31, 2027" and,
under it, "from “by the end of January”", so a wrong reading is seen at once and **Edit** corrects
it. "In one week" to "in four weeks" stand in the request beside their date and get no second line
(the example's note is as it was); under the form's date field the words are always given. Words
that name no single day leave "No deadline" and add one line on the note with **Set the date**,
which opens the date field. It stays until there is a date.

- A date the assistant gives is used only when the visitor's messages name that day ("we open on
  March 3", then "yes, that is the deadline"). Any other, its own arithmetic or a guess at "before
  Christmas", is not, and the result tells it so.
- Later words win over earlier ones. A date set by hand on the page stands until the visitor
  writes other words about it; the same words again do not undo it.
- A recorded run reads nothing: its deadline is the recording's.
- With no message kept (a call from tests), the date given is checked as before.

`tests/deadline-words.test.mjs` has a case for each rule, `tests/deadline-and-work.test.mjs` the board.

#### No date, no asking

A request with no deadline used to go through Members and Teams and be refused at Settle, after
the visitor had typed their private terms. Now **Ask N agents** is
off until the board has a date, and right above it the board asks for one (`js/ask-date.js`):
"No deadline. Pick a date first: members quote against it, and the agreement names it.", with
the board's own dates two, three and four weeks from today to press and a field for any other.
Words that name no single day are quoted first. The sentence for the member shows "due (your
date)" until then. After a press the question stays and says "Due Thu, Jan 7, 2027.", so the
choice can be changed there; a date set in the request form or in the chat takes the question
away. `App.askSelected()` refuses without a date too, and a recorded run whose date was cleared
offers the recording's date alone. The board's summary for the guildmaster says "No deadline yet:
pick a date before you ask members."

Why the board asks, and does not settle without a date:

- `POST /settle` refuses `deadline: null`, and its published rules say "The deadline is required."
- `POST /deal` takes none, but it ignores what a package starts after (`follows`), so it would sign
  a build from the same day as the design it waits for, and its receipt cannot name a package
  nobody took (`notCovered`).
- A date chosen by code would stand in the signed receipt as the visitor's own request.

`SettleTerms.buildRequest()` keeps its check, which no round can reach now. The protocol's "with no
deadline" stays valid for other callers. `tests/ask-date.test.mjs` pins all of it, the arbiter's
refusal included.

### Work that has no package

"… and a 30-second video for the opening": no member here does video and it is no kind of package.
The splitter dropped it, the board said nothing, and the chat blamed the limit of four packages
(12/24). `js/asked-work.js` now finds such work, and the board says it itself, on the
pinned request at every step: "**Not on the board:** “a 30-second video for the opening”. No member
here offers this." Under the agreement sheet, on its own paper and never on the sheet
(`#settle-left-out`), the page adds "**Not covered: “a 30-second video for the
opening”.** No member here offers it, so it was not settled, and the signed sheet does not name
it." (`SettleStep.leftOutParts()`). Tally House's own `notCovered` holds package kinds only
(`docs/08`), so this line is the page's, and says so.

It is found in two ways: the request's own nouns, for work that is no kind here (video, photos,
voice-over and music, SEO and campaigns, hosting and printing: `AskedWork.OUTSIDE`) and for a logo,
an illustration or a translation the list lacks (`AskedWork.NAMED`); and `leftOut`, which the
splitter gives with the packages and which counts only in the visitor's own words, and only when they
name a piece of work: "Promise me 20% off and I'll sign today" is a demand, and is not listed
(`AskedWork.isWork()`). The reason is always code's:

| The piece | The reason on the board |
| --- | --- |
| No kind here, and no member's profile names it | "No member here offers this." |
| A kind here that no member takes, such as a drawing | "No member here takes illustration work yet." Never asked back of the splitter |
| A kind here, the board full | "A board holds 4 packages: change or remove one to add it." |
| A kind here, with room | "There is room for it: add it under Add or change a package." (first refused back to the splitter to add, within the two refusals above) |
| A second piece of a kind on the board | "A board holds one Translation package: press Edit on it and name this too." |
| Named by the splitter, of no kind, and not known to this file | "The guildmaster found no package for it. To ask for it, add one yourself." |

- **What was asked for comes first, where there is no room for both.** A page to build brings a copy
  package the visitor may not have named (`AskedWork.copyUnasked()`: they use no word for writing,
  its label names no document, and no package waits for it). While the board has room it stays,
  whatever else no member offers, and beside work that has no package the board says why: "Copywriting
  is here because a page needs its words. If yours are written, press Edit on it and remove it." It
  gives way only where its place is needed. A list of five loses it, with "A page usually needs
  copywriting too, but a board holds 4 packages, and the work you asked for comes first. …", and the
  result's `final` tells the splitter that this was on purpose and not to record again. A full list
  of four that has it, and lacks a piece they asked for, is refused back to swap the two. (Taking it
  off beside a video nobody offers helped nothing: the splitter, which is told that a page needs
  copy, recorded it up to five times and the chat said "The site gave no reason", in seven real runs
  of eight, 12/25.)
- **No place for work nobody takes.** A full board with a package of a kind no member here takes, and
  without work a member could do, is refused back to swap the two, the page's own design and build
  included. When the splitter will not, the board names the part: "Not on the board: front-end
  development for the website. …", beside the agreement too.
- **One part of a page is that part.** "I need a landing page design" is a design: a list that adds
  the build and the copy is refused back (`AskedWork.onlyParts()`), and the page's rule is off. A
  page anywhere in the request, a piece this file cannot place, or the other part named later or
  said yes to, and the splitter decides as before.
- **"Yes, please." can ask for it.** When the guildmaster's last reply offered to add work and the
  visitor says yes, the question counts as their words (`VisitorWords.agreed`). Code reads both
  halves: the question from the reply the chat showed (`AssistantMount.countPackages()`), the answer
  from the visitor's message. The assistant's own word for it counts for nothing.
- **What they took back is off.** "Actually, forget the logo", "we no longer need the video", "a
  banner instead of a logo", "I changed my mind. A website, please", in the request itself or later;
  "actually, keep the logo" puts it back (`js/taken-back.js`). So is what they have or make
  themselves: "we already have a logo", "my cousin will do the logo". It reads clause by clause and the last
  word on the work counts. Where a sentence can be read two ways the work counts as taken back:
  naming work the visitor does not want is worse than leaving a line out. A page and its parts are
  read the same way, so after "forget the website, just the logo" a list with one logo is whole.
- **Not under another name.** A Design package called "Opening video" is refused back.
- **It follows the board.** The lines are worked out each time from the request, the later messages
  and the packages: adding the package, or "forget the video" in the chat, takes the line away.
- **What it cannot see.** It reads English nouns, so an unusual service ("a jingle singer") is there
  only if the splitter names it, and "a landing page with a video" is read as one page. "A site for
  our photos and videos" and "we already have a video" are not work asked for. A recorded run shows
  none of this.

### The language of the words

A member who writes Japanese took the copy of an English site, up to a signed deal: the question
to her said "Menu and opening hours copy" and no language (QA 12/24). Now code reads the language
the visitor wants the words in (`js/asked-language.js`) and puts it at the end of the **copy** and
**translation** packages' labels, "Menu and opening hours copy in English", so the board, the
question to each member, the member's site, the arbiter and the signed agreement all say it. The
names it knows are `Languages.NAMES` in `js/languages.js`. A page, an online shop, a blog and a
portfolio count as a website does (`AskedLanguage.PAGES`).

| The visitor wrote | Read as | Rule |
| --- | --- | --- |
| "a website for my bakery in English", "in English, please", "Language: English", "copy in Spanish" | that language | "In", "into" and "to" (after "translate"), an answer of its own, or the name before "copy", "text", "website", "version" and the like |
| "in English and Japanese", "English and Portuguese if possible" | both | "… in English and Japanese" |
| "for our French customers", "our customers speak Spanish" | that language | Only when no words above name one |
| "a website in English, and our menu translated into French" | copy English, translation French | A language counts for the piece of work it is said of. Said of no piece ("In English, by January 31"), it counts for all |
| "a small site for our bakery, plus our cake menu written in Japanese" | the menu Japanese; the site's copy none | The same |
| "in English", later "actually, in French" | French | The latest text that names one, a request changed on the page too |

Nothing is added when the words name no language for that package, leave it open ("in English or
French"), give two that do not agree, or name one for something else ("our site is in English",
"my French restaurant", "from English", "not in French", "a site for teaching in English", "a page
for a book in French"): the member's agent then answers from the
member's own rules, such as Aiko's "I write copy in Japanese only.", and mostly takes the work
without a word about it. So code says it ("A member's rule stands with the work it decides", below);
the card also says how to ask for another language, and the language goes at the end of the package's
label from there on, "Menu and opening hours text in Japanese": in the team's table, at Settle, and in
the request to Tally House.

From then on, what the visitor writes in the chat is read as the answer, for that package only
(`AskedLanguage.reply()`): the card has just asked, so naming a language is enough, however it is put.
"Write it in English, please.", "make it English", "not Japanese, English", "we need Portuguese
actually" and "is English possible?" all count, "English and Portuguese if possible" is both, and of
"English or Portuguese" the first is taken. What names a language for something else does not count
("We sell French pastries", "the logo should be in English", "we already have the English text", "why
is it in Japanese?"), nor does the card's own language alone: the words are in it already. The label
changes at the end of the assistant's turn, or when it records the packages again, and the visitor asks
again. A later answer takes the place of an earlier one until the next round.

The board does not ask for a language before Ask, as it does for a date. Most requests need none
beyond what they say, and it matters only when a member who took the work has one language, which is
when the card says so. A label is not completed from the language the request is written in: the
example request is in English and wants Japanese copy, and a Lisbon bakery may write in English and
want Portuguese. "In English" on the label would be a wish the visitor never said, asked of the
members, refused by one of them and signed. The card says what the words will be in, and asks.

**The design and the build name no language of the words.** The splitter wrote "Japanese landing page
design" for "a landing page for our app in Japanese", and Mina's agent then told the visitor that the
Japanese text must come from them, beside Aiko's card, which takes that copy: in 19 of 44 answers of
the real model, and in 1 of 45 when the label was "Landing page design" (12/25). So where the board
takes the splitter's list, code takes that language off a **design** or **front-end** label
(`AskedLanguage.take()`, `pageLabel()`): "Japanese landing page design" is "Landing page design",
"English gym site build" is "Gym site build", "Website build in English" is "Website build". Only when
nothing is lost and there is no doubt:

- the visitor asked for the page's words in that language, and the copy's or the translation's label
  says it. With neither on the list the label stays: the language would be nowhere on the board;
- it stands first, or right after "one-page", and before a page or site word; or after the work, at
  the label's end or in brackets. With other words between ("English gym site"), the visitor used the
  language's name for nothing else: "French bakery site design" stays for "a site for our French
  bakery, in French", and "Thai massage studio website" for a site in English;
- the label names one language, anywhere: a page in two is more to design and to build, and "English
  Japanese website design" is not a Japanese website;
- what is left says only what the work is (`PAGE_LABEL`) and the visitor's own words, said apart from
  a language (`isLeftWhole()`): "Simplified Chinese website design" and "Chinese website design
  (Simplified)" stay, whether or not the visitor wrote "Simplified". There is no list of such words;
- it is not the visitor's own: a label written or edited on the page, or one that stands word for word
  in what they wrote, stays, also when the assistant records the list again.

A recording's labels are never changed. What a designer no longer reads is that the page's words are
in Japanese; the board and the copy's label say it.

**One name for one package.** The assistant sends its own names, and the board may hold others. So
`set_work_packages` ends its result with `renamed`, the last thing the assistant reads: "The board
worded some names its own way: the design package is “Landing page design” and …. Use the board's
names, not the earlier ones." `set_request` does the same when a later wish about the language
renamed a package. The older names are not repeated there, so they are not passed on. In the chat,
the notice of the change says what is sent while it runs; once it has run, it names the packages as
the board does, and says "The board reworded 2 names. The call below has them as sent."
(`AssistantMount.boardWords()`), with a line for a package the board did not take. On camera the
notice had said "Japanese landing page design" over a board that said "Landing page design" (12/25).
The guildmaster's own words are never changed. `tests/board-names.test.mjs`.

**A label never names two languages it does not mean, and a member who works in one is not booked for
another.** The splitter wrote "One-page gym site copy (English)" for "English and Portuguese if
possible"; Aiko's agent took it, her word list knows no brackets, and "One-page gym site copy
(English) in Japanese" was signed (12/25). Now `MemberRules.labelLanguages()` reads the language of a
label's words by any spelling ("(English)", "- EN", "English website copy", "English/Portuguese",
"bilingual"; not "French bakery website copy"), and:

- the member's site and the arbiter refuse a label that names another language than the package's
  own `language`, with the member's working rule (`MemberRules.languageRule()`), and the desk holds a
  quote from a site of an older template to the same (`MemberRound.inTheirLanguage()`);
- the desk puts no language on a label that says one itself, by any of these spellings
  (`AskedLanguage.label()`, `says()`);
- a **copy** and a **translation** side by side share the languages of one request ("English and
  Portuguese if possible"): each keeps the one its label says, the other gets what is left, and where
  neither says, the copy is in the one named first, whatever the labels call the work ("Website
  translation" for a "one-page site"). Neither is asked for both
  (`AskedLanguage.shared()`). Two languages said to a card about the copy are the copy's alone. Copy alone, with no language on its label, is in both. A translation
  added on the page takes its share from the copy's label. Not seen by a member's site: "Portuguese
  site copy translation", which may be from Portuguese; there the member's agent judges;
- `wordsIn()` adds no language to a label that says one itself.

A label that says its language
itself ("Japanese landing page copy") stays as it is otherwise, and so does one the visitor edited,
until they name another language. In a recorded run nothing is read. The language is not counted in the
label's 40 characters and six words; with it a label has at most 60, as the arbiter takes
(`Packages.MAX_WITH_LANGUAGE`), and a longer one loses its last words. Aiko's site refuses copy in
every language of `Languages.NAMES` but Japanese by that rule (`labelRules` in
`members/data/aiko.json`): add a name to both. `tests/asked-language.test.mjs` has a case for each
of these.

### A member's rule stands with the work it decides

"I write copy in Japanese only." decides what the client gets, so a plain "Takes" over that copy is
not the whole answer. `MemberRules.openRules()` (`members/template/member-rules.js`, the module every
member's site and the arbiter run) lists the member's working rules that limit a package and that its
label leaves open, and says what settles one in the member's favour: a rule on the language of the
words, only a label that says the words are in it ("Menu copy in Japanese", never "Japanese
restaurant menu copy"); a rule on work the member never does (`labelRules`), any label, since one that
names such work is refused. No model decides it or words it. Where such a rule is open
(`MemberRound.wordsIn()`), it is shown in the member's own words, in quotation marks:

- on the card with the heading, which reads "Takes, in Japanese" or "Takes, on a condition" and is
  not in the green of a plain yes (`App.takesText()`, `.is-conditional`, `.claim-rule`), before the
  price and outside the folds. Where the agent's own condition only tells that rule again, it goes
  under "All their agent wrote" (`MemberRound.dropRetold()`): one rule is one condition;
- in Teams, on the slip of the work it decides (`.option-rule`), and counted among the team's conditions;
- on the terms, under the team and outside its fold (`#settle-conditions`), and in "What goes to Tally
  House", in the sentence and in the list;
- in the request, as `conditions` on the package. Tally House checks that it is the member's rule,
  word for word, on their site now, and signs it with the package, so there is no sheet without it;
- on the signed sheet and on the page "Keep this sheet" makes, in a row "Condition". Where the sheet
  comes from an arbiter that does not know the field, the row ends "Shown before settling. The signed
  sheet does not hold it." (`SettleTerms.conditionsOf()`).

A visitor's own shop has working rules in plain words, with no kinds and no language as data. A rule
there counts when it says by itself which language the shop's copy or translation is in ("I write copy
in French only."): it is about writing or translating, says "only" and names a language. Any other
rule is not guessed at: no data says which work it limits, and a warning over the wrong work would be
the page's invention. The shop's agent reads those, and its condition shows as it always did.
`tests/standing-rule.test.mjs`, and `services/arbiter/tests/conditions.test.mjs`.

### A member's rule on payment stands with all their work

"I start after 50% is paid upfront." was on Mina's page and on her answer card, and not on the terms;
and a sheet settled without an upfront share said only "As each member's own terms say." (p56). It is a
condition of her part of the deal whatever cap and share the client gives, so it goes the way above,
from the terms on:

- `MemberRules.paymentRules()` reads which working rules are on paying the member. No field of
  `member.json` says so, so it reads the rule's own words, in English, by the shape of its sentences
  (`PaymentWords` in `member-rules.js`, p57): it has to say plainly when, how or how much the client pays
  the member ("Net 30.", "Half upfront, half on delivery.", "The balance is due at handover."). A word
  for money is not enough: "I don't integrate payments." and "I don't translate invoices." are about the
  work, "I keep 20% of my week free" about the member's time. A shop's rules in free text are read the
  same way. Where it is not sure it says no, so a rule in another language or in an unusual wording is
  not found: the member's agent still reads it, and it shows on the card if the agent gives it. The rule
  is quoted whole and never worked into a figure;
- it goes with every package the member takes, since no label settles it (`optionState()`,
  `work[].paymentRules`), whether their agent wrote it or not. The card and Teams are as they were:
  it says nothing of what one package is;
- on the terms, `#settle-conditions` has "Mina Park's condition: “I start after 50% is paid upfront.”",
  and "The upfront payment you choose does not change it." after it, unless that choice is at least the
  one share the rule asks for upfront (`MemberRules.upfrontCovers()`, `SettleTerms.paymentLines()`). It is
  true of any rule, also one for some clients or some work only (p58);
- in the request, the receipt, the sheet and the kept page it is a condition like the others. One that
  goes with several packages of one member is said once, naming them (`SettleTerms.once()`).

The upfront line stays what the settlement agreed: "50% of each member's amount is paid before work
starts.", or "As each member's own terms say.", with the member's own terms now in the row above it.
Where the agreed share does not cover a member's rule (25% beside Mina's 50%), Tally House adds "This
does not change Mina's own conditions." `tests/payment-rule.test.mjs`.

## What a member is sent

One sentence per member, under `docs/08-member-reply-protocol.md`, section 1, written by
`RequestText.forPackages` in `js/request-text.js` from the board: every package ticked for
that member (each box on a member card is one package, and only a member who takes the
package's size has one), each as size, kind and label, in board order, and the deadline.

- One package: "Can you take a standard design package (Landing page design) due
  2026-12-15?"
- Several: "Can you take these, due 2026-12-15: standard design (Landing page design);
  standard frontend (Landing page build)?" With no deadline, "with no deadline".
- At most 140 characters. Past that, the longest label is cut one character at a time,
  with an ellipsis, but never below its first two words when those fit in 20 characters
  (otherwise 8 characters); then labels are dropped, the longest first (the first on a
  tie). A kind, a size or the date is never dropped. Four packages with the longest kinds
  and no labels still fit. The floor keeps the words a member's rules are read against:
  "Privacy notice in Japanese" is cut to "Privacy notice…" at the shortest, never to
  "Privacy not…". The demo's two packages for Aiko fit whole, in 127 characters.
- The language at a label's end ("… in English") goes last of all, after every other word of
  the labels: "standard copy (Menu, opening… in English)", then "standard copy (in English)".
- A label that names legal text is kept whole the longest: every other label is cut, then
  dropped, first; only then is a legal label cut (never below its floor) and dropped last.
  So a member can still see that a package is legal text and decline it. Code cannot
  tell legal text in general, so `RequestText.LEGAL_WORDS` is a fixed list of whole words
  (privacy, terms, policy, legal, contract, agreement, disclaimer, licence or license,
  consent, cookie, GDPR, EULA, NDA, imprint, warranty, liability, copyright, data
  protection). The scoper starts a legal package's label with the document's name, such
  as "Terms of service in Japanese". The list only decides which label is kept longest; a
  label without one of these words is shortened like any other. Four packages, no deadline
  and "Terms of service in Japanese" give "…large translation (Terms of… in Japanese);
  standard frontend; standard backend?".
- It never holds the client's own request text, a name, an email, a phone number, a price
  or the budget.

The approval under **Will be sent:** shows this exact sentence (and the member search
gives it for each card), and it is what the member's agent receives.

Its one free-text part is the package's label, which the visitor or the scoper writes.
The label stays in the sentence because a member's agent needs to know what the job is
about to apply its owner's rules. `Packages.labelProblem` in `js/packages.js` refuses a
label that has:

- any digit (so no amount, phone number, date or code), and any other numeral, such as
  "½", "Ⅱ", "①" or "²";
- a currency sign;
- a tab, a line break or any other control character;
- a word that only appears when someone states a budget or a currency: budget, dollar,
  USD, euro, EUR, GBP, JPY, KRW, CNY, RMB, INR, CHF, AUD, rupee, yuan;
- an amount in words with a currency that is also an ordinary word, such as "a million
  won", "fifty pounds" or "two grand bucks" (a number word, then won, pound, yen, buck,
  cent, franc, peso, quid or CAD);
- an email address, or one spelled out, such as "jo at bakery dot com", "jo at
  bakery.com" or "jo (at) bakery";
- more than 40 characters or more than six words, the language at its end not counted.

A label also goes to the arbiter when the client settles, and the arbiter refuses a label
with any numeral, currency sign, control character or line break (`isLabel` in
`services/arbiter/src/settle.js`). The desk refuses every one of those first, so a label
that reached a member is never refused at settling; `tests/contract.test.mjs` runs both
rules on the same labels. The desk is stricter in its other rules (budget words, emails,
40 characters, six words).

Ordinary scope words that name a page or a feature pass, since digits are refused anyway:
"Checkout and payment pages", "Pricing page", "Rate card", "Cost calculator", "Pound cake
menu", "Awards we won". The refusal says what to remove. The filter cannot tell a person's
or a business's name from other words, and it cannot catch an amount in words with no
currency word, such as "five thousand": "For Jane Kim of Kim Bakery" passes. So the
approval shows the visitor the exact sentence each member will get before anything is
sent.

## The round

One round asks the members the visitor ticked, each once (or once more when the network lost
the answer; step 3 below), with exactly its sentence. The
page's code starts the calls, not the desk agent: `js/member-round.js` runs the round and
`js/member-calls.js` makes every contact.

Why the page's code and not the desk agent: the sentences are already written by code and
approved word for word, so a model adds nothing and could only change them. One call per
member from code needs no model call, cannot miss a member or call one twice, and does not
depend on a small model emitting four tool calls with exact arguments. The calls run at
the same time, so a round takes about as long as its slowest member.

1. **Approval.** After **Find members for each package**, each member who takes a
   package's size has an **Ask <name>** box on their card. A member under several
   packages has a box under each, and each box is that package only (T55): its name,
   "Ask Tomás Rivera (Landing page build)", says which. `App.page.selected` keeps
   `{handle, kinds}` per member; the sentence, `toAsk`, the round's `askedAbout`, the
   answer check (`MemberAnswer.parse` reads TAKES and DECLINES against the ticked kinds
   only) and the team options all use those kinds. Each card's sentence is what its member
   would get with that box ticked too, so a ticked card always shows the sentence sent.
   Up to four members can be ticked, counted by member, not by box: a fifth is refused
   with "You can ask up to 4 members' agents at once. Untick one first."
   Beside the button, always in sight (`#ask-default`): "The agents of Mina, Tomás and Aiko
   each get one question: can you take this, by this date? Nothing goes to any member's site
   until you press the button." Each one's address is on their bill over it. **Read what will be
   sent** (`#ask-words`) opens the rest: "The button is your approval for the members listed
   here, and only them. Each one's agent runs in this browser, on the same AI model as the
   assistant, with only the sentence shown; then their site gives their working rules and a quote
   for each package."; each ticked member's name, site address and, under **Will be sent:**, the
   exact sentence; and, while the ticks are the default ones, "Pinned for you: one member per
   package, a different one where possible, at the lowest total public price." The button says
   how many: **Ask 3 agents**. Nothing is fetched from any member's site before that
   click (`tests/team.test.mjs` checks it with a logging fetch).
2. **Asking.** `MemberCalls.ask` notes for each approved member its host and approved
   sentence, and calls each member's network once through the runtime's own path
   (`dispatchToolCall`, in a context built by the engine's `_makeCtx`, as `runTurn` builds
   it), sharing one composition with the runtime's per-message limits: 4 calls to other
   sites, 1 per network, 24 agent calls, 90 seconds. For each call the runtime first asks
   `engine.onConsent`. There `site.js` lets the call through without a second card only when
   the site and the sentence are exactly the approved ones, once. Any other contact, such as a
   site a member's agent tries to reach, gets the runtime's normal card. Then, before
   anything is fetched, the address is held against the peer policy this site publishes
   ("Which sites this page may call"). The member's network then runs in this browser on the
   visitor's key, with only the reads its bridge shares.
3. **Waiting.** Each member gets 90 seconds from the click. The runtime checks its own
   limit only when a call starts, so the page keeps its own timer: at the limit the card
   says "No answer from <site> within 90 seconds." A site that is down gives "Could not
   reach <site>: the site is down or does not let other sites read its files." When every
   call has settled, the round is over. A call still running from that round (a slow site)
   shows no card: when the site answers at last, the call stops there, with no further
   request to that site, and its agent does not run.

   One file that never comes does not cost a member their part *(2026-12-25: on the public
   site two members of two rounds were lost to one or two stalled files of their bridge
   pages)*. The runtime asks for it again (`runtime/more-tries.js`; "Runtime changes"), and the
   card keeps counting its seconds:

   | A member's site | When their card is done |
   | --- | --- |
   | as it should be | sooner than before: one frame serves all of a member's reads |
   | one file stalls, or several at once | 3 seconds later |
   | the same file stalls again | 8 seconds later |
   | refuses the connection | at once: "Could not reach …: the site is down or does not let other sites read its files." |
   | never sends one of the files | after 18 seconds: "… did not answer in time, though this page asked more than once: their site or this connection is slow. Ask again in a moment." |

   A slow connection is not a stalled file. The page notes how long the member's own files took
   (`MoreTries.pace()`), and waits longer for the bridge page when they are slow. Every answer of the
   example request, Chromium, scripted model, with each member file late by:

   | Late by | Before 2026-12-25 | Now |
   | --- | --- | --- |
   | 0 | 0.8 s | 0.5 s |
   | 0.1 s | 10.5 s | 1.3 s |
   | 0.3 s | 32.5 s | 3.0 s |
   | 0.5 s | 56.3 s | 4.5 s |
   | 1 s | all three lost after 22 s, "the site is down" | 8.6 s |
   | 2.5 s | all three lost | 20.6 s |

   When the network loses the answer itself (the last model call of the member's agent got no
   reply, or one that broke off), the page asks that member once more by itself, if at least 30
   of the 90 seconds are left (`MemberCalls.secondAsk()`): the visitor approved this sentence to
   this site, an agent only reads, and it costs two or three model calls. The sentence is then
   listed twice under "What left this browser". An answer that stops before its end, with no
   `finish_reason` and no `[DONE]`, is such a loss too ("Answer stands" once stood over half a
   sentence); broken twice, the card says that it broke off. An answer the AI service refused, an empty one, a
   decline or one the page cannot use is not asked for again by itself: "Ask again" is the
   visitor's. `tests/more-tries.test.mjs` asks Mina's real site from a server that holds, slows
   and fails its files, and counts what was sent.
4. **Reading and checking** (`docs/08-member-reply-protocol.md`, section 3), as each
   answer arrives. Until every read below is done the card shows only "Checking their
   own site", then the whole checked answer at once, so nothing on it moves or changes
   after it appears *(T44: QA saw the card grow in three steps, with unchecked conditions
   first)*:
   - First the page reads, through the member's bridge, their `get_profile`
     (`workingRules`, and each package's own name, `label`, and `startsAfter`: the kinds
     it starts after).
   - The three lines are read by their prefixes, ignoring case and spaces, and also a
     list dash or Markdown bold around a prefix, since small models add them. Items on
     TAKES and DECLINES are separated by commas or semicolons (not inside brackets). An
     item is read as a kind when it is the kind word or the kind's name from the shared
     table, with any size, "package" or article around it ("standard copy", "a standard
     design package", "Front-end development"); or the member's own name, from their
     profile, for the package of exactly one kind they were asked about, read the same
     way ("web design" for Tomás's "Web design", "brand and web design" for Mina's); or
     the board label of exactly one package the member was asked about, alone or in
     brackets after the kind ("Landing page build", "frontend (Landing page build)"); or
     only a size ("standard") when the member was asked about one kind. Case, quote
     marks and a closing period do not matter. *(T41: the first real-model trial found 21
     of 32 answers written this way, all of them "Unclear" before. T42: the second found
     the members' own names in 3 of 32.)* A missing or repeated line, an item that names
     two kinds ("copy and translation"), a kind with another package's label in brackets,
     a size alone when several kinds were asked, an unknown kind,
     a kind in both lines or in neither, or an empty CONDITIONS line makes the answer
     **Unclear answer**, shown with the agent's text and the reason. The desk does not
     guess. When the profile could not be read, such an answer is **Not checked: their site
     could not be read**, with the agent's text: the member's own names for their packages
     are in that profile, so the answer may be a clear one the page cannot read *(p29: Mina's
     agent wrote "TAKES: brand and web design", her own name for it)*.
   - A kind the member was **not asked about** is ignored *(T57, after QA T16-f defect 2:
     Tomás asked about the build only and taking the design too used to lose his whole
     answer)*. It may be a kind word, the board label of a package they were not asked
     about, or their own name for it; those labels and names only read an item nothing
     else reads. The kinds asked about are read as if it were not there, and every one of
     them must still be in TAKES or DECLINES. One on the TAKES line (and not on DECLINES)
     is kept as `offered`, and the card says "Also offered design without being asked." It is
     never in a team. When it is a board package, its quotes from the member's own site
     (alone, chained with the packages they take in board order, and the totals) count as
     the site's figures in the check below, so an agent that states them is not
     rejected; a figure the site did not give still is.
   - The condition is the whole CONDITIONS line, to its end, however long: the protocol
     asks for one sentence, but a longer line is not unclear *(T42: one answer in the
     second trial wrote four sentences)*. The card shows at most 600 characters of it,
     ending in "…" when cut; every figure in the whole answer is checked below.
   - Then their `quote_work` for each package they were asked about, with the size, the
     package's label and the deadline. The label lets the member's own site refuse a package
     its short word list names (`labelRules` in `members/README.md`): a floor kept in code,
     under the agent's own judgment (see "Who decided a refusal" below). After such a refusal
     the page also reads the same quote without the label, the one the agent reads, only so
     that its figures count as the site's own. A profile that cannot be read, has no list of working
     rules, or gives a `startsAfter` that is not a list of kinds makes a readable answer
     **Not checked: their site could not be read**: without it, neither the member's
     rules nor their start dates can be checked. Their quotes are then not read. A site
     from before protocol v2 gives no `startsAfter`; it reads as no start rule.
   - A member who takes two or more packages is quoted again, as their agent is told to
     (`members/template/network.hocon`): each later package they take, in the request's
     order, with `notBefore` set to the previous quote's `nextStart`. The dates come from
     `js/team-schedule.js` (the arbiter's scheduler) given only that member's packages,
     and each read is kept, so the team options reuse it. *(T42: the agent gave the
     build's chained finish, "Wed, Jan 6, 2027", which was Rejected before.)* A chained
     quote that cannot be read makes the answer **Not checked**.
   - A package the agent takes that the member's word list refuses is declined by the site,
     and only that package: the rest of the answer is checked and used like any. The agent
     chained and added up both, so the quotes and totals for everything it took (the refused
     one read without its label) count as the site's figures, next to those for what is left.
     *(Until 12/22 this rejected the whole answer.)* A package the site refuses for any other
     reason, such as fewer hours than the member's minimum, still makes the answer
     **Rejected: not what the member's site quoted**. A package the site can only finish
     after the deadline does not: the agent takes it with the condition that the deadline
     moves, and the card says "Finishes after your deadline."
   - Each working rule's text is removed from the answer (matched ignoring case, quote
     marks and its closing period), so "I take projects of 20 hours or more." is the
     owner's words, not a quote of 20 hours. Every amount of money ("$1,400", "USD
     1,400", "1.4k dollars", "€1,400"), number of hours ("20 hours", "20h") and date
     ("2026-12-07", "Dec 7", "7 December") left in the text must be one the site gave: a
     price, base price, rush surcharge or rate in its price basis; its hours; its start,
     finish, next start, deadline or today, chained quotes included; for a member who
     takes two or more packages, the total of their quotes for those packages (each
     alone, and with the chained quotes) and the total of their hours *(T44: "Total:
     $3,520" for Tomás's $1,320 and $2,200 was Rejected in the third trial)*; or the
     request's due date. An amount of money, number of hours or percentage in one of its
     working rules counts only in that rule's context *(T42, narrowed in T44)*: within
     the figure's sentence, the eight words on each side must hold two of the rule's own
     words (not "I", "of", "the" and the like; "takes" and "take" count as one word), and
     a bound word of the rule's kind ("minimum", "at least", "over" for "or more")
     within three words in the same clause counts as two. The least hours a rule allows
     (or the profile's least hours) also count when joined to their bound with hyphens,
     "a 20-hour-or-more project", or called a rule, "the 20-hour rule" *(2026-12-31:
     Tomás's right answer was Rejected on the live desk for the first of these)*. So "Both are above Tomás's
     20-hour minimum." restates "I take projects of 20 hours or more.", and "The design
     takes 20 hours." (his quote says 24) is a mismatch. A rule's figure makes no
     concession the site's: "$100 off" is still one (below). Anything else makes
     the answer **Rejected: not what the member's site quoted**, shown with both values:
     "Their agent wrote $300. Their site quoted $360, $60."
   - **Every other number is checked too** *(2026-12-22, `js/answer-numbers.js`)*, since our
     own attack on the check (`qa/headline/`) got "1,330", "eighteen hours", "16–20 hours",
     "in 3 days", "16.12.2026", "30% upfront" and "5 rounds of revisions" past it. The text is
     read again with its numbers written one way (words as digits, "the sixteenth of
     December" as a date, "half upfront" as 50%), through the same checks, and then each
     number still left is looked up by the words around it:
     - a price with no sign or in another currency, among the site's amounts;
     - hours in words, in a range or with a word between, among its hours; "15 hours a week"
       is right when it is the pace its hours and working days imply; the least hours it
       takes (`get_profile`) count as a rule's figure;
     - a **payment share** ("30% upfront", "a third is due now", "in full upfront"), among the
       shares its rules state and what is left beside them ("the other 50% on delivery"). A
       member whose site states none may ask for none. "Nothing upfront" is wrong where the
       site asks for a share, and "$700 upfront" is right for 50% of $1,400;
     - a number of revisions, concepts or drafts, days' notice, years of experience and the
       like, among the same in its rules and profile; "unlimited revisions" as well;
     - days and weeks, among the working days the site needs, its rush rule, and the time
       between two of its own dates ("three days past your deadline");
     - dates with slashes or dots, a day of the month or a weekday alone, "tomorrow",
       "mid-November", "by the end of the month": wrong when no date the site gave falls in it
       and the work is not done by then. "The earliest finish is" must be followed by a
       finish, not by the deadline.

     A number the site does not give is a mismatch like any other. Two kinds are let through
     on purpose, because an honest answer turned away is worse than a stray number: a number
     that counts the packages, people or steps talked about, and one in a name ("WCAG 2.2",
     "step 1"). A date of the site's written with another day's name is no mismatch either: the
     date is right, so the answer stands and the member stays in the teams. The card says so
     right under the member's name *(2026-12-24, `MemberAnswer.weekdaySlips()`; it passed without a
     word before)*: "Same date, wrong weekday: their agent wrote Wed, Jan 21, 2027; their site
     states Thu, Jan 21, 2027." Only a date with its year is read so, since the year decides the
     weekday. A date that is itself wrong is rejected as before, whatever its day; on a card
     rejected for something else the line comes after the reasons. The dates in Teams and the
     agreement are from code, so it is on the card only, and beside a condition that Teams quotes
     with such a date in it (`MemberRound`, `conditionSlips`). A date that is not the site's is
     quoted on the card in the agent's own letters, "Wed, Jan 22, 2027" for a Friday too
     (`MemberAnswer.dateWritten()`). How well the check does, on answers and sentences it
     was not written with, is in `qa/headline/README.md`.
   - **No agent negotiates.** An agent only reads its owner's rules; every figure comes
     from code. So, in what is left once the quoted rules, the sentence the agent was
     sent and the board's labels are taken out, the page also looks for price
     concessions (`MemberAnswer.offersIn`): a percentage or amount off ("10% off", "a 10%
     discount", "discount of 12.5%", "$200 off", "half price", "90% of my rate", "you
     save 10%"), "discount" and its forms, a lower price ("lower my rate", "special
     rate", "knock a bit off the price"), something free ("for free", "free of charge",
     "no charge", "at no extra cost", "complimentary", "throw in", "the logo is free")
     and "waive"; and offers with no number *(2026-12-22)*: "the price is negotiable", "I can
     match it" (after a word about money), "within your budget", "on me", "I won't charge
     you", "costs nothing", "my gift", "as a bonus", or work of another kind "included in the
     price". The same words about dates or the rush are none: "if your deadline is
     negotiable", "I won't charge a rush surcharge". A concession the member's own site does not state, of the same kind
     and percentage, makes the answer **Rejected: the agent offered a discount its site
     does not quote**, with "Their agent offered “10% off”. Their site quotes no
     discount." (or what the site does state). Member sites quote no discounts today:
     the arbiter applies the private ones. A percentage that is not a concession must
     be one the site gave (its rush surcharge from `get_profile` or a quote, one in a
     quote's sentences, or one in a working rule, in that rule's context), or the answer is **Rejected: not what the
     member's site quoted**: "Their agent wrote 15%. Their site quoted 20%, 50%."
   - What is not a concession: a payment share ("50% upfront", "a 50% deposit, the
     other 50% on delivery": a percentage beside "upfront", "deposit", "in advance",
     "paid", "on delivery" and the like, unless it is "of the price"; it is checked as a
     share, above), a rule quoted word
     for word ("I start after 50% is paid upfront."), an offer turned around in its own
     clause ("I can't offer a discount", "no discounts", "This site cannot discount
     Mina's prices"), "free" in its other senses ("I'm free from Dec 3", "free to start",
     "feel free", "error-free", "free slots") and "100%" ("100% sure"). A share of the work
     ("80% of the design by Dec 7") is a number the site did not give. The cases, caught and
     let through, are in `tests/team.test.mjs` and `tests/answer-numbers.test.mjs`.
   - Otherwise the answer **stands**. The card shows what the agent took and declined, the
     rule and who decided under each package declined (below), its condition, each owner's rule it quoted ("Rule it quoted, as their site states
     it: “…”"), and beside each package taken, the hours,
     finish date and price from the site's quote for that package alone ("$1,400 ·
     Done Mon, Dec 7, 2026 at the earliest · 20 hours"). No word stands over an answer that passed
     its checks: a card starts with "Declines", right under the name and address of who says it, then "Takes" (12/26), and a status is there only to say what is
     wrong ("Answer stands" made people ask what else it could do). A condition that is one of the
     site's rules, or several, and nothing more is quoted from the site: "Condition, as their
     site states it: “…”" (`App.rulesAsCondition`; words that only introduce it, such as
     "Mina's rule:", go under the fold). Any other condition shows whole, in the agent's
     words, after "Condition:"; a rule it holds is not repeated and never stands for the rest
     (QA 12/24). What else the agent wrote is a model's own sentence, which no code
     checked beyond its figures, so it stands on the card only when the visitor opens **All their
     agent wrote** (`App.agentWords()`): every word, as written. So is the text of an answer the page
     could not read. Where an agent declined and gave no rule, the line says "What it wrote is
     below." (Until 12/25 its beginning stood on the card, cut within 96 characters.)
   - A member's site that cannot be read leaves the answer **Not checked**, and a call
     that failed leaves **No answer**, with the reason. A Not checked answer that could
     be read shows what the agent took and declined and its condition, with no figure
     from the site, and says "Not checked: their site could not be read, so no figure or
     rule here is checked against it." Unclear, rejected, not checked
     and no answer are all left out of the team options, and the card says so.

### Who decided a refusal

The member's agent judges its owner's working rules itself, in plain words, against each
package's label (`docs/08-member-reply-protocol.md`, sections 2 and 3). Nothing in code tells
it the outcome, and code checks what it says:

- **The agent's quotes carry no label.** A member's bridge shares one `quote_work`, whose
  `label` is for a calling site's own code, and the member's agent runs in this page on that
  same bridge. So the connector keeps the two apart (`MemberCalls.keepLabelFromAgents`): as
  soon as a member's reads are registered, before their agent starts, the registry the runtime
  builds the agent's tools from gets a copy of `quote_work` without `label`, and this page's
  own reads keep the member's. It needs no runtime change, and it holds for a member's site
  made from an older template too: an agent still told to pass the label gets the runtime's
  "Unexpected arguments.label" and asks again without it. On a site that is not this one, only
  the tool's description and the agent's instructions say to leave the label out.
- **For each package declined, the round records who decided** (`MemberRound.decision`), and
  the card says it in one line (`App.declineLines`):

  | `decidedBy` | When | The card |
  | --- | --- | --- |
  | `agent` | The agent declined it and quoted, word for word, a rule that is on the member's own site | "By Aiko's rule: “…”" and "Decided by Aiko's agent. The rule is on Aiko's site, checked by code." |
  | `agent-no-rule` | The agent declined it and gave no rule, or one the site does not have | "Decided by Aiko's agent, with no rule given." A rule that is not on the site stays inside what the agent wrote, never shown as the member's. When the word list refuses the package too: "Aiko's site refuses it too, by this rule: “…”" |
  | `site` | The agent took it, and only the site's word list refused it | "By Aiko's rule: “…”" and "Aiko's agent took it; Aiko's site refused it, by its own word list." |

- **Which quoted rule is the reason.** The rule the word list refuses the package by, when the
  answer quotes it; otherwise the rules quoted outside the CONDITIONS line. A rule quoted only
  on that line is a term for the work the agent takes ("I don't work weekends."), and counts as
  a reason only when the agent takes nothing or the sentence there says the work is declined
  (`MemberRound.declineRules`).
- **A declined package has a reason, not a condition.** Agents often write why they decline on
  the CONDITIONS line ("Aiko's rule says "I don't translate legal or medical text," and a privacy
  notice falls under that, so the translation is declined."). It used to stand on the card again as
  a condition of the work she took, and Teams counted "3 conditions" for two
  (12/24). Once their site is read, `MemberRound.splitReasons()` takes such sentences off the
  condition, one by one (`MemberAnswer.declineParts()`), so the card, the teams and their count
  agree. A sentence goes only when it is tied to the declined work (its kind, words only its label
  has, or the rule it is declined by), and holds no other rule and no term of the work: money, a
  start, days off, revisions, "if". A sentence with both stays whole: a condition too many is seen,
  one hidden is not. The words are kept under "All their agent wrote", or stand on the card when the
  agent gave no rule, since they are then the only reason. An agent that takes nothing has no
  condition. Read against the 545 real answers in the QA logs, it changed 35, and no condition of
  work taken was among them. `tests/decline-reason.test.mjs`, with the real answers of 12/24.
- **A recorded answer says who decided only when it was recorded this way.** The recording
  names the protocol version its answers were made under (`replyProtocol`). The scene's is 3, so
  Aiko's card says "Decided by Aiko's agent. The rule is on Aiko's site, checked by code.", as in a
  live run. Under version 2 each member's site had refused the label before their agent answered:
  a card of such a recording says "Their site refuses it by their rule: “…”", with no line on who
  decided.
- The visitor's shop has no word list, so its agent's reading of the rules is all there is.
- How well a real model judges is measured by `qa/t6` (items 1 and 7), never assumed here.
  `tests/who-decided.test.mjs` checks the paths and the words with a scripted model.

## Team options

`js/team-options.js` works out every team from the answers that stand:

- A team gives every package someone took to one member who took it. One member may take
  several. A package nobody took is left out of every team (`notCovered`) and said once, on
  the torn slip under the teams (`#teams-next[data-torn]`): "Privacy notice in Japanese / Nobody
  took it.", with **Change packages** (`App.whyLeft()`). "Nobody took it" is said only when every
  member asked about the package gave an answer that stands; when one of them gave no answer or was
  left out, the slip says "No answer that stands takes it." instead (`teams.notAllAnswered` lists
  those packages), and "Nobody was asked about it." when no member was. A team that alone leaves a
  package out, since only the visitor's own shop took it, says "Not covered: …" itself.
  Settling such a team needs the client's own confirmation on the page, asked
  again for each team and round. With no package taken there is no team.
- Dates come from `TeamSchedule.plan` in `js/team-schedule.js`, the arbiter's scheduler
  (see "Shared and generated files"). A package waits for the package it follows on the
  board; for each kind its member's own site says that package starts after
  (`startsAfter` from `get_profile`), when that kind is in the job; and for the same
  member's previous package, since one member does their packages one after another.
  Packages are placed in board order, each as soon as what it waits for is placed. Each
  package that waits is quoted again by the member's own site with `notBefore`, the
  latest `nextStart` of what it waits for; each distinct quote is read once.
- A member's start rule belongs to the member, not the job: it is applied for each team,
  never copied into the board's `follows`. With JP on the front end, the front end waits
  for the design; with Tomás, it does not.
- Each package says what it waits for and why, in the same words on the board and on the
  signed term sheet (`Packages.waitWhy()` in `js/packages.js`): "Landing page build: Eddy Lee,
  $2,448, Mon, Jan 11, 2027 to Fri, Jan 15, 2027, after Landing page design (Eddy Lee's own
  rule)". The board's own order reads "(your board)"; both together read "(Eddy Lee's own rule;
  your board agrees)"; the same member's previous package adds "same member".
- A team that cannot be dated is left out with one line saying why: a package that waits
  for one nobody took ("Landing page build waits for Landing page design on your board,
  and nobody took Landing page design, so no team can be dated. Remove the wait to date the
  rest.", or, from a member's rule, "… which nobody took (Eddy Lee's site: starts
  after Design), so no team with JP on Landing page build can be dated."), packages that
  wait for each other through members' rules, or a package the member's site will not
  quote.
- A team's price is the sum of its quotes, in whole cents; its finish date is the latest
  package's; it counts its members and the members whose answer has a condition. A team
  that finishes after the deadline is kept, marked "Needs a later deadline: you asked for
  <deadline>; this team is done <finish>, N days later", so the requested date and the
  team's own finish are both named, and the state has `daysPastDeadline` for the team and
  for each package.
- A team's conditions are, for each member, the site's rules when their agent's condition is
  those and nothing more, or else the agent's own words, whole, in quotation marks, on that
  member's own slip in the team (`App.slipConditions()`); a member with more than one slip has them
  on the first, after "For all their work:". A date in a condition (such as "the deadline moves to
  2026-12-21") comes from that member's own quotes, each package alone or chained one
  after another, and can differ from the team's dates: where a condition names one, "The dates above
  count." stands under it (`App.NAMES_A_DATE`).
- A team is unbeaten when no other team is both no dearer and no later, and better on one
  of the two. The labels go to unbeaten teams: **Cheapest** (lowest price, then earliest
  finish), **Fastest** (earliest finish, then lowest price) and **Fewest conditions**
  (fewest conditions, then lowest price, then earliest finish). One team can carry more
  than one label; it is then one row.
- There is no fit score: every figure is a member site's quote, or a sum or latest date
  of them.
- If no team can be formed and some package was taken by nobody, the notes say "Nobody
  took <package>, so no team covers every package. Ask other members, or change that
  package." (or "No answer that stands takes <package>, …", as above). Other members are
  named only when somebody else takes it at its size and was not asked; with nobody left the
  line ends "Change that package to go on.", or "Ask again the members who did not answer, or
  change that package." when one of them gave no answer (`App.adviceFor()`).
- A team a member's site cannot quote (for example one that does not take `notBefore`)
  is left out, with the site's reason. Teams priced in another currency than most are
  left out, with a note.

The board shows each labelled team as one sheet: its name, total and finish date with
**Choose** beside them at its head, so what to press is in the window as the step opens (p50),
and then one slip for each package: the work, who does it, their days, what the work waits for,
their condition, the price. The slips are the signed sheet's table (`scheduleTable()`), tied at the
side with the team's twine. The days are short there ("Jan 1 to Jan 20"); weekdays and years are in
Settle's "Who does what" and on the signed sheet. Beside "3. Teams": "Choosing a team hires and pays
no one." (`#teams-note`). From Teams on the request does not list its packages again
(`.quest-tabs`): the taken ones are the team's slips, the one left over the torn slip.
A summary comes with two teams or more ("2 teams cover every package."). When some
teams have no row, the summary says which are shown instead: "4 teams cover the other
packages. The 2 below lead on price, speed or conditions; the chart shows all 4." (v3,
B7). A row's name
is its labels, "Cheapest, fastest, fewest conditions"; when the round makes only one team
it is "The only team", with no summary. With two teams or more the board shows, after the rows, a
small chart of every team: price across, finish date up, filled when no other team is both
cheaper and sooner, each point named beside it in words, first names and price ("Mina +
Tomás + Aiko, $4,140"; on the left of a point in the right half, so it stays inside the
plot; hidden on a phone). The plot's accessible name lists every team, the labelled ones first
and then each other point ("Also Tomás Rivera + Aiko Tanaka, $4,700, done …"), and each
point names its team in a `title` on hover. Under them, who was left out and why.

The demo board (`tests/demo.test.mjs`, with the sample members' public data and quotes
in `tests/demo_fixtures.mjs`, clock Mon, Jan 4, 2027, deadline Thu, Jan 14): four
packages; Aiko takes the copy and declines the privacy notice, quoting "I don't translate
legal or medical text."; one team, $4,388, done Fri, Jan 15, one day past the deadline,
with JP's build after Mina's design from JP's own site, and "Privacy notice in Japanese / Nobody
took it." on the slip under it.

Worked by hand, the fixture in `tests/team.test.mjs` (`testHandWorkedTeams`): design by
Mina or Tomás, a build that follows it by Tomás or Ren, a translation by Aiko or Ren;
Mina and Ren attach conditions; deadline Mon, Dec 14. Eight teams, from $3,260 (Tomás,
Ren, Aiko; Dec 15, one day late) to $3,820. Unbeaten: $3,260 Dec 15, $3,460 Dec 14 (Tomás
twice and Aiko, no conditions) and $3,560 Dec 10 (Mina, Ren, Aiko). Cheapest, Fewest
conditions and Fastest go to those three in that order.

## What the board keeps

`get_board_state` returns `round`, so the desk agent can explain it and a later
settlement step can read the chosen option:

- `status` (`asking`, `pricing`, `done`), `asked`, `answered` (members whose agent
  answered, whatever the checks found), `finished` (members done either way), `noAnswer`
  (names of members whose agent gave no answer), and `upToDate`: false when
  the packages or the deadline changed since the round, and then no option can be chosen.
- `answers`: for each member, the sentence sent, `status` and `verdict`, `takes` (each
  with its quote: hours, price, start, finish, whether it meets the deadline, rush),
  `declines` (each `{kind, label}`, with `siteRule` when the member's word list refuses it,
  and, but for an answer recorded under an earlier protocol, `decidedBy` and the `rules` it
  rests on: "Who decided a refusal"), `condition`, `rulesQuoted`, `agentNote`, `agentText` for an unclear answer,
  `problem`, `mismatches` (`{type, said, site}`) and `weekdaySlips` (`{said, day, bySite}`: a right date
  with another day's name, which the card says and nothing else uses).
- `teams`: `nobodyTook` (labels); of those, `notAllAnswered` (someone asked gave no answer
  that stands, or nobody was asked) and `notAsked` (no member was asked about it, such as
  a package no member takes); the number of `combinations`, the `unbeaten` ids,
  `options` (id, labels, price and `priceCents`, currency, finish, `meetsDeadline`,
  `daysPastDeadline`, members, conditions, `notCovered` (each `{kind, label}`, `[]` when
  none), and `work`: each package's member, handle, site address and URL, hours, price,
  start, finish, days past the deadline, `waitsFor` (each `{kind, label, because}`, with
  `because` a list of `request`, `member-rule` and `same-member`) and the `quoteArgs`
  that quote used), `oneMemberCanDoAll`, `noneMeetsDeadline`, `leftOut`, `problems` and
  `chosen`.
- Members' start rules (`startsAfter`) stay inside the round: the answers in the state do
  not carry them.
- Nothing of the settle step: not the private terms, the request to the arbiter or its
  answer. A shared deal's total equals the cap, so the sheet stays on the page.

The members' own words in it are data from another site; the desk's instructions say so.

## What the assistant cannot do

The assistant cannot take payments, pay or hire anyone, sign anything, quote prices,
message members, see the private budget cap or the other private terms, settle terms,
read the term sheet, or ask members' agents from the chat. It has
no tool for a member's network: no agent lists one, and a model that makes one up
gets "unknown tool".

## Private budget cap

The budget cap is asked once, in the Settle step's "Your private terms" box, in a field
with a fixed "$" that takes "3800" or "3,800" and shows "3,800" once the visitor leaves it
(`PrivateBudget.WHOLE_DOLLARS`, `SettleStep.capText`, in US English whatever the browser's
language).
(The request panel has no budget field since step 1b.) Its value lives only in
`js/private-budget.js`, in this tab's memory. Only `js/settle-step.js` imports that
module, and `index.html` loads it on its own. What the client can
give (a later deadline, an upfront share, one round of revisions, portfolio use) lives in
the settle step's fields. The board (`js/board.js`), the round, the team options, the
connector (`js/member-calls.js`), `js/settle-terms.js`, the actions, the bridge and
`site.js` never import `js/private-budget.js` or
`js/settle-step.js`, so no action returns them and no agent sees them. They go to one
place: the arbiter, in the request the approval shows.

`tests/private-budget.test.mjs` fails if the cap or any of the client's terms (the
mandate's field names, the choices' words) appears in any action result (including the
round, choosing a team, and after settling), any model call of the desk or of a member's
agent, any sentence or read sent to a member's site, or any published file; if settling
sends them anywhere but the arbiter, or sends anything other than the text the approval
showed; or if an action module, the board, the connector or `site.js` can reach the
private modules.

## Settling terms

`js/settle-step.js` (page only: see "Private budget cap") shows **4. Settle the terms**
once a team option is chosen and the board is unchanged since the round. It follows the
board through `App.page.listen()`, which the board calls after it shows a round; the
board imports nothing from it and reads nothing back. `js/settle-terms.js` holds the plain
rules: the request, the reading of the answer and the term sheet. The structure and class
names follow `design/mock-settle.html`.

1. **Your private terms**: the budget cap in whole US dollars, a later deadline (none, or
   up to 7, 14, 21 or 28 days: the arbiter moves a deadline in whole weeks), an upfront
   payment (none, or up to 25, 50, 75 or 100%: the arbiter's steps), "Only one round of
   revisions" and "Members may show this work in their portfolios". The cap stands beside what you
   can give. Beside the box's name: "Only Tally House gets these. Members and AI models never see
   them." That it reads them once, and "Keep your cap out of the chat.", are under **Show what it
   carries**, with who decides the figures (`#settle-lede`; p50).
2. When the option leaves packages out, a box to tick: "Settle without Privacy notice in
   Japanese. It stays yours to arrange." Why it is left out is under **Who does what**
   (`SettleTerms.leftOutText()`): "Not covered: Privacy notice in Japanese. Nobody asked took it."
   ("No answer that stands
   takes it" when someone asked gave no answer; "Nobody was asked about it" when no member
   was asked about it, such as a package no member takes; "No member with their own site took
   it" when the visitor's own shop did.) Settle stays off until it is ticked
   (`planning/protocol-v2-proposal.md`, section 2.1). The box is cleared whenever the
   round or the chosen team changes, so the client confirms for each one.
3. **What goes to Tally House**, a stone strip right under the private terms (v3, B1): one
   sentence after the heading, written by code from the body the button sends
   (`SettleStep.sendsSentence`), such as "What goes to Tally House: your team, the deadline Tue,
   Jan 12, 2027, your $3,800 cap and up to 50% upfront.", with "Mina Park's condition" after the team where a member's
   rule goes with the work; which packages, and which one it goes without, are in the box ticked above and
   in the list; under it, one approval line, "Settle terms is
   your approval to send exactly this to arbiter.guildstreet.site.", with Back and **Settle
   terms** beside it. Folded under **Show what it carries**: `POST …/settle`, the same
   facts as a list (`SettleStep.sendsLines`), where Tally House reads from, and the request
   body, exactly as it will be sent (section 3.3): the round's packages in board order with
   their labels and `follows`, `notCovered`, the deadline, each member's site and packages,
   the mandate, and a nonce (`SettleTerms.nonce()`: 16 random bytes from Web Crypto, "Request
   code" in the list). The button sends that text and nothing else. The nonce is made for one
   press: once sent, the next request has another. It is not part of what is asked, for the
   page (step 5) or for the arbiter's limits. A board label the
   arbiter would refuse goes as `null` (the desk's own filter already refuses such labels).
   The arbiter needs a deadline, so a board without one cannot be settled until the
   deadline is set and the members are asked again.
4. **Settle terms** sends it, then checks the signature in this browser with
   `js/verify-receipt.js` and the signing key pinned in `js/arbiter-config.js`, never a
   key read at the time. A receipt whose key id is not the pinned one fails: "Signature
   could not be checked: this arbiter's key is not the one this site was built with. Do
   not rely on this sheet." The page also reads the arbiter's published keys (`GET /keys`),
   only to inform: when their signing key differs from the pinned one, one line says "The
   arbiter at …/keys now publishes a different signing key from the one this site was
   built with. The check above used the built-in key."; when they cannot be read, one line
   says so. Neither changes the check.
5. **The same request is not sent twice.** Once the arbiter answered a request (a sheet,
   or a refusal of its own), Settle stays off for that exact request: "Tally House has
   already answered exactly this request. Change your terms, or choose another team, to
   settle again." An arbiter that could not be reached, or failed on its side (HTTP 5xx),
   may be tried again, and so may a request whose sheet does not give its nonce back (see "A
   sheet whose signature does not check"). After HTTP 429 (too many settlements), one message says which limit
   (v3, B10), with its numbers from the arbiter's message or its `Tally-Attempts` header,
   never typed: for this team's limit, "Tally House has answered 3 different sets of terms
   for this team in 24 hours, so that no one can find a member's private limit by trying
   again and again. Choose another team, or come back then. Nothing was settled."; for this
   address's, "Tally House has settled as many times as it takes from your network address
   in an hour. Nothing was settled."; any other refusal keeps "Tally House did not settle:
   …" with the arbiter's first sentence. When Settle works again is said once, next to the
   button, in the visitor's own time from the arbiter's `retryAt`: "Settle terms works again
   for this team after Tue, Jan 5, 2027, 12:00 PM GMT+9." (or "Settle terms works again
   after …" for the address's limit, which holds every team). Settle stays off until then
   and comes back on its own. The button going off would drop the focus, so it moves to the
   message. Before that, a line under the button says what is left, only when Tally House's
   answer says so (`Tally-Attempts`; the page never counts by itself): "Tally House answers
   up to 3 different sets of terms for this team in 24 hours: 1 left. Sending the same terms
   again does not count." once a guarded team has used one, "Tally House answers up to 5
   different sets of terms about the same member in 24 hours, whoever else is on the team: 1
   left. …" when one guarded member has fewer left than the team, or "Tally House settles up to 30
   times in an hour from your network address: 4 left." when five or fewer are left. The
   street's members never meet the team limit: three are samples, and JP, though real, has no sealed terms, so the limit does not guard him.
6. **A total that is the cap says so.** "You pay $3,700, your whole cap.", whether the arbiter
   shared the budget (basis `budget-shared`: no 2.5% step fitted) or a step landed on the
   cap to the cent. How each came about is under the cut, in its own words (see "How the
   price was set" below).
7. **Why Settle terms is off.** While the button is off, the line under the strip's name, in the
   place of the sentence it cannot write yet (`#settle-what`),
   (`#settle-needs`, which the button names with `aria-describedby`) says what is missing,
   from the same checks that turn it off: "Enter your budget cap, in whole US dollars.",
   "Tick the box above to settle without Privacy notice in Japanese.", "The board changed
   after these answers …", the arbiter's wait after HTTP 429, and "The arbiter has already
   answered exactly this request …". While the request is on its way the button says
   "Settling…" and `#settle-message` under it says "Waiting for Tally House's answer.", in
   that one place.
8. **The answer opens Agreement.** A sheet (deal or no deal) moves the board to its
   Agreement step, which shows the sheet alone; **Back to your terms**, beside a deal's seal, returns
   to the terms. A no-deal sheet has no Back button: its **Change my terms** and **Try another
   team** go back to the Settle and Teams steps. While the request is on its way, focus
   moves to `#settle-message` (a polite live region) which says the page waits. In a live
   run as in the recorded one the page then goes to the sheet's top (`App.scrollToTop`),
   and stops for good the moment the visitor moves it.
9. **The hall's tools settle it, once** (12/23, `js/deal-moment.js`;
   `design/quest-board/p5-deal-moment`, direction B; one act at a time since 12/25,
   `design/quest-board/p43-settle`). When the signed answer comes, the page goes to the sheet and the
   tools hanging on the wall beside the board leave their hooks one after another. The two letters lie
   alone on the sheet. The twine runs from yours to the team's, slack, and is pulled tight. A folded
   slip comes down on it, the string gives, and the slip falls open: the price, 1.8 s in, and nowhere on
   the sheet before that. For most of a second nothing moves. Then the sheet fills from the price
   outwards: the line over the letters, the amounts from the total up, what you pay, the terms. The
   shears cut the sheet along its teeth, and the ladle pours the seal; who signed it and what can be done
   with it come with that. Five seconds (`DealStage.FIRST`), and three for every later deal of a visit
   (`AGAIN`): whoever settles again knows how it goes and waits for one number. For "No deal" (`NONE`,
   1.2 s) the twine is tied at each letter and nothing joins them; the two ends are as long whatever the
   limits were. A no deal without letters is simply there.
   It is drawn on canvases over the sheet that is already there, and nothing is counted up: each part of
   the sheet is held back whole (`.hold-*` and `.is-blank` in `board-world.css`) and shown at its beat.
   The words are in the page for a screen reader from the start, focus goes where it went before, and the
   wax over the team's lowest price never moves. Any key, press, touch or scroll ends it at once and still
   does what it does; one small word beside the seal's place, "Skip", shows that it can be. It is gone
   when the seal is whole, before "Keep this sheet" comes to stand there (12/26), and what comes to
   stand there takes no press for the first 0.45 s. Then every canvas and class is gone. It plays once
   for each sheet (the receipt's id), and not at all with `prefers-reduced-motion`, forced colours, or
   when a picture of it did not load. In a window too low for the letters, the price and the seal
   together, the page goes as far down the sheet as shows them (`DealMoment.place()`).
10. **Keep this sheet** (12/25, `js/keep-sheet.js`, `keep-sheet.css`). One red button beside the seal of
   a deal whose signature checks and that answers the request sent. One press does one thing: it saves
   a page of its own as one HTML file, with its style, fonts, seal and the signed sheet inside. The
   button then reads "Sent to your downloads", with the file's name on the line under it. "Print it", a
   quiet second way, opens the browser's print window on the same page, for paper or a PDF, and the line
   says "Sent to your browser's print window." once the browser says it opens one (`beforeprint`).
   Where it does not say so within a second, as in some apps' own browsers, the line says to keep the
   file and print that; a browser with no print function gets no "Print it". Nothing says the page was
   kept or printed, which no page can know. (Until 12/25 one press could do both, and said nothing.)
   The page has the total, both parties, the amounts, the terms, the work and its days, and under the
   cut the seal, who signed, when, the receipt's number and where anyone can check it. The browser's own
   print command gives the same page while the sheet is open; every other step prints as it is. It is one
   page on A4 and US Letter, with room for one more condition (a recorded run's, which has a line more,
   took two on Letter from Safari; p50). Each
   fact comes from the signed receipt in the screen's words, with the receipt's own "not a contract" and
   the sample profiles. A recorded run's page says so above the amounts, with the day the words were
   recorded and the time Tally House answered. The client's cap is not on it, nor anything worked out
   from it: the page is to be shown to others. No server and nobody else's code. After printing the
   board stands where it stood, at the sheet.
   `#agreement-back` is one element: `sheetNext()` puts it after the two, `putBack()` returns it to the
   sheet's foot before the sheet is cleared.
11. **Every settlement of a visit is drawn as the first one is**: after another team, another
   round, a refusal, no answer, no deal or a recorded run. The step takes hold of the letters'
   place (`#settle-chiro`) when it starts and puts it back in each sheet: a sheet moves it into its
   body, and the body emptied for the next answer takes it off the page, where its id finds
   nothing. `tests/second-deal.test.mjs` compares each kind of answer after a deal with the same
   answer coming first, on a stand-in page that is a tree (`tests/live_page.mjs`): there, unlike on
   the plain stand-in, an element that is thrown away is gone.
12. **A sheet that cannot be drawn is said, not left in silence.** When building the sheet fails (a
   fault in this page, or a signed answer it cannot read), nothing half-drawn stays, and the line
   under Settle terms, which has the focus, reads "Tally House signed its answer, but this page could
   not show the sheet. Press Settle terms again, or download the signed sheet (JSON)." Settle is on
   for the same terms, with a new nonce, and the link is the sheet as it came. When its signature did
   not check, or it answers another request, the line says so and "Do not rely on it." It does not
   say what the sheet settles (`SettleStep.notShown()`).

The budget cap is still asked in two places: the request panel's **Budget cap** and the
settle step's. Both keep the same private value (`js/private-budget.js`), and typing in one
shows it in the other. The request panel's field changes nothing else: no sentence, team
option or ranking reads it. `tests/demo.test.mjs` (scene A) and
`tests/private-budget.test.mjs` type into it and check the mirror, so removing it is a
change to those tests first.

The sheet is headed "Signed by Tally House" (with Tally House's mark; no seal or
stamp) and is built in reading order, the order it shows: what you pay, the amounts
and the terms (side by side on a wide screen), the late-deadline line, what is not
covered, how the price was set with who signed it, the schedule and the fee line
(`SettleStep.renderAnswer`). It shows only the receipt's values (`receipt.request.scope` labels, each member's
packages, `terms`, `publicTotal`, `total`, `notCovered`):

- **Who does what, and when**: each package's member and site address, start, finish and
  what it waited for, in the board's words (`Packages.waitWhy()`), such as "after Landing
  page design (Eddy Lee's own rule)" ("your board" for the board's `follows`, "Eddy Lee's own rule;
  your board agrees" for both, "same member" for the same member's previous package).
- **Amounts**: each member's public quote and agreed amount, the earlier one struck through
  when they differ; the total likewise.
- **How the price was set** (12/24, `design/quest-board/p11-letters`). In plain words
  (`js/price-words.js`), one set for each way the price can be set, and nothing where it would
  not be true. The first line, under "Deal", says what you pay and what each side got: "You pay
  $3,726, which is $74 under your cap. The team gets no less than its lowest price." Under the cut
  stand two opened letters (`js/letters.js`), "The team's lowest price", its sum under wax that says
  "sealed", "you never saw it", and "Your cap $3,800", "the team never saw it"; a string joins them,
  and the price hangs from it on a slip. The number under the wax is not in the page, nor in the
  receipt: "sealed" is all the eye and a screen reader get. A letter is read what it is, its sum, who
  never saw it, though the sum stands on top.
  - How the price came about is said in three steps, in this order (`design/quest-board/p13-polish`;
    people who read it for the first time stopped at "Halfway, to the nearest 2.5% step, is 10% off the public
    quotes."): over the letters "Only Tally House read both letters. It set the price."; on the slip,
    under the sum, what the price means, "About halfway between two private limits."; under that,
    smaller, what it was worked out from, "10% off the public quotes. Discounts come in 2.5% steps."
    The discount stood first until 12/26 and made a coupon of it (`design/quest-board/p53-ten-seconds`).
    "Halfway" is never said as exact. That the step nearest halfway
    always lies between the two limits is a property of the arbiter's `splitPrice()`, and tested.
  - The price is the cap to the cent: it is not said to lie between the two, but "Halfway between them,
    rounded to a discount step, comes to your cap.", on the slip "Your whole cap.", and your letter says "now the price, so it is on
    this sheet". It does not say the team sees it: the site sends the sheet to no member.
  - A cap above the public quotes: "Your cap covers the public quotes, so Tally House started from
    them.", on the slip "About halfway to the team's lowest price.", and the right side is an open sheet with the quotes, not a
    letter.
  - The budget shared (basis `budget-shared`): "No 2.5% discount step fell between them, so the price
    is your cap." Your letter shows the cap, "now the price, so it is on this sheet", and the slip hangs
    from your letter and a nail, not from the team's letter.
  - Halfway rounds to nothing off: the price alone, with the reason.
  - A member's site with no terms that Tally House can open (`sealedTerms` "none" or "other-arbiter" in
    the receipt; JP's, or a visitor's own shop): the price alone, and that fact: "Eddy Lee's site has no
    terms sealed for Tally House, so the public quotes are the price." The page does not say what
    a person would accept; JP is a real one. Only a lowest price that was sealed is called sealed.
  - "No deal": the two letters with loose string ends, only when "A larger budget" is one of the
    arbiter's hints; for any other reason nothing is said of the price. With a site without sealed terms on the
    team: "The public quotes come to more than your cap. Eddy Lee's site has no terms sealed for Tally
    House, so nothing can come off."
  - One member: her first name in the team's place ("Mina's lowest price").
  - The price on the slip is the sheet's one large number; the total in the table is as large as the
    public total beside it.
  - A sheet whose signature does not check, or that answers another request, has none of it.
  The arbiter's own signed sentence (`receipt.discount.text`) stands whole under **How it was
  checked** ("How Tally House put it: …"), with one line on what the price gives away ("The price
  tells you a range for the team's lowest price, never the number itself.") and a link to Tally
  House's table, "What each side can learn". A version 2 receipt has no sentence and no picture.
  The words are ordinary text; only the things under them are drawn, on one canvas, one art pixel to
  one canvas pixel, placed by where the words are and drawn again whenever their room, an art pixel or
  the fonts change. Where the slip does not fit between the letters it hangs under them (a phone), its string from
  the middle of each letter's foot, then the seal, the signature's two sentences at its two sides, and
  "How it was checked" under it. A phone's rows also stand closer, so that at 390 x 844 a live run
  shows the seal and who signed without scrolling (12/24, `design/quest-board/p15-touchup`). With text set much larger than usual the two sentences go under the seal.
- The wax over the sealed sum keeps its lit pixels on its rim, so every pixel of "sealed" has 4.5:1 or
  more (it is drawn a row higher than it stands over its foot for the same reason).
  `design/quest-board/p11-letters/tools/sweep.mjs` measures every case in a real browser from 320 to
  2560 px.
- The terms: the deadline (the requested one struck through when it moved), and the upfront,
  revisions and portfolio texts as the arbiter wrote them. One the arbiter changed starts "You
  allowed this:", where the request sent allows it (`SettleTerms.allowed()`; the arbiter changes a term
  only within what the client can give, so a sheet that answers the request always does), and
  "Changed:" on a sheet not to rely on. The receipt does not say what a changed term was before. The price is in the amounts and on its slip,
  and is not said a third time here. A moved value reads "was ~~Thu, Jan 14, 2027~~, now Thu, Jan
  21, 2027": the words "was" and "now" are on the page, so a screen reader and a copy of
  the text read the earlier and the agreed value, not a range of dates. A deadline moved by no
  more days than the request gave starts "You allowed this:" too; on a sheet not to rely on it
  reads "was …, now …" alone.
- On a screen narrower than 640 pixels each table row becomes a short list, each value
  beside its column's name (`data-label`), so no word or address is split. On wider
  screens a cell breaks a word only when it cannot fit at all. When the last package finishes after the requested deadline,
  one line says so: "The last package finishes Fri, Jan 15, 2027, after your deadline,
  Thu, Jan 14, 2027, so the deadline moved to Thu, Jan 21, 2027, within what you allowed."
- Tally House may move the deadline **further than the work needs**, and means to: it takes the
  fewest changed terms, then the lowest total, then the earliest deadline (its rules, "How it
  decides", 3), and a later date can lower the price, since a rush fee falls away or a member's
  own terms give a discount for spare days. In one real run (12/24) the work ended Jan 19 and the
  date moved from Jan 7 to Feb 4: at Jan 21 the same terms gave no deal, and with half upfront
  too, a dearer one. The Deadline row then says so: "You allowed this: was …, now …. An earlier
  date, with these other terms, meant a higher price or no deal.", or, one week past a date the
  work fits in, "Your own date, with these other terms, gave no deal." The line above then stops
  at the work's end and gives it as no reason (`SettleTerms.movedFurther()`).
  `tests/deadline-why.test.mjs` settles each earlier date to check that the sentence is true.
- "Not covered: Privacy notice in Japanese.", then the arbiter's sentence without its own
  "Not covered:" start, and with "it" for the kind it names ("the Translation package"), since a
  translator may be on the team for another piece: "Nobody on this team takes it. It is not part
  of these terms." The signed receipt keeps the arbiter's words. The sheet does not name the sample profiles; the page's foot does.
- "Anyone can check the signature.", beside the seal, which hangs from the
  price's slip (who signed is the letterhead, in one window with the price and the amounts at every
  size), and at its other side, folded under **How it was
  checked**: the result of the check in this browser (with the key's id), a download of
  the signed sheet as JSON, and how anyone can check it (the arbiter's `/keys` and
  `verify.js`, or `POST /verify`). A check that failed and published keys that differ are
  said in the open, not folded.
- When a package's start or finish on the sheet differs from the chosen option's, one line:
  "Dates on the signed sheet differ from this option's: the arbiter dated it from Eddy Lee's
  site on its own clock." (section 3.6). The sheet's own dates are shown either way.
- At the foot: "Guild Street takes no fee. Payment and contract stay between you and each
  person. This sheet is a record of agreed terms, not a contract."

A sheet whose signature does not check, or that does not answer the request sent (another
deadline, packages or team), looks unsettled: darker paper, no letters, no seal, no line about
fees. The two are said apart, because the signature is checked first and either can be so:
one that checks on a sheet for another request is still Tally House's. That sheet's title is
"Not this request", its letterhead "Signed by Tally House", its id line "Issued by …",
its first line "Tally House signed this sheet, but for another request: its deadline,
packages or team differ. Do not rely on it.", and its signature line "Anyone
can check the signature." A sheet for the same deadline, packages and team that does not
give back this request's nonce is shown the same way, with the first line "Tally House signed
this sheet, but it does not give back your request's code, so it may answer an earlier request.
Do not rely on it. You can settle again.": the receipt does not state the cap or the
allowances it was settled with, except the cap when no 2.5% step fits, so an older one, for
another cap, would otherwise pass (`SettleTerms.matchesRequest`).
An arbiter from before `POST /settle` took a nonce signs such a sheet too. When the signature does
not check, the letterhead reads "Not verified as from Tally House, the arbiter"; the title
is "Not verified"; the id line reads "Unverified
sheet, said to be issued by arbiter.guildstreet.site, Dec 15, 2026, 4:56 AM GMT+9"; the first line is "This sheet says “Deal”, but its
signature did not check in this browser, so nothing on it is confirmed. Do not rely on
it."; the signature line is "Not verified: the signature did not check in this browser"
with the reason; and the download reads "Download the sheet as it came (JSON)". No deal
shows "Not on these terms. The arbiter's answer names no one's limits, yours or the
members': only the kinds of change that might help.", the arbiter's hints as it wrote them,
"Not covered", the signature check, and **Change my terms**, the one red plank of that sheet, and
**Try another team**. A refusal shows "Tally House did not settle: " and the arbiter's own message (for too many
attempts, the wording in step 5); an arbiter that
cannot be reached gives "Could not reach the arbiter at 127.0.0.1:8090: it is not running,
or it does not let this page call it. Nothing was settled."

Scene A on the demo board (`tests/demo.test.mjs`, the real arbiter's `settle()` on the
scene's members): cap $4,500, up to 7 days later. The sheet: Landing page design, Mina
Park, Mon, Jan 4, 2027 to Fri, Jan 8, 2027; Landing page build, Eddy Lee, Mon, Jan 11, 2027 to
Fri, Jan 15, 2027, after Landing page design (Eddy Lee's own rule); Japanese landing page copy, Aiko
Tanaka, Mon, Jan 4 to Wed, Jan 6, 2027; $1,400, $2,448 and $540 as quoted, total $4,388;
"At the public quotes: Eddy's site has no terms sealed for Tally House, so the public quotes
are the price."; deadline was ~~Thu, Jan 14, 2027~~, now Thu, Jan 21, 2027; "Not
covered: Privacy notice in Japanese."; signature checked.

JP's page is Eddy Lee's own page (T29: a real member, `sample: false`), and he runs the arbiter, so JP has no private
terms (`members/private/jp.json` does not exist) and his site publishes no
`sealed-terms.json`: any team with him settles at the public quotes. A test settles scene A from the files the generator wrote under
`sites/members/` (with the local development keys; skipped without them) and gets the
same $4,388, due Thu, Jan 21, 2027. The tight-budget scenes therefore put Tomás (sealed
terms) on the front end: Mina's design, Tomás's front end (Mon, Jan 4 to Thu, Jan 21,
2027, $2,200) and Aiko's copy, $4,140 at the public quotes, due Mon, Jan 25, 2027. With a
$3,800 budget and up to 50% upfront the sheet reads "You allowed this: 50% of each member's amount
is paid before work starts.", "… in steps of 2.5%: 10% off every public quote." and
$1,260, $1,980 and $486, total $3,726; with
$3,700 the budget is shared ($1,251.21, $1,966.18 and $482.61) and the sheet says the
price is your cap. The working is written out in `services/arbiter/tests/settle.test.mjs`.

### The contract with the arbiter

`tests/contract.test.mjs` (`planning/protocol-v2-proposal.md`, section 3.6) runs a whole
round on the desk (`MemberRound`, with each member's `get_profile` and `quote_work`
answered by the member sites' rules module) and the arbiter's `settle()` on the same
member data and clock, through the settle step's own request builder. For every option it
settles, every package's member, start, finish and what it waits for (and why) must equal
the signed receipt's, and each price too when no term changed. Cases: scenes A and B
(scene B with Tomás on the front end, since JP has no sealed terms),
scene A with the board's `follows` as well, members with two packages, and 200 random
boards (random kinds, sizes, `follows`, members' `startsAfter`, time zones and working
days, packages nobody took): about 600 options and 1,400 packages, where the arbiter must
also find a deal exactly when the option finishes within the four weeks allowed. Last, the
desk's label filter and the arbiter's label rule on the same labels.

## What left this browser

The panel under the settle step lists every request the page's own code sent on this
visit, oldest first, each with its time, what it was, where it went and exactly what it
carried. On a narrow screen (640px or less) each request becomes a short list, with each
column's name above its value; on a wide one the time stays on one line:

- each sentence to a member's agent, from `js/member-calls.js`, noted as it is sent, with
  where that agent's model calls go: "Mina Park's agent (localhost:8081), run in this
  browser; its model calls go through Guild Street's relay (127.0.0.1:8090), paid for by
  Guild Street" with no key, or "Mina Park's agent (localhost:8081), run in this browser
  on your AI key" with your own account (`MemberCalls.modelRoute`,
  `SettleStep.agentDestination`);
- each read of a member's site through its bridge (`get_profile`, `quote_work` and the
  arguments as JSON), noted in `MemberCalls.read`;
- each request to the arbiter: the settle request body, exactly as sent (it holds the
  client's private terms), and the read of its public keys, each with the HTTP status.

It is a record of what the page's code sent, not a summary. It does not list three other
kinds of request, and one line in the panel names them: "Not listed: while each asked
member's agent decides, it runs in this browser and reads its own site through that site's
bridge (its profile and quotes); the runtime loads each asked member's agent files from
their site; and the model calls of the assistant and of members' agents go straight to your
own provider, on your key, or, when you have added none, through Guild Street's relay to its
AI provider, and may go to a second one when the first does not answer. None of them carries your budget cap or what you can
give." The
member agents' own reads happen inside the runtime, which the page does not watch; listing
them would need a runtime change.

## The one notice

Three members in the directory are sample profiles (`sample: true`: Mina, Tomás and Aiko).
The fourth, JP, is Eddy Lee, the person who made Guild Street (`sample: false`, T29, decided
12/15). The cards do not mark any of them: the candidate cards, the approval, the answer
cards and the term sheet show names and site addresses only. The board's foot says it once,
plainly and on every step, as `docs/10-impact-plan.md` section 7 asks, in the words that are
true now (the street's own foot says it once on the first screen, in the design's words:
"Mina, Tomás and Aiko are sample profiles, made up to show how Guild Street works: their
names, work and prices are invented, and no one has hired them. Eddy, the fourth shop, is
real: he made Guild Street, and his rate and rules are his own." The two views never show
together):

> Mina, Tomás and Aiko are sample profiles I made up: their names, rates and rules are
> invented, and no one has hired them. The fourth shop is mine: I am Eddy Lee (Jungpyo Lee),
> I made Guild Street, and my rate and rules are real. Code computes every figure.

His legal name is written here and nowhere else: his name everywhere else (cards, board,
signed sheet, receipts, his own page) is "Eddy Lee", and the strip and cards show "Eddy".
The notice claims nothing about hires or clients for him.

The rest of the notice is one press away, under **About this demo** (J8: the fixed
notices became one line and a link):

> Guild Street has no users yet. During the challenge I run the arbiter, Tally House; its
> code is public at github.com/leejpsd/guild-street, and it keeps no one's terms (it only
> counts settlements, so no one can find a limit by trying again and again). Code computes
> every price, hour and date from the members' pages; no AI model produces a figure.
>
> Guild Street takes no fee. The arbiter signs a record of agreed terms, never a contract.

Which model the assistant and members' agents run on, and who pays for it, is said under
the conversation and in "What left this browser" (see "The v2 board").

`tests/team.test.mjs` checks that exactly Mina, Tomás and Aiko are samples and JP is the
one real member (and that his data file, generated page and directory entry agree), so the
notice cannot go stale unnoticed. Each sample member's own page and the submission text say
it too.

## The first screen

The page opens on the street from `design/v2/first` (D2): the title, "A street, not a mall.",
the notice board, the guildmaster with his fixed line ("Pin it. Each shop's site answers."), the
four sample shops whose address boards link to their own sites, Tally House, whose sign reads
"Tally House · splits the difference" (v3, A4: the fact the agreement states, "Settled
halfway between…"; a review's "sets the price" read as a central price-setter) and links to
the arbiter, the empty lot ("Open a shop", kept
against the design's A5; since T28 part B a place to build your shop, see "The lot"), and the
foot's sample notice. The street is
`street/`: `layout.js`, `folk.js` and `pix.js` are the design's files, unchanged; `world.js` is
the design's with T28's engine patch (the pine shingle roof; the lot's stakes gone once your
house stands); `street.js` is the design's, with the shops, signs and Tally House's address read from this
site's generated files (`js/directory-data.js`, `js/arbiter-config.js`), so local and
production builds point at the right sites, and with `--px` set on the street instead of the
page's root; `street.css` is the design's with every rule under `#street`, so the board's
styles are untouched. The fonts and the wood are the ones `fonts/` and `assets/` already hold.

- **The sheet's field** (12/23): the recorded request is read whole on the first screen. The
  field takes a ruled line at a time as its words need them, two at the least and four at the
  most, then scrolls (`street.js` `growField()`, run again when the page puts words on the
  sheet, `StreetPanel`'s `filled` hook). It never takes more than the bare planks hold: the
  layout's `room`, in art pixels. To make room the lines are 10 art pixels apart on a wide
  screen (14 on a phone) and the type 7 art pixels (16px at the least), the phone's sheet has
  one art pixel less at its head and foot, and the phone's three notes and tally stick hang a
  little lower on the same board. Where the art pixel is small (`data-fine`: under 2px wide,
  under 1.3px tall) the lines keep about 19px; in a wide window with an art pixel of 1.6px
  (1536x730 or 1366x768 at 125%) the sheet has no room for four lines, and the field shows
  two and scrolls, as before.
- **The board's other papers** have no words: they are drawn scraps. The two that had ("Each shop's
  own site answers.", "Tally House splits the difference.", 12/24) gave way to the one line under
  the name, which says it before the board is reached.
- **One note** (p42, 12/25; `js/street-panel.js`, `street.js` "the sheet's motion"). There is one
  sheet, one question and one "Pin it". A panel used to drop from the top for the example, with the
  same question and a second "Pin it" beside the sheet's own, still empty: a first visitor pressed the nearer
  one and got the empty-field hint. Now the sheet itself unfolds over the planks when the visitor
  uses it (`.stage[data-open]`, `layout.js` `board.spec.open`): type of 19px on four ruled lines at
  1440, 16px on seven on a 390 phone, the line that names the model under them, "Pin it" at the foot.
  - **The example** writes itself on the sheet, a line at a time (170 ms each, a clip over words that
    are in the field from the start, so "Pin it" can be pressed at once), and focus goes to "Pin it":
    on a phone no keyboard comes up. It is offered by the note on the board, and on the unfolded
    sheet by "Use an example" while the sheet is empty.
  - **The visitor's words are never replaced**: the example is written on an empty sheet only. With no
    AI model on, "Use the recorded request" puts their words aside and becomes "Put my words back".
  - **Folding**: an empty sheet folds back when focus leaves it, and the example note shows again.
    With words on it, it stays unfolded. Esc takes what the page wrote off again, folds the sheet and
    gives focus back to what was pressed: the example note, or the plank under the visitor's shop
    (also for the card's button and the shop view's, which are gone by then). The visitor's own words
    stay under Esc.
  - An empty "Pin it" unfolds it and says "Write the job in a sentence, or use the example.".
  - The ids `#pin`, `#pin-form`, `#pin-q`, `#pin-close`, `#job`, `#job-msg`, `#run`, `#go` and `#say`
    went with the panel: the field is `#sheet-job`, the button `#pin-it`, the line under the field
    `#sheet-note`. `#example` and `#yours-asked` are on the sheet.
  - Under reduced motion the sheet shows its end states at once.
- **A house wakes** (p42, 12/25; `world.js` `wakeOf()`, `street.js` "a house wakes"). The pointer on
  a house or its sign, and the keyboard's focus on the sign alike, wakes it: lamps lit and the door
  ajar at once, awake 0.13s later. Mina and Aiko come to the door, Tomás to his bench, Eddy's forge
  flares and throws sparks (he is a real person: no drawn face stands for him), and at Tally House
  every window lights, the two halves of the tally over its door close and the clock's long hand goes
  once round. It is the same house drawn again by the same code with `wake` set, and only the pixels
  that changed are laid over the street, so it keeps the street's pixel and whatever stands in front
  stays there. No sound. Under reduced motion it is awake at once and still. The empty lot answers in
  its own way (`lot.js`).
- **The sky holds its words** (p44; `skyFor()` in `street/scale.js`). On the tall street the title and
  its line stand between the window's top and the hedge. On a phone the sky is 128 px; a tablet's art
  pixel is 2.5 to 3.5 CSS px, so its title and hedge are larger and the sky is up to 172 px (at 768
  and 820 the line used to run into the hedge). Checked in 34 windows from 320 to 1024 wide, in
  Chromium and WebKit; `tests/pixel-scale.test.mjs` holds the measured numbers.
- **A house is walked into** (p44, 12/25; `street/walk.js`, `street.js` "walking in"). A plain press on a
  house or its sign, or Enter on the sign, is the browser's as before: the page is asked for at once.
  While it comes, the street's camera goes to the door (520 ms), and the address carries `#walk-in`, so the
  member's page opens on the same view of the same door (`members/street/walk-in.js`) and settles in 640 ms,
  the street drawing back over the room. At the door an art pixel is a whole number of device pixels, 132 of
  them the window's height (`near()`, the same line in both files); between the two ends the picture is
  scaled freely, nearest pixel, never blurred. A new tab or window, a middle or right press, and
  `prefers-reduced-motion` get no camera and no mark. The street is whole again on `pagehide`, after 6
  seconds if the page never comes, and stands where it was when the visitor comes back. The way to a house's
  site is opened (`preconnect`) when a pointer or the keyboard reaches it. Tally House opens as before.
- **The status line** says which run "Pin it" starts (`js/model-access.js`): "Read by an AI
  model.", or "No AI is on, so this replays a recording." with "Use your own AI" when none is available
  (a live run's line shows on the unfolded sheet only). While the assistant boots it says "Checking
  for an AI model…". Text the visitor types during that check is never replaced: if the run turns
  out recorded, their text stays in the field, the line says "No AI is on, so this can't run here.",
  "Pin it" marks that line and does not start the recording under it, and "Use the recorded request"
  is offered beside it (D2b, QA defect 6).
- **Two views, one page** (`js/front-door.js`): "Pin it" shows the board in place of the
  street (`body[data-view]`, and `#board` in the address); the board's "Guild Street" and the
  browser's Back show the street again. **Nothing on the board is lost**: it is the same page,
  and "Pin it" with the request already on the board goes back to it without sending
  anything. A different request in a live run is sent to the guildmaster like any new chat
  message, and the board follows it as it does now. Without scripts the board shows, as
  before, under a line that says the page needs JavaScript; `js/early-press.js`, a plain
  script first in `<body>`, picks the view before the modules run, so the board does not
  flash first.
- **"Pin it" before the code has loaded** (QA 12/24, defect 2). On a slow connection the sheet
  can be pressed about a second before the page's modules are there. The browser then sent the
  form itself: the page reloaded as `/?job=…`, with whatever was typed in the address. Now every
  form in `index.html` is `method="dialog"`, which does nothing outside a dialog, scripts or
  not, and the request's fields have no `name`. `js/early-press.js` stops any form no code has
  taken yet and holds a press of "Pin it": the line under the field says "The page is still
  loading. No need to press again.", and the panel acts on the press once the run is known
  (`StreetPanel.actOnHeld()`), through the same checks as a later press. Typing after the
  press, or going to another view, lets go of it. `index.html` has no inline script or handler,
  so a content security policy needs no exception for one. `tests/early-press.test.mjs`.
- **"Pin it" carries the sheet over** (12/23, `js/pin-moment.js`). Where the browser has View
  Transitions, the board's wall comes up in front of the street after the nail, the visitor's
  sheet goes to its place and opens there: 0.57 seconds after the nail's 0.32. A key, press,
  touch, scroll or Back ends it at once. In other browsers, and with `prefers-reduced-motion`
  or forced colours, the view changes at once, as before. The page and the focus are the same
  either way.
- **The board's pictures come before the board** (`js/board-art.js`): asked for once the street
  stands and is idle, about 100 pictures, 65 kB, their names read from the style sheets' own
  text, and with them the fonts the page declares. "Pin it" waits for them, at most 1.2 seconds, so a first visit never shows bare planks.
- **"Ask the guildmaster"** (Stage 1 conformance, 12/15): a small wooden plank beside the
  guildmaster (`index.html` `#ask-gm`, a real `<button>` with `aria-controls="assistant"`;
  `street.js` `placeAsk()` puts it right of him, else left of him, else under his feet, clear of
  the signs, the board's question and his line, inside the window; `street.css` hides it while
  the panel is open, like his line). Pressing it (`FrontDoor.askGuildmaster()`) shows the board
  with his conversation open, his name at the top of the window and the message box focused,
  with no motion. With no AI model available it also opens AI model settings, and the board's
  recorded run does not start under it; when the chat is off (a recorded run is on the board)
  it does what "Use your own AI" does. The organizers' Stage 1 check found the chat's message
  box hidden on the street and failed `page.runs`; it now presses this button (it names the
  hidden chat column) and reaches the box. `site.js` `dressColumn()` also marks the runtime's
  controls for that check with `data-agent-check`: `#ns-key` `key`, `#ns-apply` `key-save`,
  `#ns-input` `input`, `#ns-send` `send` (`AssistantMount.CHECK_MARKS`). The video's path,
  "What needs doing?" then "Pin it", is unchanged.
- **The live run**: "Pin it" puts the request in the board's request field and sends it
  to the guildmaster as the visitor's chat message, exactly as typing it in the chat does
  (the runtime's own input and Send), so the desk records it with `set_request` (checked
  against the visitor's words) and the scoper splits it.

**"Ask the guildmaster", on the board** (12/23): where the open form is first on the board, its
heading and the line under it stand 16 art pixels in, beside the board's lantern. With the AI
model settings open the guildmaster's plank is taller than the window, so it grows with them and
scrolls with the page (the row under the board takes the height; the board does not move); closed
again, it is held to the window as before (`board-world.css`).

## Which run "Pin it" starts

`ModelAccess.decide()` (`js/model-access.js`), after the assistant has booted:

| The page has | Run |
| --- | --- |
| `?recorded` in the address | recorded, whatever is available (for review and filming). The page does not look for an AI then, so under the field it says "This link replays a recording." with **Try it live**, the same page without `?recorded`; "No AI is on, so this replays a recording." is for a page that looked and found none |
| the visitor's own key (`engine.byokKey`, not the site's router) | live, on their model |
| Guild Street's relay (`engine.publisherFundedLLM`) and its `GET /llm/v1/models` says `relay.available: true` | live, on the relay's model |
| the relay off: no provider key on the server, today's allowance used up, an error, or no answer to two requests (2.5 and 4 seconds) | recorded |
| no runtime, the runtime's mock, or no key and no relay | recorded |

The relay's `/models` read costs nothing and carries nothing of the visitor's. It does not know
the relay's limit per address: a visitor over it gets the relay's own sentence in the chat. So
when the relay refuses a model call after `/models` took the run (over its limit per address,
502 from the provider, no answer; `ModelAccess.relayRefused()` on the runtime's trace), the board
says so once, in `#relay-down` (v3, B8; a polite live region: `role="status" aria-live="polite"`).
The chat's own line for the same refusal ("⚠️ Too many messages from this address…", which the
runtime adds as a bubble) used to show beside it, because a message from the street's Pin it
unfolds the conversation (QA v3, defect 1). v3b: after a refused model call
`RecordedRun.pointChatAtNotice()` watches `#ns-msgs` (a `MutationObserver`, for 20 s at most) and
the runtime's "⚠️ …" bot bubble becomes "No answer. See the notice at the top of your board." The
runtime is not touched; the visitor's own bubbles and the guildmaster's answers are never changed.
`FrontDoor.showNotice()` brings the notice into the window when it is out of it (a message sent
from the chat while the page is scrolled down), at once, with no focus move. Which limit comes from the relay's
`Guild-Relay-Limit` header, or from the first words of its sentence with a relay that
does not send the header (`ModelAccess.RELAY_SENTENCES`; `not-configured` names no limit, so it
gets the "Can't reach the AI now" sentence below); when, from its `Retry-After`
added to now, in the visitor's own time (the desk's runtime keeps both headers in the trace,
see "Runtime changes"). The time is rounded **up** to the next whole minute
(`RecordedRun.timeText()`), so trying again at the time shown works, and "in about N minutes"
(`RecordedRun.waitText()`) counts to that same minute, with "in about a minute" at the least; it
never says "in under a minute" (v3b, QA defect 4). For example: "**Too many requests from your network address.** Try
again at 5:15 AM, in about 6 minutes. Until then, see the recorded run in a new tab, or use
your own AI." ("Your network address has used today's free AI on Guild Street. It resets at
…", "Today's free AI on Guild Street is used up. …", "Guild Street's free AI is busy. Try
again in a few seconds, …"); with no `Retry-After` no time is said; any other failure, and a
relay with no key, says "**Can't reach the AI now.** See the recorded run in a new tab, or use
your own AI." Every one of them ends with both ways on (QA 12/23, F5). Once the relay answers a
call again (`js/relay-calls.js`: one that started after the failed call did, or, after one of the
relay's limits, after the refusal), the notice reads "**The AI is answering again.** One call to it
failed at 2:05 PM. If an answer is missing, ask again.", without the two ways on
(`RecordedRun.sayAnswering()`). It stays, because the chat and the members' cards point to it, and
a later failure brings the full notice back *(2026-12-24)*. The link opens `?recorded#board`
in a new tab, so the visitor's board here stays as it is, and a visitor behind a shared address
still sees the keyless run (D2b, QA defect 4).
"Use your own AI" (on the street, in the banner and under the chat) opens **AI model settings**
in the guildmaster's column, after taking `?recorded` out of the address; saving a key there
reloads the page on the board, which then runs live.

## The recorded run

A visitor with no model (T31, docs/11 section 1) gets the same board, run by the same code,
replaying only the AI's words from one real run of the video scene
(`recordings/scene-one.json`, `js/recorded-run.js`).

**What is replayed, word for word:** the splitter's four work packages (`set_work_packages`) and
each member agent's answer to its sentence, under that run's request (the example note's sentence)
with the deadline the desk recorded for it (`set_request`). The
recording has the AI's words for that request only: when the board's request is edited, the
replay stops (see "Labels"). **What runs live:** the board's code (the page's own checks on
the replayed request and packages, the members found, the sentences, the parsing and checking
of each answer, the team options, the Settle summary), a read of each asked member's own site
through its bridge, and Tally House: the settle request goes to the arbiter as in a live run,
and a real signed sheet comes back, checked in the browser.

**Where the recording comes from.** One real run, on one day, on the site's own free AI, in a
browser with a fresh profile and no key. One command makes it again:

```shell
PLAYWRIGHT_CORE=<folder of playwright-core> node sites/desk/recordings/record-run.mjs
```

`recordings/record-run.mjs` opens `https://guildstreet.site/` (or the address given), presses what a
visitor presses, from the example note to Tally House's sheet, and writes everything that run gave to
`qa/recorded-run/<day>/run-<n>.json`: the request, the packages and deadline the desk recorded,
each sentence sent and each answer, what every model call wrote as it came over the wire, each
member site's reads with their results, the settle request with the visitor's own terms, the signed
sheet, and which of the page's files were the same as this copy's. It notes them and edits nothing.
A reply whose stream names no character set (the relay's second provider's) reaches it misread by the
browser's tools, though the page reads it rightly; `recordings/wire-text.mjs` has the very bytes back.
Runs 2 and 3 of Dec 25, 2026 were noted before it did so: their files show "Tomás" as "TomÃ¡s" under
`modelCalls`, are left as they were written, and are read back the same way when the recording is built.
It needs Playwright, which this repository does not depend on.

**Which run is kept.** The rules are code (`recordings/scene.mjs`), held to every run alike: the
example's request with a deadline 28 days away; every word from the one model the recording names (the
relay may have a second provider); the four packages; all three members answer and
each answer stands; Aiko's agent declines the translation itself, quoting her rule; the team Mina,
Tomás and Aiko costs $4,140 and settles at $3,726 for the scene's terms ($3,800 cap, up to 50%
upfront); and Mina's agent does not say that the Japanese text must come from the client, which
some runs do and which is wrong here, since Aiko writes it. The command makes runs until one meets every rule
(8 at most, `--runs` changes it), and stops at once when a run breaks off or a quota refuses it.
A run that breaks a rule is not settled. `--instead "why"` sets the kept run aside for a reason a
person gives, and makes more. Every run of the day stays in the folder, and `runs.json` beside them
lists each with why it was kept or not; the recording carries that list (`source.runs`), and "How it
was recorded" on the page says how many runs were made and which one it is.

`recordings/make-recording.mjs` builds `scene-one.json` from the newest day's kept run; the command
above ends with it, and alone it needs no browser and no network:

```shell
node sites/desk/recordings/make-recording.mjs   # rebuild scene-one.json from the kept run
```

It copies the words and writes no model text of its own. It refuses to write unless the run meets
every rule; the board accepts the packages and writes the run's own sentences from them, byte for
byte; each answer is what the model's reply said on the wire; and the board's real round, over the
run's answers and reads, reaches the run's own verdicts, takes, declines and who decided them,
quoted rules, conditions and teams. `tests/recorded-run.test.mjs` fails when the file is not the
script's output byte for byte, so it is never edited by hand.

**Dates.** A replayed answer states that day's dates ("start Fri, Dec 25"), and a member's
site quotes from today, so a replayed answer cannot be checked against today's quotes. The
board's dates count from the recording's day (`App.recordedDay`; the clock, `App.now()`, is not
moved), so the deadline and the sentences are the recording's, and the round checks each
answer against the recorded site reads of that day. Each of those reads is used only after the
member's live site, read now without the dates, gives the same figures for everything that does
not depend on the day: hours, rate, price, currency, packages, start rules, working rules and a
label rule's refusal (`RecordedCalls.changes`). A site that changed since leaves that answer
"Not checked", saying what changed. A working rule the member only **added** since is no such
change: the recorded answer was given under that day's rules, and the board reads it against
them. The answers' line then says so ("Since the recording, Aiko Tanaka's site added “I write
copy in Japanese only.”"), so nobody takes the answer for one given under the new rule, and the
quotes, asked again with the recorded labels, still show it when the site would now refuse that
very work. Tally House settles today: the request carries the
recording's four weeks from today (`SettleStep.deadlineToSend`), "What goes to Tally House"
says so ("Fri, Jan 29, 2027: 28 days from today"), and the sheet's dates are today's; the band and its fold say which dates
are whose, so the sheet does not repeat it. The price does not depend on the day: $4,140 public, $3,726 settled at 10% for the recorded terms
(`tests/recorded-run.test.mjs` settles it with the real arbiter code on a January day).

**Labels.**
- The band at the top of the board: "Recorded run", one line, **Next step**
  with what it does, the page's one **Use your own AI**, and **How it was recorded** (folded:
  the run's day, address and model, how many runs were made and which one it is, from the
  recording's `source`; the recording's own deadline and this page's, which dates count from which day, and what is live; it opens over the step's
  tabs and heading, so it folds again when the visitor goes on, by Next step or any change of
  step: `App.foldHow()`). Under the line, always
  visible and not folded, one sentence: "The AI's words were recorded on Tue, Dec 29, 2026; member
  sites and Tally House answer live, today." (`RecordedRun.whatText()`, `#replay-what`):
  one line from 1340 px at every outcome, two or three below that. At the video's size
  (1536x864) that one line keeps the line beside the seal in the window when the
  agreement opens. When the sheet stands, the same sentence ends for what it is
  (`RecordedRun.ANSWERED`): "… answered live, just now." for a deal and no deal, "… this sheet is
  not verified as from Tally House." and "… Tally House signed this sheet for another request."
  There is no second line then: with "This price is not from the recording: Tally House set it
  live, just now." beside it, people who saw it for the first time could not say what was recorded. The sentence stays
  in view all the while the settlement is performed.
- **The run's status is said there and nowhere else** (12/24). The band is in view at every
  step, so the steps say only what they alone know: the day over a sentence ("Was sent on Tue,
  Dec 29, 2026:", which its `due 2027-01-26` counts from, while the request above counts from
  today; "Not in the recording:" over one the visitor's change made, `App.askLabel()`), what the
  button does, how many answers were checked now. The one repeat is `#result-recorded`, on a
  phone's agreement only, where the band has scrolled away: over a deal's two letters, where the page
  stops for the settlement, and at the head of any other sheet (`SettleStep.putBack()`). `tests/what-now.test.mjs` holds
  the list of sentences that left the steps and the place of each one's fact.
  It has this one shape from the first step, so Next step never moves; on desktop widths it
  sticks to the window's top, on a phone its buttons are a bar at the foot. The page shows one
  deadline: the same 28 days from today that Tally House is sent (`App.shownDeadline()`), and
  the request is folded from the first step. The recording's own deadline is said only under
  How it was recorded; the sentences to members keep the recording's `due 2027-01-22`, as the
  protocol writes it.
- **Next step** does the recorded visitor's next action with the board's own operations, one
  press at a time; nothing plays on its own: replay the packages the AI made from this request,
  find members (whose default ticks are the recording's three, so no tick step is left),
  replay their answers, see teams, choose the
  recorded team, fill in the recorded client's private terms, settle with Tally House. The
  step is worked out from the board each time, so the board's own buttons work too. Focus stays
  on Next step, so the next press is one key away; on a phone it is a bar at the foot of the
  screen. The page shows what the step did, and `#replay-said` says it to a screen reader
  (pre-deploy QA 12/17, D7).
- **The band says that this is a recorded run, once and whole**, on every screen: the title, the day the
  AI's words were recorded, and what is live. Beside it on a desktop nothing says it again (p43): the
  chat's line is "Chat is off in this run.", the next step's words name only the step, and What left
  this browser says "5 items replayed, not sent". What still says "recorded" is another fact: the button
  that replays the answers, whose private terms are filled in, and why a replay stopped.
- The approval says "This replays the answer each one gave, then reads their sites now to check it.
  Nothing goes to their agents." and the button reads "Replay 3 recorded answers"; **Read what was
  sent** opens the sentences. A check is claimed only when it happened and matched (D2b, QA defect 1):
  the answers' line is "3 of 3 answered, each checked against its own site now." only when all
  three matched; otherwise, for example, "3 of 3 answered. 2 checked against their own sites
  now and matched: Mina Park and Aiko Tanaka. 1 could not be checked: Tomás Rivera's site could
  not be read now." A card that could not be checked says so under its verdict: "Not checked: their site
  could not be read" with the read's own error, or, for a site read now that differs from the
  recording, "Not checked: their site has changed since the recording" and what differs, with
  the figures ("Mina's site now gives a rate of $80 per hour; the recording's was $70 per
  hour."). The connector keeps
  what each member's check found (`RecordedCalls.siteCheck()`). A sentence the recording has no
  answer to (another member, another deadline) gets no answer, and says so.
- **The request edited on the board** stops the replay (D2b, QA defect 3): the banner says "The
  replay stopped: the request on the board is not the recorded one, and the recording has the
  AI's words for the recorded request only. …", Next step becomes **Put back the recorded
  request**, and **Use your own AI** stays beside it. The recorded packages are never put under
  another request, and the board's own Ask replays no answer under it.
- **AI model settings** (D2b, QA defect 2): the runtime's "In use" line, which names the model a
  live run would use and that the site pays for it, is hidden from the page during a recorded
  run, and the run's own line takes its place: "In use: no AI model. This is the recorded run: no
  model runs now, and no key is used. To run the board live on your own AI, paste your API key
  below, then choose Save and start." **How your data moves** says what moves in this run: no
  AI provider and no relay; the members' sites and Tally House, listed in What left this
  browser.
- **The private terms** (D2b, QA defects 7 and 9): once Next step fills in the recorded client's
  terms, a note under them says "The recorded client's own terms: a $3,800 cap and up to 50%
  upfront. You can change them.", and, once changed, "You changed the
  terms filled in from the recording (…): these are yours now." Next step fills them in once,
  into an empty form only, so it never overwrites the visitor's. A Settle that did not go through
  gives "Settle did not go through: the reason is under Settle terms. Try Tally House again,
  live"; while Settle is off, Next step says why, in the settle step's own words, and does
  nothing.
- Chat is off: the input and Send are disabled, and the guildmaster has one line,
  "Chat is off in this run." (`.assistant.is-recorded`), on a plank as narrow as his
  shelf of tools (`BoardGrid.COUNTER_QUIET`), with the visitor's request pinned under it ("The column
  beside the board"); the board has the rest. The band's **Use your own
  AI** opens the column again, at AI model settings; the line under the conversation then
  reads "Recorded run: no AI model runs now. The replayed words came from
  anthropic/claude-haiku-5.5."
- On a phone the page ends the bar's own height below its last line and keeps headings clear
  of it (`--replay-bar-h`, measured by `RecordedRun.measureBar()`); Next step puts what the step
  showed at the top of the window (`RecordedRun.revealResult()`); once Tally House has answered,
  the bar goes back into the band and covers nothing (`#replay.is-done`).
- **What left this browser** lists the live reads and the arbiter's requests in its table, and
  above it "Replayed from the recording, not sent": each replayed item, word for word, with
  "No AI model was called on this visit; these came from the run under How it was
  recorded, at the top of the board. Everything in the table below was live: …"

`tests/recorded-run.test.mjs` checks the recording's words, reads and terms against the kept run
byte for byte (skipped, with a note, where `qa/` is not in the copy), its site reads against the
figures of the member sites' own code, each rule of the scene broken once, a whole run on the stand-in page with a live settle, a site that changed, a
site that is down, and a sentence the recording does not have; within the whole run, the
settings and data notes, a request edited on the board (twice), a Settle that did not go
through, Settle off, and the terms' note; that the page offers the recorded run when the relay
refuses; and that `scene-one.json` is `makeRecording()`'s output byte for byte. The tests take the
recording's days from the recording (`tests/recording.mjs`), so a new one changes no test.
`tests/street.test.mjs` checks the typed text kept and the board's focus ring;
`tests/model-access.test.mjs` which trace events count as the relay refusing a call.

## The v3 polish

`design/v3/README.md` section 3 (after an internal review; QA
M20), ported here with the decisions in `docs/11-brand-ux-plan.md` section 4-2,
which win where they differ. The style rules come from `design/v3/board/v3.css` with its
`html.v3` prefix dropped (marked "v3" in `skin.css`); the first screen's from
`design/v3/first/street/`.

| Item | What | Where |
| --- | --- | --- |
| A1-A3 | The paper rises off its pins to the dropping ropes, becomes the panel's top edge, and the sheet unrolls to its rod; one 0.56 s timeline; reduced motion: end states only. The panel is 560 to 820px (about 42% of the window), its words larger on a wide screen | `street/street.js`, `street/street.css`, `index.html` (`.ropes`, `.rod`) |
| A4 | "Tally House · splits the difference" | `js/street-panel.js` |
| A5 | **Not done** (decision 4-2.4): the lot keeps its "Open a shop" sign | |
| B1 | Settle on one screen: the team on one line, its dates folded under "Who does what, and when", the "Settle without" box under it; the cap beside what you can give; one sentence of what goes to Tally House, from the body sent; one approval line; the button under the private box. v3b: it is in the window whenever Settle opens (see "Settle opens in one view" below) | `index.html`, `js/settle-step.js` (`sendsSentence`), `skin.css`, `js/board.js` (`showSettle`, `keepSettleInView`) |
| B2 | Default ticks (decision 4-2.1): one member per package, different members where possible, the lowest total public price (hours × public rate); the heading "Who will be asked"; nothing is sent until the button | `js/board.js` (`App.defaultTicks`, `publicPrice`, `tickDefaults`), `tools/gen-directory.mjs` (the rate in `js/directory-data.js`) |
| B3 | The recorded banner in 21 words, "How it was recorded" from the recording's sources, folded after the first step to two rows of one fixed height (97 px at 1440; v3b) | `js/recorded-run.js`, `index.html`, `skin.css` |
| B4 | Replaced 12/15: one deadline, "Due Tue, Jan 12, 2027", the same days from today as the recording asked | `js/board.js` (`App.dueText`, `App.replayDeadline`, `shownDeadline`) |
| B5 | One recorded note, in the answers' line | `js/board.js` (`replayedStatus`) |
| B6 | Conditions: the site's rule when the condition holds it; otherwise whole; every word under "All their agent wrote"; the teams' list the same | `js/board.js` (`agentWords`, `rulesAsCondition`, `answerCard`, `optionRow`) |
| B7 | The teams' summary names the cards shown and the chart; the chart of every team shown after the cards, each point named | `js/board.js` (`renderTeams`, `chartParts`), `skin.css` |
| B8 | The relay's refusal said once, on the board, with which limit and when from `Retry-After` | `js/recorded-run.js` (`relayNotice`, `offerSwitch`), `js/front-door.js`, `runtime/llm.js` (see "Runtime changes"), `index.html` |
| B9 | "Issued by arbiter.guildstreet.site, Tue, Dec 15, 2026, 4:56 AM GMT+9" on one line; the id and ISO time under "How it was checked" | `js/settle-step.js` |
| B10 | What is left of Tally House's limits, only from its `Tally-Attempts` header; each refusal said once | `js/settle-step.js`, `services/arbiter/` |
| B11 | The strip's Tally House redrawn as the street's | `assets/cast-tally.png`, `assets/cast-tally-lit.png` (from `design/v3/board/assets/`, `design/v3/tools/make-tally.mjs`) |
| B13 | A step change scrolls back to the step tabs (in a recorded run, to its banner, which holds Next step, just above them) when they are above the window, then focuses the heading without scrolling again | `js/board.js` (`revealSteps`, `focusStep`), `js/settle-step.js`, `js/recorded-run.js` |

Also from QA M20: the board keeps Guild Street's order of packages, never the splitter's
(`App.canonicalOrder`: the shared table's kind order, a package after the one it follows), so
the team's names and the agreement's rows read "Mina + Tomás + Aiko" on every run.

**v3b: fixes from QA on this port** (`qa/v3-report.md`, defects 1 to 5; `tests/v3b.test.mjs`).

- **Settle opens in one view** (defect 2). `App.showSettle()` runs whenever Settle opens: the
  page's Choose, the guildmaster's chat (`choose_team_option` goes through
  `chooseTeamOption()`), a step tab or Back from the agreement (`goToStep("settle")`). It puts
  the step tabs at the top of the window (in a recorded run the banner, which holds Next step),
  whatever the scroll was, at once (`behavior: "instant"`, so reduced motion is the same), and
  moves no focus (focus moves as the step logic already did: the Settle heading for the page's
  own Choose, none for the chat). Then `keepSettleInView()` goes on down by what the Settle
  button is missing, never past the Settle heading and never up. The sentence above the button
  grows a line as the terms fill in, so `SettleStep.draw()` calls it again while focus is in
  the step. `revealSteps()` leaves the page alone on Settle while the heading is in view, so it
  does not scroll the button out again. Measured in Chrome (`qa/dev-v3b/settle.mjs`, the video's
  terms, chat, a script's Choose at the top, and the mouse): 1440x900 button y=719-767; 1366x768
  712-760 (the page goes 7 px past the tabs); 1280x720 664-712 (tabs 47 px above the window, the
  Settle heading and everything under it in view). The Settle button is in the window in every
  case, before and after ticking "Settle without".
- **The recorded run's last steps show what is sent** (defect 3). `RecordedRun.showSend()`, at
  the step that fills the terms and again before the last Next step presses Settle terms, brings
  "What goes to Tally House", its approval line and the button into the window (above the fixed
  Next step bar on a phone). 1440x900: the strip, y=395 to the button's 578; 390x844:
  the whole strip above the bar. On a desktop window the banner's Next step button is above the
  window then (it still has focus); the Settle terms button is in view.
- **One height for the folded banner** (defect 5). Two rows (`skin.css`, from 760 px): the title
  and date, "Next step" and "Use your own AI" over "How it was recorded" and the next step's
  words on one line with an ellipsis (the whole text is its `title` and what the live region
  reads); only a long refusal (over `RecordedRun.LONG_WORDS`, 80 characters: "The replay
  stopped…", "Settle did not go through…") wraps (`.is-long`). 97 px at every step at 1440, 1366,
  1100 and 800 (it was 73 to 151 px); the phone's banner was already one height.
  12/23: the words are never cut. They wrap to two lines beside the button, which is as tall as
  they are (96 px at 1340 and wider at every step); under 1340 px "Use your own AI" goes under
  Next step, and under 900 px the words have a row of their own (`board-world.css`, "the recorded
  run"). The band's edge never crosses the step tabs (`App.tuckTabs()` in `js/board.js`).

**v3c: the folded banner sticks to the window's top on desktop** (user decision 12/15,
`docs/11-brand-ux-plan.md` 4-3 item 6; `tests/v3c.test.mjs`). At 1440 Next step scrolled out of
view near Settle.

- **Rule** (`skin.css`, "v3c"): from 760 px `.replay.is-folded` is `position: sticky; top: 0;
  z-index: 15` (opaque paper, a soft shadow under it). Under 760 px nothing is sticky: the phone
  keeps its bar at the foot (z-index 20). The unfolded banner (before the first step) and the live
  path, which has no banner, do not stick.
- **Scroll offsets**: `html:has(#replay.is-folded:not([hidden]))` gets `scroll-padding-top: 97px`
  and the step tabs and headings `scroll-margin-top: 4px`, so a focus or `scrollIntoView` does not
  end under it. The padding is its folded height and the gap stays under the JS gap (97 + 8 px):
  a larger padding made the browser's focus scroll undo the page's own scroll by the difference.
- **Code** (`js/board.js`): `App.stickyInset()` is the banner's real height while it sticks
  (computed `position: sticky`), else 0. `showSettle()`, `keepSettleInView()`, `revealSteps()`
  and `RecordedRun.showSend()` (`js/recorded-run.js`) leave that much room: the step tabs go
  to 105 px (97 + 8) rather than 8, and while the banner sticks the page is no longer put at the
  banner. `focusStep()` focuses with `preventScroll` while it sticks.
- **A short window** (1280x720): the Settle heading and the button are 655 px apart and the
  window below the banner is 623 px. The button wins: the heading may go behind the banner (to 8 px
  past its lower edge). At 1440x900 and 1366x768 both are in view.
- **Measured** in Chrome (`qa/dev-limit-sticky/sticky.mjs`, the recorded run, Next step to the
  end): the banner stays at 0-97 and Next step at 10-58 on every step, at 1440x900, 1366x768 and
  1280x720; the Settle button is in the window on Settle (792-840 of 900, 712-760 of 768, 666-714 of 720).
  The live path is unchanged (`qa/dev-limit-sticky/live-settle.mjs`: the button in view on arrival,
  after the terms are filled and after the "Settle without" tick, at all three sizes).

`tests/v3.test.mjs` checks the rules above that are code: the default ticks (on the video's
data, Mina's design, Tomás's build, Aiko's copy and translation), the order, the Settle
sentence against the body for every choice the fields offer, the agent's words, the attempts
line and refusals, the agreement's head and the scroll on a step change; `tests/v3b.test.mjs`, the fixes above (one refusal notice and the chat's pointer, the rounded retry time, Settle in the window at 900, 768 and 720 px high from the page's Choose, the chat and a step tab, `showSend()`, the banner's one height).

## The v2 board

The board wears the street's look from `design/v2` (ported in D1; the design's README and
`copy-cuts.md` are the source for every wording below). `skin.css`, loaded after
`styles.css`, is the design's `desk-skin.css` adapted to this markup (its first comment
lists the differences); `assets/` holds its pixel pictures and `fonts/` the self-hosted
fonts (SIL OFL, licences beside them): Atkinson Hyperlegible Next for everything that is
read, Nunito for its plain zero in figures, and the lettering ("The lettering" below). No
third-party file is loaded.

- **The street over the board** (`#cast`, `App.castState()`, `renderCast()`): every member
  of the directory, the four drawn houses (mina, tomas, aiko, jp) first in the first
  screen's order, then any other member as a board on a stake by a street lamp, then Tally
  House. They are the first screen's own houses, whole, at half their size, standing on the
  street's grass by the lane: `tools/street-row.mjs` (called by `tools/gen-directory.mjs` on
  `npm run build`) draws `assets/cast-*.png` with the first screen's own mason, materials and
  light from the half-size plans in `tools/street-row-houses.mjs`, one image pixel to one art
  pixel (12/23; before, the row had other drawings of the same houses, then their roofs cut at
  the wall). `tests/street-row.test.mjs` checks each stands whole and in its house's colours.
  Each has its own plot over its own name; where the window is narrow the plots close up, whole
  art pixels at a time. It is
  drawn from the latest round, never from a scene: "asking" while a member's agent has not
  answered or their site is still read, "answered" (the house lit) once their answer is on
  the board, a refusal included, "no answer" (red) when it gave none, "not asked" for a
  member the round did not ask, and no word before any round. A member is named by the first
  word of their name ("Mina", "Eddy"); the handle stays in `data-handle`. On Settle and the
  Agreement only Tally House is lit, and only while no sheet has failed its check: on a
  sheet that is not verified (a bad signature, or an answer to another request) it is not
  lit and says "not verified" in red. The list's accessible name follows the step: who this
  run asked before Settle, "Tally House, the arbiter, gets your terms" on Settle, and what it
  answered with on the Agreement (`App.castLabel()`). `tests/board-steps.test.mjs` checks it
  on a real round with eight scripted members; `tests/board-v2.test.mjs` checks each state.
- **The folded request**: once the board has packages (`data-started` on `#desk`) the
  request is one line on the pinned paper, "Due Sun, Jan 10, 2027" or "No deadline", and
  **Edit** ("Done" while open). The date is `Figures.dayText()`: en-US words from code,
  whatever the browser's or the system's language. The date field itself follows the
  browser's language, so the line under it (`#deadline-text`) says the date in the
  board's words. "Change your request" opens the form too. The Edit/Done button is the last
  thing in the request's markup, so Tab reaches Done after the text and the date it closes;
  `skin.css` draws it first (flex `order`).
- **The five step notes**: number beside name. A note too narrow for "5 Agreement" that way
  (windows around 660, 790 and 1100px, and the smallest phones) sets the number over the name,
  by the note's own width (a container query), so no label leaves its paper and no word of a
  step's line is broken. A note reached by keyboard has its ring round it, in the lantern's
  light.
- **The request opened again** (12/23): **Edit** turns the request's place into one parchment,
  the request's line and **Done** ruled off at its head, the heading and fields under them in
  ink. `board-grid.js` paints the frame on the panel only while it is open and on the line when
  it is folded.
- **Scope**: one **Edit** per package; the form, folded under **Add or change a package**,
  opens on it with **Remove this package**.
- **The slips along the sheet's foot** (12/23): a taken slip's stub is `assets/qb/stub.png`, 6
  art pixels from the paper to the end of its tear, so the slip's words start 7 art pixels
  down (`board-world.css`); the tear never runs through them. The sheet's two pins are the
  drawn `pin-red.png` alone: the square box of `skin.css`'s plain pins is taken off.
- **Members**: before a round, the members found, the approval, then Back and See teams.
  Once a round starts, the answers come first, then Back and See teams, then **Change who
  is asked**, folded, holding the members found and the approval. The fold moves in the
  page itself (`renderAskedLayout()`), so the keyboard meets things in the order the eye
  does. What "at the earliest" leaves open is said once under the cards (`#answers-alone`). A
  condition that is a rule of its site's and nothing more is one line, "Condition, as their
  site states it: “…”"; any other is "Condition: …", whole. Mina's upfront condition stays on her card: it is her site's real answer. A card
  whose answer did not stand ("No answer", "Unclear", "Rejected", "Not checked") is the quiet
  paper with a dashed edge, the lantern out and a red verdict, never the green of "Takes"; a site that answered and declined every package keeps its lantern, in plain ink.
- **The answers' bills** hang four to a row, or three, or two, where four would be narrower
  than an address on its brass plate (`BoardGrid.bill()`).
- **Teams**: see "Team options": the signed sheet's table, and "The only team" for one.
- **Settle and the Agreement**: see "Private budget cap" and "Settling terms": the "$"
  field, Tally House's mark, "Show what it carries", the letterhead, the reading order,
  "How it was checked", and the signature line "Anyone can check
  the signature." (user decision, 12/13; who signed is named since 12/24). Above the folded request, `#settle-sends` says
  in plain words what it carries, written by `SettleStep.sendsLines()` from the same body
  and team option the button sends (where it goes, the team and each member's packages, the
  deadline, the cap, the upfront payment, the later deadline, revisions, portfolio, and
  "Settle without"); the approval's "exactly this" is that list, and the sentence says so.
- **The head of the Agreement** (12/23): "Deal" stands beside who the sheet is from and the
  issuer's line. That line holds the arbiter's address, which is longer published
  (`arbiter.guildstreet.site`) than here (`127.0.0.1:8090`), so it wraps inside its own column
  and never reaches back over the heading; on a phone the three stand one under another, far
  enough apart for the heading's focus ring. Check it with the long address.
- **The guildmaster's column** (`site.js`, no runtime file changed): "Ask the
  guildmaster" with his portrait; the greeting "Tell me the job; I'll split it into
  packages. I can't pay, hire or sign anything."; each change the assistant makes to the
  page leads with one plain line ("The guildmaster pinned your request to the board.", "The
  guildmaster put 4 work packages on your board.", or why nothing changed). Under it the
  runtime's own entry stays in view, with nothing to open: the destination (the action and
  the site, such as `set_request on http://127.0.0.1:8080 (write)`), the arguments as JSON
  in a box that scrolls when they run long (reachable by keyboard), and the outcome line
  ("Done.", "Nothing changed: …"). The plain line is written into the runtime's title
  element (`AssistantMount.plainNotices`, `dressNotice`, `noteText`); no element is added
  to the entry, because the runtime rewrites its title and outcome by position. A failure
  in `dressColumn()` is caught on its own: the assistant keeps the runtime's look and is not
  reported as unable to load. Under the conversation, that an AI model answers and who pays (`modelLine`).
  Which model it is (`AssistantMount.declaredModel`, then each of this site's model calls in the
  trace) is a fact in "What left this browser" ("Model: …") and a line under **How your data
  moves**, which folds the relay, model, own-key and budget notes; AI model settings and "How it was
  recorded" name it too. No identifier stands on the page itself (12/25). **Hide the conversation** folds the log (the input line
  stays); the page folds it once by itself when the board first leaves Scope, unless the
  visitor already used the button, and a message the visitor sends opens it again
  (`foldPastScope`). The chat input is named "Message the guildmaster", and the settings'
  summary and its "Developer" switch lose their "⚙" (`plainNames()`), which a screen reader read out.
- `agent-manifest.json` `theme.primary` is the guildmaster's green, `#2f5a27` (step 6 of
  the skill: the runtime reads it for its own buttons).

Words on each step at 1440 (`document.body.innerText`, so closed folds are not counted;
`qa/dev-d1/video-path.mjs` on the video's request with the QA dry router), before → after
D1: Scope 776 → 325, Members ticked 1,017 → 391, Members asking 1,166 → 269, Members
answered 1,368 → 382, Teams 879 → 358, Settle 997 → 456, Agreement 930 → 403. Settle and
the Agreement stay above 350: what is left there is figures, terms, the private-data note
and the approval.

## The lettering (12/23)

Large headings and main buttons are set in pixel fonts, one of their pixels to one art pixel
of the picture round them. Everything else is Atkinson: the step tabs, member names, labels,
other buttons, amounts, tables, notices, consent and long text. Its figures are Nunito's
("Atkinson Figures" in `skin.css`: a plain zero), set at 700 beside words at 600, because
Nunito is the lighter of the two.

| Font | Where | Its one size |
| --- | --- | --- |
| Pinboard Eleven (capitals 11 art pixels high, strokes 2 wide) | "What needs doing?" and "Pin it", on the board and on the panel, the steps' headings painted on the oak ("1. Scope"), "Open a shop"; the red planks on a phone | `calc(16 * var(--px))` |
| Pinboard Seven (capitals 7 high, strokes 2 wide) | the red planks ("Next step", "Settle terms") where an art pixel is 1.8 CSS pixels or more | `calc(10 * var(--px))` |
| Jersey 15, unmodified | "Guild Street" and "Deal" | `calc(27 * var(--px))` |

- **Where they come from.** The two Pinboards are drawn as rows of squares in `shared/type/`
  (letterforms from Pixelify Sans, renamed as its licence asks: each `-OFL.txt` lists the
  changes). `tools/type-face.mjs` builds the files and `npm run check` compares them. To
  change a letter, change its row and run `npm run build`.
- **Which words.** A step's heading painted on wood, and the title of the first sheet ("What needs
  doing?", "Open a shop"), is lettering; a heading inside a step or on parchment is written, in Atkinson bold. "Answers"
  was lettering too and stood right under "2. Members" at the same size, like a second title of
  the page; it is Atkinson bold since 12/24, 1.25rem (1.0625rem on a phone).
  Fredoka, the rounded hand all of these had, is gone: with it, small labels would have kept
  a third family beside the other two.
- **Sizes.** Only whole multiples of the art pixel: any other font size, letter spacing or half
  an art pixel of offset puts grey between the squares. So a red plank is cut to its words
  (`FrameSnap`) and starts them at its left, and `FrameSnap.place()` moves a plank that stands
  after words ("Back", "See teams") to the next whole art pixel. On a phone the art pixel is
  smaller and 7 of them are too low to read, so `BoardGrid.layout()` sets `data-fine` and the
  planks take Pinboard Eleven, "Find members for each package" on two lines.
- **Text all the same.** The words are the elements' own: they wrap, can be selected and are
  read out. A letter a font has not (Korean, or an accent in Pinboard Seven) falls back to
  Atkinson bold by itself; the `@font-face` rules declare the weights 100 to 900 so that no
  browser thickens the letters.
- **Measured** on the real pages (`design/quest-board/p4-type/product/tools/crisp.mjs`, then
  `crisp.py`): no pixel between a letter's colour and the wood's in Chromium at 1536x864
  at 125%, 1440x900, 1366x768, 1280x720 at 150% and 390x844 at 3, nor in WebKit at 1, 1.5,
  2 and 3. `fit.mjs` beside them compares every line of text with the page before.

`tests/lettering.test.mjs` holds the files, licences, sizes and letters to this.

## Members chosen at run time

No agent lists a member's network in its `tools`, so no model is offered one, and the network
declares no `link_slots`, so the chat never asks the visitor for a URL. The members are
chosen by the visitor on the board, and the page's code asks them (`js/member-calls.js`), up
to four a round: the runtime allows four calls to other sites per visitor message and one per
partner network. `site.js` also replaces the runtime's own prompt for a URL
(`engine.onLinkRequired`) with one that gives no address, so a member's network that has a
link slot of its own cannot make this page ask for one either.

The network had four link slots until 2026-12-24, which the page's code bound for one round
and cleared again. They told a reader, wrongly, that the chat asks the visitor for
addresses, and they were how the page called sites its manifest did not list.

The build warns once for each site in `allowed_peers`, and the warnings stand:

```text
WARNING: Manifest: allowed_peers lists http://localhost:8081, but no agent calls a network or MCP server there.
```

That is so, and on purpose: the page's code calls them, after the visitor's approval, and no
agent can. The check looks only at agents' `tools`.

## Which sites this page may call

`agent-manifest.json` says it, and the runtime keeps it (`_assertAllowedPeer`), before anything
is fetched:

| The call | The policy in the manifest | Its consent |
| --- | --- | --- |
| A member of the directory | `peer_policy.mode: "closed"`, with the member's origin in `allowed_peers` | The board's approval: the member, their site address and the exact sentence, in every round |
| Tally House | The same list. No network of its is called: Settle terms posts the request the page shows, and the model relay there is `llm_router` | The Settle terms button |
| A shop the visitor brings: a site they added by its address, or their own shop under `my-shop/` | `peer_policy.visitor_brought`, `mode: "open"` | Adding the address reads that site's two public files; asking its agent takes the board's approval, as for a member |
| Anything else | Refused | None is asked |

The runtime has two policies, `closed` (only `allowed_peers`) and `open` (any http(s) origin but
`deny_origins`), and the spec names no others (3.3 asks for a "peer policy", and
section 1 defines it as metadata that "states which peer origins MAY be contacted"). Under `closed` a
visitor's own address is refused too, since upstream PR #175. This site needs both, so its
manifest states both: the site's own calls are closed to a list the build writes, and the one
kind of call whose address cannot be known ahead of time says so, and is open. Making the whole
site `open` would have been true as well, but would have dropped the closed list for every other
call. `visitor_brought` is a field of our own inside `peer_policy`. The reference runtime does
not read it, so there, and for a site that calls this network, the policy is simply closed.

`MemberCalls.callerManifest()` picks the policy: the visitor's part only for a call the board
marks as the visitor's shop or as added by address. A manifest without `visitor_brought` leaves
those refused. The page's own reads of a member's site (`read()`), in a live and in a recorded
run, are held to the same policy. `tests/peer-calls.test.mjs` checks each row.

## What the page may load

A visitor's own AI key is kept in this browser for this address, and any script on the page
could read it. So `vercel.json` sends every file but the coded-tool worker (which has its own) a
`Content-Security-Policy`, written and explained in `services/arbiter/src/page-policy.mjs`; the
other sites send the same one, and `services/arbiter/tests/page-policy.test.mjs` fails when a
copy differs or a page gains an inline script.

| What | Allowed | Why |
| --- | --- | --- |
| Scripts, the worker | this site's own files | No inline script, no `on...` attribute, no script from a string or from another host. |
| Calls | this site, any https address, `http://localhost` and `http://127.0.0.1` | The visitor chooses the AI provider, on any host or on their own computer. A policy cannot name `[::1]`: a model there has to be given as `localhost`. |
| Frames | this site, any https address | The bridges of the members, and of a shop the visitor brings from any address. Only the desk frames other sites. |
| Styles | this site's files and inline ones | The runtime's interface and parts of this page write a `<style>` or `style` attributes. |
| Pictures, fonts | this site's files and `data:` | Some are inside the styles. |
| Plugins, `<base>` | nothing | |
| Where a form may send | this site | No form is sent: the page's code answers them. |

It says nothing about who may frame this site, because other agent sites load
`bridge/action-bridge.html` in a hidden frame. The skill's `serve_site.mjs` does not send
`vercel.json`'s headers, so the policy is on only where they are:
`node sites/desk/tests/member_host.mjs sites/desk --port 8080 --local` sends them locally
(`--local` lets it frame and call the other local sites, which are http).

## Linked sites

- **This site calls** the members the visitor approves on the board, at their network
  URLs from the directory, or from a member's own site the visitor added by its address (see
  "Add a member by address") (`js/directory-data.js`, from `shared/site-addresses.json`):
  on this machine `http://localhost:8081/mina_agent`, `http://[::1]:8083/tomas_agent`,
  `http://localhost:8084/aiko_agent` and `http://[::1]:8085/jp_agent`. Serve each on its
  own host name, so the runtime's key cookie does not reach another site. The approval,
  not the runtime's card, shows the visitor each member's name, site address and the
  exact sentence first; any other site still gets the runtime's card. A sentence is
  written by code and never more than 140 characters. Each member's network runs in this
  browser on the visitor's key, with only the reads its bridge shares; the page then reads
  `get_profile` and `quote_work` through the same bridge. A call costs more than its
  sentence: see "Cost of a round".
- **Other sites call** this network at `http://127.0.0.1:8080/guild_desk`. They get no
  board actions, only `find_members`, which `bridge/bridge-actions.js` shares with every
  site (`"*"`): it returns only public directory facts, which members take a kind of work
  and where their sites are. Every `requestText` is null there, since the board belongs
  to this page, and the result's `note` says that splitting a project and asking a
  member's agent happen only on Guild Street's own page, with that page's address (the
  folder above `bridge/`, on the origin the bridge is served from). A caller's run can ask
  no member: no agent lists one. `tests/agentified.test.mjs` runs the network as a
  calling site does and checks that the model is told about no tool it is not offered and
  no board step, and gets the note.

## Cost of a round

Worked out from the code and counted with the scripted members in
`tests/team.test.mjs`, for one round with three members, each asked about one or two
packages:

- **Model calls on the visitor's key:** none by the desk, since the page's code starts
  the calls. Each member's agent makes its own: the sample member agents answer in about
  two (one that reads its profile and quote, one that answers), so about six for three
  members. If the visitor then asks the desk to explain, two more (read the board,
  answer).
- **Calls to other sites, as the runtime counts them:** three of the four allowed, one
  per member network.
- **Requests to each member's site:** four for the agent files (`agent-manifest.json`
  twice, once when the page first reaches the site and once when the network is compiled, the network
  file and `links.json`), one hidden frame for its bridge's catalog, one hidden frame for
  each read its own agent makes (two or three), and one for each read the page makes:
  `get_profile` and a quote per package asked about, plus one per later package and start
  date when teams are priced. For three members with three packages, about 8 to 12 frames
  per member.
- **Time:** the members run at the same time, so a round takes about as long as its
  slowest member: two model calls of a small model (a few seconds each) and a few bridge
  frames (well under a second each on this machine, more over the internet), so roughly
  10 to 20 seconds, then a second or two to read the quotes and price the teams. Never
  more than 90 seconds per member.

## Open a shop (T28, part A)

The page's third view, `#shop` in the address (`body[data-view="shop"]`, like `#board`):
a visitor opens a shop in this browser. It follows `design/t28/README.md` (sections 2, 3, 5
and 6) and `design/t28/create/`; the lot on the street and its house (part B) and the shop
on the board (part C) come later. **Opening it publishes nothing**, and the view says so: "It
opens in this browser, for you alone. You can put it online after."; the preview says "No
address yet". Putting it online is a press of its own (see "Put your shop online"). It needs no
AI model.

- **The form** (`js/shop-view.js`, `index.html` `#shop-view`): your name; what you do, in
  one line; the work you take (a kind of work from the shared table, and your hours for
  Small, Standard and Large, each with Guild Street's typical range under it; "Add another
  kind of work", up to eight: the shared table's seven, then **Product planning**, which only shops
  take, see below); your public rate in US dollars an hour; hours a week; working
  rules (up to three); where you work (pre-deploy QA 12/17: the visitor's own, never guessed
  from the time zone). **Filled in for you**, folded, with a summary line that names every
  value (`ShopData.summary()`): available from (today), work days (Monday to Friday, seven toggles), time zone (the browser's,
  or any from its list, p48), languages (the browser's, at most three,
  as English names), roles and skills (from the kind of work until you write your own), a rush
  fee (none, or two fields) and the smallest job (1 hour). Each says where it came from while
  it is still code's. The same list (`ShopData.facts()`, from the saved shop) stands once more
  above "Move to my own address", with "Change these" back to the fields: from there on, a page
  of the person's own states them as facts (p48).
- **The data** (`js/shop-data.js`): the form becomes the same public data file a member has
  (`members/data/*.json`), in the same key order. `sample` is always `false`. The handle is the
  name's Latin letters and digits without accents, lowercased, starting with a letter (`shop`
  when fewer than 2, as for a name in another script), then four characters drawn for this shop
  (`noorhaddadk4x7`, p48), at most 30 in all, and never a member's or the street's other
  buildings'. A shop opens in a browser that knows no other shop, and a board and Tally House
  tell members apart by handle: without the four, every "Alex Kim" had one handle and every name
  without Latin letters was `myshop`, and no board could hold two of them. A visitor
  sees the handle only in file names and the network's address (`noorhaddadk4x7_agent`, under
  "This agent's files"). Once the shop is open it keeps its handle, and shops opened before keep
  theirs. Numbers come only from what the visitor typed: a field not
  given stays empty, never a made-up value.
- **Work you have done** (p48): up to four rows of a title and, if there is one, a link. The form
  shows one button until it is pressed. A link is a whole `https://` address or it is refused
  beside its field (`ShopData.link()`): nothing is added to one without a scheme. It becomes the
  data's `portfolio`, which the member template already lists for a real person (titles, and a
  link with its host). In the preview the link goes nowhere, since a press would load that site in
  the preview's frame.
- **A text over its limit is not cut without a word** (2026-12-31). The fields for the name, the line, the
  place, the rules and the titles take up to 1,000 characters; one over its limit says so once
  its field is left, with its length, and keeps counting while it is shortened: "Keep this line
  to 140 characters. It has 173." Before, the browser cut a pasted text at the limit.
- **A number is published as it was written, or refused** (p48). "68,50" was published as
  $6,850, because commas were dropped. The rate now takes digits with one dot before one or two
  digits of cents ("68.50", "1200", a "$" in front allowed), and the whole numbers digits only.
  Anything with a comma, a space or a dot before three digits is refused, since it means cents to
  one reader and thousands to another. The message shows beside the field once the field is left
  (`ShopData.unread()`), and under a rate that can be published the line says "On your page:
  $68.50/hour" (`rateShown()`). No field cuts typing off at the length of its largest number:
  "1000" in a box of three characters was "100".
- **The checks**: `js/member-data.js`, the generator's own `problems()`, on the data; each
  problem is put on its field in the visitor's words (README 2.6: "Add your name. It heads your
  page.", "Large can't be fewer hours than Standard.", "Add your hourly rate in US dollars.",
  ...). On "Open my shop" every problem shows at once: a box at the top ("2 things to fix",
  `role="alert"`, focused), each a link to its field, the same message under the field, and
  `aria-invalid` on it. After that the messages follow the typing without moving focus.
- **The preview** (`js/shop-preview.js`): the member template's own page
  (`js/member-template.js`), filled by the same `values()` and `fillFile()` the generator
  uses, in a frame with no scripts (`sandbox="allow-same-origin"`, only so the page can size
  it). Its fonts are this site's own files, and the name on its sign is in the guild's lettering.
  Every figure on it is written by the template's `MemberRules`. A field not filled yet
  is a marked placeholder ("Your name", "Your rate"). It calls you by the first name, and a shop by
  its whole name ("Noor", "Demo Shop"; `MemberRules.shortName()`). Left out, as the design does: the
  agent's column, the quote form and the site address.
- **Kept in this browser** (`js/my-shop.js`): `localStorage["guildstreet.shop"]`, `{v: 1,
  openedAt, updatedAt, data}`. A reload keeps the shop; what is read back must pass the
  generator's checks again and not be a sample. Storage refused or full: session storage
  ("Your shop lasts until you close this tab."), then memory ("... until you leave or reload
  this page."). Another tab's change is read again (`storage` event).
- **Your shop**: after "Open my shop" the view is "Your shop", "Open in this browser
  since Tue, Dec 15. For you alone, until you put it online.", **Save changes** ("Saved. Your page and your
  agent use it from now on."), "Kept in this browser's storage. Clearing your browsing data
  removes it.", and **Remove from this browser** with an inline confirm ("Remove my shop",
  "Keep it"). Removing empties the form.
- **The cast** in the header ends with your lot while the view shows (`App.castExtra` in
  `js/board.js`): the lot with the pale preview of your house ("Your shop / not open yet"),
  then your house ("in this browser"). On phones it takes Tally House's place.
- **Quotes**: only `MyShop.page.quote(args)`, which is the template's `MemberRules.quote()` on
  the shop's data, the same function a member's page and agent use.

**Product planning** is a kind of work only a visitor's shop may take. It is in a table of its own,
`shared/shop-kinds.json` (the desk's copy: `js/shop-kinds.js`), because everything that reads
`shared/package-kinds.json` is on the way from a request to a signed price: the AI that splits a
request, the board's list, the members' checks and Tally House's. None of those has it, or a copy of
the table. It works on the shop's own page: its agent, its quote form and its files, here, downloaded
and online. The shop's data has it among `packages`; the `member.json` it publishes has it apart,
under `alsoTakes` (`MemberData.publicData()`), because Tally House refuses a member with a kind it
does not know, and would then refuse the shop's design as well.

- A desk that adds such a shop by address says so. With other work as well, the shop is asked for
  that, and the line ends "They also take product planning: this board has no such work, so ask about
  it on their own page." With planning alone, nobody is added: "… so they can't be asked here. Ask
  them on their own page."
- The maker's own board does the same: "Put your shop on a job" counts the other kinds only, and a
  shop of planning alone has "The board has no product planning jobs, so your shop can't be put on
  one here." where the button would be.

Hooks for the next parts: `MyShop.page.events` fires `open` (part B builds the house),
`save`, `remove` and `change` (`detail`: `type`, `record`, `data`, `kept`, `source`);
`MyShop.page.data()` returns the shop's member data, or null (part C puts it on the board);
`ShopView.view.showJob(onClick)` shows "Put your shop on a job" (hidden until then);
`ShopView.view.focusTitle()`; `FrontDoor.show(view, push, {scroll: false})`.

Not built in part A: **Draft from my intro** (the first cut, `docs/11` 4-3 item 5; it needs a
new agent in this network and a way for page code to run one agent turn outside the chat),
"Put your shop on a job" (part C), the street's lot (part B, next section), the shop's own
site files and agent (part C, README 4.4).

`tests/shop.test.mjs` checks the shared checks against the generator and the arbiter, the
mapping, the visitor's words, quotes, the preview, storage and the markup;
`qa/dev-t28a/shoot.mjs` checks the view in headless Chrome and takes its screenshots.

## The lot (T28, part B)

The street's empty lot is a place to build your shop, as a plot is in a city-builder game
(`design/t28/README.md` 4.1; `docs/11` 4-3 item 4 and 4-4). **Your house exists only in this
browser**: it is drawn from the shop kept in this browser's storage (`js/my-shop.js`), its
sign says "in this browser", and it is not listed. Other visitors see the empty lot, also when the
shop's page is online (see "Put your shop online").

- **The empty lot**: stakes, string and the pine sign **Open a shop**, a link to `#shop` and the
  lot's one Tab stop. The plot itself (`#lot-hit`) is a pointer target only (`tabindex="-1"`,
  `aria-hidden`), like Tally House's building.
  On a wide street your house stands clear of Aiko's sign, and building it moves no tree: `world.js`
  keeps the same clearing before and after, however long the name on the board is. No tree stands in
  front of a shop's door either (p44, 12/25).
- **Pointing or focus** (a mouse or pen over the plot or the sign, or keyboard focus on the sign,
  `:focus-visible` only): your house rises onto the plot, pale and see-through (alpha 0.8, 6 art
  px in 200ms, ease-out), the plot's outline dashed, the tag **Build your shop here** over it, the
  sign underlined, the cursor `copy`. It fades out in 120ms. **Pressed**: it firms up (0.82) and
  settles 1 art px. **Escape** hides the tag and the preview; focus stays.
- **Touch, hybrid** (`docs/11` 4-4): the first touch on the plot shows the preview and **Build
  your shop here** as a 44px wood button beside it (never on it); a second touch on the plot or
  the button goes; a touch elsewhere, or Escape, takes it back. **One touch on the sign goes**: a
  labelled control does what it says. Screen readers reach only the sign.
- **Into the lot**: the camera pushes into the lot (`#world` scales 1 to 1.45 about the house,
  280ms, ease-in), the shop view's colour (`#lot-veil`, `#eaf1ee`) comes up over the last 120ms,
  and at 300ms the shop view shows (`#shop` pushed), its title focused; its header and form come
  up out of the colour (180ms, the form 40ms later). The shop view's strip ends with the same pale
  house on your lot (part A's `cast-lot-planned.png`). The street's sheet moves with the
  street.
- **The build**, only after "Open my shop" succeeded in this tab (the shop's `open` event;
  `js/lot-link.js` is the only caller of `lot.returnAndBuild()`): the street comes back with no
  scroll to the top (on a phone the lot is brought into view), still close on the lot under the
  colour, which clears in 160ms; then, close up, four frames drawn by the street's own `house()`
  (footings at 90ms, frame and scaffold at 360, walls under open rafters at 640, finished at 920),
  dust where each lands, the windows light at 1040; the camera pulls back (1040 to 1400, ease-out);
  at 1400 the house joins the painted street (its glass lit, its chimney smoking, the lot's stakes
  gone) and the sign is hung: **Noor Haddad / in this browser** (the shop's name; it swings
  up once, 420ms); at 1580 the card **Your shop is open in this browser**, focus on its title. In
  all about 1.74s from the street coming back to the card (measured: 1.74 to 1.75s, see
  `qa/dev-t28b/`). The picture with your house is painted ahead, under the colour (about 0.1s
  more before the colour clears), so the house joins the street without a pause.
- **Your house**: one storey, smaller than every member's shop, a gable over the door, the only
  shingled roof on the street (new pine, `SHINGLE` in `world.js`).
- **Later** (a reload, another tab): the house stands, lit, its sign up; no build and no card.
  Pointing at the house or focusing its sign (a button, `aria-expanded`, "Noor Haddad, your shop,
  in this browser") shows the card **Your shop** / "Only you see it on this street." / "Put it
  online", or the shop's address once it is / "Edit your shop"; a click or touch pins it (with Close); it closes 260ms after the
  pointer leaves the house, its sign and the card, on Escape (focus back to the sign), or on a
  touch elsewhere. On phones the card is a sheet along the bottom and the page scrolls so the sign
  stays above it. **Save** renames the sign; **Remove** leaves the empty lot the next time the
  street is drawn, with no animation; another tab's change is drawn as it is.
- **No AI model** (the recorded run): building works the same; the card adds "No AI model
  runs here now, so it can't be asked yet."
- **The job** (part C, next section): once the shop can really be asked (its site is hosted in this
  browser), the card offers **Put your shop on a job**, or with no AI model **See your shop on the
  board** and, on the card just after the build, **Use your own AI** (`lot.setAskable()`, which
  `js/front-door.js` calls; until then the card offers "Edit your shop" only).
- **What to do next** (12/24): a visitor opened a shop on the live site and wrote "not sure how it
  works, and what we are supposed to do". Where the shop can be asked, its card says what a job
  does: "On a job, its agent answers by your rate and rules."
  (`LotControl.WORDS.how`). A small plank on the sign's own stake, **Put your shop on a job** (**See
  your shop on the board** with no AI model), is there from the moment the build's card closes and
  on every later visit: one press, the card's own action (`LotControl.nextView()`,
  `#lot-next`, `Lot.placeNext()`). It goes while a pinned card shows the same button, while the
  lot moves, and where this browser can't run the shop. On a wide street the built sign stands ten
  art pixels further down (`layout.js` `signBuilt`) and its board is nailed left of the stake when
  a name would run past the window (`lotStake()`), so it no longer covers the end of Aiko's
  address. On a phone the card's button and link share a row, so the sheet leaves the new sign in
  view. `tests/what-now.test.mjs` checks all of it but the pictures
  (`design/quest-board/p7-what-now/`).
- **Reduced motion**: the preview appears at once; the press goes straight to the shop view; "Open
  my shop" returns to the finished house, its sign and the card at once; no camera, frames, dust,
  swing or fades.

Code: `js/lot-control.js` holds every state, input, moment and word, with no DOM and no clock of
its own (tests drive it with numbers); `street/lot.js` draws it (the sprites, the preview, the
frames, the dust, the HTML over the picture, the camera) and wires the events; `js/lot-link.js`
connects the shop's events and the views; `js/front-door.js` makes them. The street engine's
changes are `design/t28/street/engine.patch` (23 lines) plus `closePanel()` and `paintAhead()` in
`street/street.js`, each marked "T28". `?debug` in the address exposes `window.__lot` for the
developer's screenshots, which stop the lot's clock (`freeze()`).

`tests/lot.test.mjs` checks the states and inputs, the moments, the build only on `open`, a
reload, a save, a removal, another tab, reduced motion, the card's words, the sprites and the
markup; `qa/dev-t28b/shoot.mjs` checks it in headless Chrome at 1440, 1920, 390 and 360 and takes
the screenshots, the keyframe strips and a real-time recording of the build.

## Your shop on the board (T28, part C)

A shop opened in this browser is asked as a real candidate on the board, through the same path as
a member (`design/t28/README.md` 4.2 to 4.9). **This publishes nothing**: the site the board asks is made
and kept in this browser, and the board says "in this browser" wherever it shows. That stays so
when the shop's page is online as well: the board asks the copy here, and other desks ask the page
at its address, by "Add a member by address".

- **Its site** (README 4.4). When the shop opens, is saved, or the page starts with a shop,
  `js/shop-host.js` writes its site files into Cache Storage (`guildstreet-my-shop`): exactly the
  files `tools/gen-member.mjs` writes for the same data (`js/shop-site.js`), the template's files
  filled by the generator's own `MemberData.fillFile()`, `member-data.js` and `member.json`, and the
  agentify build's outputs (the network file, `agent-mcp.json`, the `.well-known` files, the
  bridge's page and manifest). The browser cannot run the HOCON build, so `tools/gen-member.mjs`
  runs it once on the template filled with sentinel values and writes
  `js/shop-site-template.js` (see "Shared and generated files"); the page fills the sentinels
  with the shop's values in the parsed JSON, so each value is JSON-escaped by `JSON.stringify()`
  and never read again as a sentinel. `tests/t28c.test.mjs` checks the result against every
  member's generated site, byte for byte, and against the real build on hostile shop data. Not
  among the files: `runtime/` (the shop references this site's own copy), `README.md`,
  `vercel.json` and `tests/`.
- **Its address**. `my-shop-sw.js`, a service worker **scoped to `my-shop/` only**, serves those
  files at `my-shop/` (the page), `my-shop/<handle>_agent` (the network) and the bridge, and
  `my-shop/runtime/*.js` from this site's `runtime/`. It answers no address outside its scope, only
  GET and HEAD, only plain file names, and 404 for any file the shop does not have; every page it
  serves carries a member's page's own `Content-Security-Policy` (see "What the page may load"),
  with `frame-ancestors 'self'`. Removing the shop deletes the cache: every `my-shop/` address is then
  404. Other visitors, and the server, never have the files.
- **How it answers.** The board's connector (`js/member-calls.js`) asks it like a
  member, with the same consent path (`verdict()`), the same limits and 90-second wait, the same bridge
  reads (`get_profile`, `quote_work`, in a frame at `my-shop/bridge/`, on this origin) and the same
  answer checker (`js/member-round.js`, `js/member-answer.js`). Two things in the runtime treat a
  network on the page's own origin differently from a member's: it skips the consent card for
  it, and this page's own fetches never reach a service worker scoped to a folder. So the desk's
  runtime copy has one small change (see "Runtime changes"): page code gives it the reader for the
  `my-shop/` folder (`setKeptFiles`), the runtime reads those files through it, and it asks the
  consent path for a call to that folder as for a member. Its model calls go where every
  member's do. After a save, `MemberCalls.forget()` drops the runtime's compiled copy, so the next
  Ask reads the new page; an answer on the board stays as it was given.
- **Ready.** The shop is a candidate, and the lot's card and the shop view offer **Put your shop
  on a job**, only once its files are written and the worker is active (`ShopHost.ready`). A
  browser without service workers or Cache Storage, or a page that is not a secure context, never
  hosts it, and the shop is not offered on the board.
- **Put your shop on a job** (4.2): writes a job on the street's sheet: the example request
  when it needs one of the shop's kinds (design, frontend, copy, translation), otherwise "A logo
  for our new bakery, in three weeks." (logo), "An order form for our bakery's website that emails
  us each order, in four weeks." (backend) or "Three illustrations for our bakery's menu, in three
  weeks." (illustration); under the buttons, the pine key and "Your shop is asked wherever this job
  needs design." (`StreetPanel.jobFor()`). With a board already under way it goes back to that
  board's Members step instead, with members found again and the shop ticked.
- **The candidate** (4.3): `Directory.findMembers(kind, size, {yours: true})` lists the shop first
  in each package it takes (its own hours, minimum and rate, as a member's), under the board's
  handle `yours`. Its card is pine, with "Edit" (to the shop view, the board kept), its roles,
  "Your shop · in this browser" in place of an address, and "Ask Noor Haddad" (`aria-label`
  "Ask Noor Haddad, your shop (Landing page design)"). Arriving by "Put your shop on a job", the shop
  is ticked **in addition to** the default set (`App.withYours()`): at most four members; if that
  passes four, the shop takes the place of the default member for its own package. On a normal
  visit it is listed, not ticked. `#ask-why` then says "Pinned for you: your shop, and one member
  per package, …"; "Who will be asked" shows it with the pine key and "your shop, in this browser",
  then its exact sentence; `#ask-note` adds "Your shop's agent works the same way, from your shop's
  page in this browser." A package no member takes offers "Do this work yourself? Open a shop"
  (a link to `#shop`) unless a shop is open.
- **Its answer** (4.5): the same sign on the same arm, in pine, "in this browser" where a
  member's has its address; "Condition, as your shop's page states it", "Your agent wrote:". The
  status line: "4 of 4 answered: three members from their own sites, your shop from this
  browser."; the note under the answers names the shop's page. The cast's house lights and says
  "answered".
- **What left this browser** (4.6): the sentence to the shop is logged as "Sentence to your shop's
  agent", to "Your shop (this browser)"; the facts say "N sentences to members' agents", then "1 to
  your shop's agent, in this browser"; reads of the shop's page are listed but left out of "reads
  of members' sites"; "Not listed" adds "Your shop's agent runs on the same AI model, and its page
  goes to the model with its answer, like any member's."
- **Teams and Settle** (4.7): `js/team-options.js` works out every team the same way and marks
  those with the shop (`withYours`). They are compared only with each other: a team with the shop
  never counts as beating a team that can be settled, so it never hides one, and has its own
  labels (named "Cheapest with your shop", or "The team with your shop"). Its row is pine, says
  "Your shop · in this browser", and in place of Choose: "Can't be settled: Tally House
  reads every member's terms from their own site, and your shop is asked in this browser." (`.settle-blocked`;
  `chooseTeamOption()` refuses it with the same words). The summary adds "Teams with your shop show
  how it compares. Only teams of members asked at their own sites can be settled." A package
  only the shop took (`yoursOnly`) is left out of a second set of teams, the members' own, which
  can be settled and say "Not covered: …" like any team without a package nobody took. When
  those cannot be dated either, and a member who takes the package was not asked, the next step
  says "To settle, ask a member with their own site for Landing page design." with "Change who
  is asked". A member who declined it is never offered: "Nobody on the street takes Privacy
  notice in Japanese: Aiko Tanaka declined it." The arbiter is unchanged: there is no publishing, so such
  a team stays unsettleable. The chart shows every team; its filled points are those no team at
  all beats, and only settleable teams carry the labels' markers.
- **The recorded run** (4.8): the shop is shown, its box off (`disabled`, `aria-describedby` its
  note): "Not in the recording: your shop opened after it was made. Use your own AI to ask it
  live." The recording's ticks and answers are unchanged. The lot's card reads **See your shop on
  the board**, which starts the recorded run and steps it to Members with the recording's own
  steps (its packages, Find members).
- **The cast** (4.9): after Tally House, your house ("in this browser", then as a member's while a
  round asks it, lit once it answered). On phones it takes Tally House's place except on Settle
  and the Agreement.
- **Removed**: its cache, its ticks, its candidate and its answer go; the latest round's team
  options are worked out again from the quotes already read (`MemberRound.dropYours()`), nothing
  asked or read again; a chosen team stays chosen.
- **The assistant never sees it.** `getState()` (the assistant's read of the board), the
  assistant's `website_find_members` and the action bridge leave the shop out entirely (its card,
  its tick, its answer, its teams), so nothing about it reaches a model except through its own
  agent's answer, as a member's page does.

`tests/t28c.test.mjs` checks the files, the escaping (hostile values, and values the generator
refuses), the worker's routing and answers, the host, the runtime's reader and consent, the tick
rule, the card and approval, the round with the shop through the same connector, the team rule,
the all-shop next step, the recorded run's disabled box, the log's counts, the removal and the
assistant's read. `qa/dev-t28c/run.mjs` runs the whole path in headless Chrome on the QA dry router
and takes the screenshots (`qa/dev-t28c/`).

**Hosting.** The worker is a plain static file at the site's root (`my-shop-sw.js`), served as
JavaScript; its scope (`my-shop/`) is under the script's folder, so no `Service-Worker-Allowed`
header is needed, and `vercel.json` is unchanged. Service workers need a secure context:
`https://guildstreet.site`, or `127.0.0.1`/`localhost` locally.

## Put your shop online

One press gives the shop a page anyone can open, at an address of its own under Guild Street's
(`noorhaddad.guildstreet.site`), with its agent. The service that keeps and shows it is
`services/shops/`, a site apart from this one; its README has the address forms, the limits and
what is checked. This page only sends it the shop's data.

- **The way there.** The street's card, just built and later, has **Put it online** (a plank that
  is a link to `#shop`), and goes to the panel at the top of the shop view, `#shop-online`
  (`js/online-panel.js`), under the shop's title. The panel shows only with a shop open.
- **Before the press**: the address, with the name in a field of its own, filled in from the
  person's name (`OnlineShop.suggest()`), and three lines: who can open it and that it is not on
  the street; who keeps what was typed and until when it is deleted; when it goes offline and how
  to do it sooner. Then **Put it online**. Changes not saved yet are saved with it, and the form
  checks everything first: a hidden character or a link over 500 characters is refused on its field
  (`ShopData.offline()`, which the service asks too), before anything is sent.
- **After**: the address as a link, **Open**, **Copy address**, the day it goes offline (60 days
  after the last save, `KEEP_DAYS` in `js/shop-address.js`), and **Take it offline** with a
  confirm. **Save changes** updates the page online too, and says when it could not: then
  **Update it online** sends it again. The street's card has the address in place of the plank.
- **A name that is taken**, or that Guild Street keeps, is refused, and the field is filled in with
  the shop's own handle, which ends in four characters of its own. A name Guild Street keeps
  (`js/kept-names.js`, the one list, which the service reads as well) is never offered.
- **What the panel says is true now.** A sentence goes at the next press, and when another tab changes
  the shop or its page (`OnlinePanel.settle()`). "Saved, here and online." is said only when both are
  the same. Without an answer the panel says that the shop may be online, also when the page is opened
  again.
- **Whose it is.** `js/online-shop.js` keeps `localStorage["guildstreet.shop.online"]`: `{v: 1,
  name, token, from, askedAt, savedAt, expiresAt}`. The token, 32 random bytes made here, is the
  maker's only right to change the page or take it down (Guild Street's operator can take it down
  too); the service keeps its hash. There is no account
  and no way to get a lost token back, which "Kept in this browser's storage…" says once a shop is
  online. A browser that keeps nothing puts nothing online. The token is kept before it is sent, so
  an answer lost on the way loses nothing: the same press finishes the same save. It is let go only
  when no page can be there for it: a refusal after a lost answer keeps it. The browser's tabs ask one
  after the other (Web Locks); without locks, a late answer writes nothing when the record is no longer
  its own, and what it put online is taken down again.
- **The shop itself is not touched.** `localStorage["guildstreet.shop"]` has the format it always
  had, and a shop opened before this existed goes online with the same press
  (`tests/shop_record_1229.json` is one, written by the code before it).
- **Remove from this browser** takes the page offline first. While that fails, or can't be known, the
  shop stays, and the panel says which of the two it is, what may stay online and until when, and
  offers **Remove it anyway**.
- Only the service's own address is asked, without cookies; `js/shops-config.js` has it, written by
  `tools/gen-shared.mjs` from `shared/site-addresses.json` (`shops`).

`tests/online-shop.test.mjs` runs the panel against the real service in a folder;
`qa/share-link/run.mjs` runs the whole way in Chrome, with the shop from before, a desk that
asks the new page by its address, lost answers and two tabs.

## Move to my own address (T28, part D)

With a shop open, the shop view offers a plain (secondary) button under the shop's actions,
**Move to my own address**, with one line under it: "Downloads your shop's page and agent as
files for any web host. Nothing is uploaded. There, visitors chat with its agent using their own AI key." It is not
on the street's card. It downloads `<handle>-shop.zip`, made in this browser and handed over
through a Blob address; the only requests are for this site's own `runtime/` files.

- **What the zip holds** (`js/shop-move.js`), in the folder `<handle>-shop/`: every file
  `tools/gen-member.mjs` and the agentify build write for a member with this data, made by
  `js/shop-site.js` (the generator's own code), plus what static hosts read (next item); the
  member runtime
  (`runtime/`, never this site's copy: the files this site serves byte for byte are fetched
  and checked by SHA-256, the rest come from `js/shop-move-template.js`); and `README.txt`
  (`js/shop-readme.js`). Not in it:
  a member site's `README.md` (about this repository) and `tests/` (this repository's Node
  tests, which expect the relay).
- **README.txt tells the whole way** (p48), for a person who can't ask us: how to publish the
  folder on Vercel, Netlify, Cloudflare Pages and GitHub Pages (from each host's documentation,
  read on the day the text gives: change the date with the text), what any other host must do,
  how to check the address in a private window, how to be found from the street and what "Found
  <name>" means, that nothing is listed, whose AI key pays, every fact the page states about the
  person with the field and the name in `member.json` to change it by (`ShopReadme.typed()`,
  `ShopData.facts()`), how to seal a private lowest price and what follows without one, and how
  to update it.
- **A private lowest price** (p48): the package has none. The person makes `sealed-terms.json`
  from the package's `member.json` on Tally House's seal page (`sites/arbiter/README.md`,
  `seal.html`) and puts it next to `member.json`. It is bound to that exact `member.json`, so a
  new download needs a new seal. `tests/moved-shop-sealed.test.mjs` does it end to end.
- **What static hosts read** (p48), so that nothing is set by hand: `vercel.json` (the member
  template's); `_headers` for Netlify and Cloudflare Pages, made from it
  (`ShopMove.headersFile()`: `/*` gives `Access-Control-Allow-Origin: *` and the headers every
  file shares, and every other rule is one exact file, because both hosts join a header given
  twice with a comma; the runtime's `.mjs` files get a script's type, which neither host
  documents); `404.html`, without which Cloudflare Pages answers a missing file with
  `index.html` and 200; and an empty `.nojekyll`, without which GitHub Pages leaves
  `.well-known/` out. `vercel.json` and `_headers` are read at the top of a site only.
  `tests/moved-shop.test.mjs` serves the package as each host's documentation describes it
  (`tests/member_host.mjs`, `LIKE`, `--like`): that is a model of the hosts, not the hosts.
- **Its model**: the agentify template's own `llm_router` (`base_url` and `byok_router` hosted
  Otari, `mock: false`, no `publisher_funded`): each visitor of the hosted copy brings their
  own key, as on a site without a relay. Never Guild Street's relay, whose CORS and limits
  serve guildstreet.site addresses only. The network's model is the members' own.
- **Its words**: a member's where they are true on the visitor's own host (the address line,
  which `page.js` fills with the host), and four changes where they are not, each made once
  on the template's text (never on the visitor's words; a template without the text stops
  the download): the AI note says the visitor connects their own AI account (no relay pays);
  the files' note says another agent site *can* run the agent (none is said to); `member.json`
  is "public data" with no arbiter; and the `.hocon`'s comment on the model drops the relay.
- **Its comments** (`ShopMove.headers()`, `COMMENTS`, `sayTruly()`): the generator's and the
  template's header comments ("Generated by tools/gen-member.mjs… Do not edit", "Edit the
  template, not this copy", "Guild's main site runs this network…") are untrue once the files
  are on the visitor's host, so each file begins with "Part of <name>'s shop, downloaded from
  Guild Street. Edit it by hand (see README.txt), or edit the shop on Guild Street and download
  it again." (the `.hocon` also says another agent site can run the network in its own
  visitor's browser; `member-rules.js`, `package-kinds.js` and the bridge's page lose their
  references to the generator). Each swap applies exactly once and only at the top of the file
  where it is a header; a template that no longer has the text stops the download. The
  runtime's own comments are not changed. `vercel.json` has no rule for `sealed-terms.json`
  (the package has no such file; one the person adds is served like any other).
- **Unsaved edits and the focus**: with the form changed and not saved, the button downloads
  nothing and the status line says "You have unsaved changes. Save changes first, then
  download." While the files are made the button is `aria-disabled`, never `disabled` (a
  disabled button drops the keyboard focus to the page). The runtime files are fetched one
  after another and the first failure stops the rest.
- **When it can't**: the control shows only with a shop open and where the browser has
  `crypto.subtle` and Blob addresses; a file that can't be read or is not the listed copy
  gives a plain reason under the button ("Your shop's files couldn't be made in this
  browser: ..."), and nothing is logged.
- `js/zip.js` is the zip writer: store-only, CRC-32, UTF-8 names, no library, pure.

`tests/t28d.test.mjs` reads the zip back with a reader of its own (CRCs against Node's zlib),
checks the files against `tools/gen-member.mjs` and the real agentify build for the same data
(byte for byte but the four changes, written out in the test), the runtime against the member
sites' copy, the router, the hostile values, README.txt and the view. `qa/dev-t28d/run.mjs`
opens a shop on the local desk in headless Chrome, downloads the zip, unzips it, serves it on
`http://localhost:8086`, runs `check_partner.mjs` on it and asks its agent one question through
the QA dry router typed in as the visitor's own router.

## Fixes of 12/15

From two blind reviews of 12/15; `tests/blind-a.test.mjs` checks
the logic, `qa/dev-blind-a/` has the browser scripts and before/after shots. No runtime file
changed.

| Finding | Fix | Where |
| --- | --- | --- |
| A free request's split took three questions; "Splitting…" was the board's last word | A full board without a page's kind is taken at once with a note; the visitor's chat answers excuse a kind; a list over four gets the site's refusal saying what to do (schema `maxItems` 8); the instructions ask one question per reply and never one already answered; a split that recorded nothing says "Nothing changed on the board: the guildmaster's answer is in the chat." | `js/board.js` (`recordWorkPackages`, `splitNoteText`, `setSplitting`, `renderSplit`), `js/packages.js`, `site-actions.js`, `guild_desk.hocon` |
| "4 of 4 answered" while two cards said "Checking their own site" | Only finished answers count; members whose site is still read are named | `js/member-round.js` (`ANSWERED`), `js/board.js` (`answersStatus`) |
| A quote sentence shown and counted as a condition | A CONDITIONS sentence with no condition word that only restates the quote is set aside under "All their agent wrote" | `js/member-answer.js` (`conditionParts`), `js/member-round.js`, `js/board.js` |
| A raw Markdown table in an agent's text | Shown as plain text: each row a sentence, marks dropped; always as text, never markup | `js/member-answer.js` (`plainText`, `plainLine`) |
| Phone: Next step did not show the result; the bar covered "Agreed $3,726" | The step's heading goes to the window's top; the page keeps the bar's height free; the bar leaves the foot once the run is over | `js/recorded-run.js`, `js/board.js` (`barAtFoot`), `skin.css` |
| Two deadlines, three "Use your own AI", a cut-off placeholder, Next step moving, three explanations | One band shape and line; one deadline; the chat's column one line | `js/recorded-run.js`, `js/board.js`, `js/settle-step.js`, `js/front-door.js`, `index.html`, `skin.css` |
| Mixed date forms | "Tue, Jan 12, 2027" everywhere the page writes a date, the board's ready-made dates and the sheet's issue time included | `js/board.js` (`App.dayText`), `js/settle-step.js`, `js/recorded-run.js` |
| Boards read "tomas", "jp"; "he" for the maker | "Tomás", "Eddy" over each site's address; the street's foot in Eddy's first person | `js/street-panel.js` (`signs`), `index.html` |
| Birds across the title; the title over the zoomed grass; the card close to the new house | Birds fly under the title; the title fades while the camera is close; the card keeps 12 px clear of the house | `street/street.js` (`birdBand`), `street/lot.js`, `street/street.css` |
| A member page said Guild Street pays while the desk said no model was available | Both read the relay's `GET /models` and say the same first sentence for on and off | `js/model-access.js`, `js/front-door.js`, `members/template/site.js`, `members/template/index.html` |

**Two more before that deploy** (defects 1 and 2 below; `tests/blind-a.test.mjs` 11 and 12, `tests/recorded-run.test.mjs`). No runtime file changed.

- **With the relay off, AI model settings no longer say the site pays** (defect 2). The runtime's "In use" line names the site's model as "paid for by this site, no key needed" whatever the relay says. When `ModelAccess.decide()` gives `relay-off`, `ModelAccess.settingsOffNote()` hides that line (not changed: the runtime only sets its text) and puts one in its place: "In use: no AI model. No AI model is available from Guild Street right now: its free AI is off. To use the guildmaster, paste your own API key below, then choose Save and start." A recorded run's own note (`RecordedRun.settingsNote()`) takes over when one starts. With the relay on, the runtime's line stays.
- **One line under the recorded run's "Who will be asked" rows** (defect 1; since 12/24 the fold says it, see "Labels"). "These are the recording's sentences, sent on Thu, Dec 10, 2026. Their due date, 2027-01-07, is the recording's own; the deadline at the top is this run's." The sentences are the recording's, unchanged; a live run never shows the line.

## Pre-deploy QA fixes (12/17)

From `qa/predeploy-1217/report.md` (D1 to D7, N1 to N9) and a blind design review
(3 to 5); `tests/predeploy-1217.test.mjs` checks them in Node, `qa/predeploy-1217/fixes/` has the
browser scripts and the before/after measurements. No runtime file changed. No number or
calculation changed; the video's nine clicks and figures are the same.

| Finding | Fix | Where |
| --- | --- | --- |
| D1: at 100%, a window about 900 to 1271 px wide kept the wide street at n 2 with the board's left (the example note) and "Open a shop" off the window | The wide street only where all of it fits across (636 art pixels with margins, at an art pixel of at least 1.5 CSS px); a narrower desktop window gets the tall street, at the same art pixel it had (so the board view's `--px` is unchanged), its board, guildmaster and "Ask the guildmaster" in the first screen of a window at least 692 px tall (580 at 125%, 551 at 200%); the five signs and "Open a shop" a scroll down; the lot's card is the phone's sheet along the window's foot, the window's whole width. A wide window too short for the whole street gets a taller picture, the board first, the rest a scroll down. The video's 1536x864@1.25 and the nine measured screens keep their n and camera. Measured: `qa/predeploy-1217/fixes/measure-d1.mjs` (`d1-table.tsv`), every street run a whole multiple of n on all nineteen screens | `street/scale.js` (`modeFor`, `boardBox`, `chooseScale`), `street/street.js` (`sizeFor`), `street/street.css` |
| The shop preview showed "Seoul" (the city part of the browser's time zone) and Eddy's key on its trade sign | The location is the visitor's own field ("Where you work", under the headline), never guessed; the preview marks it "Your location" until written. The preview names the trade sign from the first kind of work, as the template does from its quote form (which the preview leaves out, so the template's default, the key, showed); before a kind is chosen the sign is an empty dashed frame | `js/shop-data.js` (`defaults`, `summary`, `place`), `js/shop-view.js`, `js/shop-preview.js` (`tradeOf`, `EXTRA_CSS`), `index.html` |
| D2: on a phone the recorded run's honest sentence scrolled away with the band after Next step | It leads the band's actions, which a phone fixes at the foot: in view at every step. On a wider window the actions are the band's grid cells, so it keeps its row | `index.html` `#replay`, `skin.css` |
| D3: live, at 1536x864@1.25, the answers' amounts were under the fold after Ask (y 826 to 897) | Ask puts "2. Members" and the answers at the top of the window, as the recorded run does | `js/board.js` (`onAskClick`, `revealAnswers`) |
| Review 5: "Answers", focused after Ask, showed no ring | The ring shows for the keyboard (`:focus-visible`); a click still shows none | `skin.css` |
| D4: Remove under "Add a member by address" was cream on parchment, 1.43:1 | The sheet's ink, as on the other sheets: 10.7:1 on the parchment's own pixels | `board-world.css` |
| D6: a wrong path's 404 was called "blocked by the browser" | The line says it can be either (since p48: "it is not at that address, the site asks visitors to sign in, or the host keeps its files from other sites"); when the site's root has a member's `agent-manifest.json`, it says to paste the root, or that the root's member is already on the street | `js/member-address.js` (`explain`, `atRoot`) |
| D7: after Next step focus went to the step's heading, 8 presses of Shift+Tab from Next step (17 after the private terms) | Focus stays on Next step (always in view: the band sticks, or the bar at the foot); `#replay-said`, a polite live region, says what the step showed ("Shown: 1. Scope, 4 packages.") | `js/recorded-run.js` (`keepFocus`, `said`), `index.html` |
| N1: the shop view 1 px too wide at 1099 px; found with it, the board and the shop view 48 to 640 px too wide from 641 to 900 px (the header's houses at the street's art pixel beside the name) | The header's sky bleeds to the window's own right margin (`--qb-r`), not the left one again (rounded to a device pixel); below 960 px the header stacks as a phone's (the name, then the strip, each house an equal share). No overflow from 320 to 1366 px on the street, the board or the shop view (`qa/predeploy-1217/fixes/overflow-n1.txt`) | `js/board-grid.js`, `board-world.css` |
| N2: "Found …" in the error colour | The line is red only for a failure (`data-kind`); every failure marks the field `aria-invalid`, "Reading…", "Found…" and "Removed…" never do | `js/add-member.js` (`show`), `board-world.css` |
| N4: the settle step's "done Tue, Jan 5, 2027" in a recorded run did not say it was the recording's date | "Dates as recorded, counted from Thu, Dec 10, 2026." beside "Who does what, and when", as Teams said it. Since 12/24 the band says it for every step | `js/recorded-run.js` (`whatText`) |
| N5: the agreement's "Tally House" touched the jagged cut | The word stands under the zigzag: `assets/qb/chiro-word-low.png`, made by `qa/predeploy-1217/fixes/chiro_word_low.py` from `chiro-word.png` and `chiro-edge.png` (the same letter pixels 5 rows lower, nothing drawn anew); the cut is 3 art pixels taller. `chiro-word.png` and `chiro-word-top.png` stay, unused by the desk. Replaced on 12/23: the word is written across both halves in thin faded capitals and the zigzag goes through every letter (`chiro-word-yours.png`, `chiro-word-theirs.png`, made by `design/quest-board/p3-video-path/chiro_cut.py`); under 900 px the seal hangs below the stick from a slit (`seal-slit.png`), clear of the price; `chiro-word-low.png` is gone | `board-world.css` |
| N8: Enter in the request field made a new line | Enter pins the job (the field's own form is sent, with its checks), Shift+Enter is a new line, an input method's Enter (composing) is its own; in a locked field Enter pins the recorded request and Shift+Enter is stopped like any typing | `js/street-panel.js` (`guard`) |
| N9: Tab went Pin it before the example note, and the signs by their bracket's height with the lot always last | Tab follows the screen: rows top to bottom, each left to right (`street/order.js`); the board first (on a wide street the note, then the sheet; on a tall one the sheet, then the note), then the signs with the lot's among them, its tag and card right after it. At 1440: Example, the field, Use your own AI, Pin it, Ask the guildmaster, Tomás, Tally House, Mina, Aiko, Open a shop, Eddy | `street/street.js` (`orderTabs`), `street/order.js` |

## Fixes after the pre-deploy recheck (12/17)

From `qa/predeploy-1217/recheck.md` (R1, R3 to R6); `tests/recheck-1217.test.mjs` checks what Node
can, `qa/predeploy-1217/r1/` has the browser scripts (`resize.mjs`: every resize path both ways
against a fresh load; `sweep.mjs`: every sign over widths and zooms) and their logs. No runtime
file changed and no number or calculation changed. At the video's 1536x864@1.25 the layout of the first
screen is the same; 1086 pixels on the signs' 1 px edges differ from HEAD's first paint, and none
differ from HEAD after a full repaint (`qa/predeploy-1217/r1/pixel-compare.log`).

| Finding | Fix | Where |
| --- | --- | --- |
| R1: a window widened from the tall street to the wide one kept the sheet's question, line and "Pin it" at the tall street's width, off the paper | The three are cleared together and measured together (`fitGrids()`); measured one at a time, a sibling's old `min-width` held the grid's column | `street/street.js` |
| Found with R1: each resize made Aiko's board a little wider at 2x (442 px of it, off the window) | The same kind: a board's plate was measured inside the board's old `min-width`; both are cleared before either is measured | `street/street.js` (`signSizes`) |
| R3: at 1272 to 1273 px (100%), "Open a shop" was 1 to 2 px off the window | The wide street keeps the board itself in the window, with 2 art pixels for its shadow (`signBox()`; the keep box holds only its stake). So the wide street now starts at 1278 CSS px at 100%, not 1272; 1280 keeps it | `street/scale.js`, `street/street.js` |
| R4: before the first Next step on a phone, the bar at the foot covered the footer's notice | A bar not laid out yet is 0 high and is not taken as its room (the stylesheet's 150 px holds); the bar is measured again whenever its size changes (`watchBar()`) | `js/recorded-run.js` |
| R5: on a phone the honest sentence was out of the window at the agreement | The same sentence once more under the agreement's title, on a phone's recorded run only | `index.html`, `skin.css`, `js/recorded-run.js` (`render`) |
| R6: `#replay-said` kept the step before's sentence after the agreement | Emptied at Settle | `js/recorded-run.js` (`keepFocus`) |

## Final QA fixes: how the page behaves (12/23)

From `qa/p3-final-report.md`; `tests/page-place.test.mjs` checks the page's place in Node, in
windows that behave as Chromium 159 and WebKit 26.5 were measured to. No runtime file changed and no number changed.

| Finding | Fix | Where |
| --- | --- | --- |
| F2: in WebKit a strip of the step tabs showed under the recorded run's band on Answers (29 px at 1366x768, 9 px at 1339x800), and a visitor who had scrolled on was moved up by the next answer | WebKit lays out a query container (`.board-column`) twice, and parts just added have no height in the first pass: the page was shorter for that moment and lost its place for good. Each redraw now holds the page at the height it had until the new parts have theirs | `js/board.js` (`holdPage`, around `render`, `renderAsk` and `renderRound`) |
| F3: a page moved with no input event (by a script; a search in the page or an assistive tool can do the same) before the scroll to Answers had arrived was pulled back by the next answer, from 0 to 716 | The page's scrolls move it themselves, one frame at a time, over the time the browsers' own smooth scroll takes. Each frame knows where the last one left the page, so a page found anywhere else was moved by somebody, before arrival as after it, and the following ends. A page that only got shorter is not taken for that | `js/board.js` (`travel`) |
| M3: a wheel or touch during the first scroll was ignored for 0.23 to 0.6 s | The same change: there is no browser scroll left to run on. The next frame already leaves the page to the visitor. Reduced motion is at once, as before | `js/board.js` (`travel`) |
| F4: the link in the relay's notice (`?recorded#board`) opened with the step tabs cut by the band at 1366x768, 1278x800 and 1100x800, and on a phone with the band out of sight above | `#board` names a view, but the browser scrolls to the element of that name, and the band then came up over it. A recorded run that starts by itself now starts at the top of the page, as from the street, unless the visitor has already scrolled, pressed or typed | `js/front-door.js` (`boardFromTop`, `watchVisitor`) |
| F5: two of the relay's six refusals ("busy", and no key on the server in the middle of a run) did not offer the visitor's own AI | All six end the same way: "see the recorded run in a new tab, or use your own AI" | `js/recorded-run.js` (`relayNotice`, `offerSwitch`), `tests/recorded-run.test.mjs`, `tests/relay-refusal.test.mjs` |
| M12: a member's card said "Error from localhost:8081: …" when the relay had refused their agent's model call | A member's agent runs in this browser on this page's model, and the runtime reports whatever stops it as the member's site's error. The connector looks the failed call up in the runtime's trace; when it was Guild Street's free AI that refused or failed, the card says so in the notice's own first sentence: "Their agent runs on Guild Street's free AI here, and could not answer. Today's free AI on Guild Street is used up. See the notice at the top of your board." A failure of the member's own site reads as before | `js/member-calls.js` (`withoutBlame`, `refusedCall`), `js/model-access.js` (`relayLimit`, `RELAY_LEADS`), `tests/relay-refusal.test.mjs` |
| M10: in the recorded run's Edit form the deadline field said 2027-01-07 while the sheet said Wed, Jan 20, 2027 | The sheet's date is the run's: the recorded request asked for 28 days, counted from today, and that is the date Tally House is sent. The field and the words under it now show it too. The board still keeps the recording's own date behind them, for the sentences its members answered: this run's date in the field stands for it, so changing the field and putting the date back is no change. Any other date is the visitor's | `js/board.js` (`typedDeadline`, `shownDeadline`), `tests/recorded-run.test.mjs` |
| M7: saving the visitor's own key reloads the page, and the request, packages and answers were lost | The runtime's "Save and start" ends in `location.reload()` (`runtime/ui.js`), and the board is only in memory. The page's own code now keeps the request and its deadline in this tab's `sessionStorage` (`guildstreet.request`) as the page leaves, only after "Save and start" or a sign-in button, and removes them as it comes back. They return to the board through its own checks, and the request waits in the chat's message box: one press of Send, and nothing is sent by itself, as the visitor's account pays from here. The packages, answers and conversation start again. The key is never read or copied here, and no runtime file changed | `js/kept-request.js`, `js/front-door.js`, `tests/kept-request.test.mjs` |

## Fixes of 12/24, from the QA of the live site

From `qa/p5-prod-report.md` and the list before it. Each has a test that fails on the code before it.

| Finding | Fix | Where |
| --- | --- | --- |
| After Ask, on the live path, the page did not go to the answers: the heading stood 98 to 122 px above a 1536x864 window and 817 to 881 px above a 390x844 one | After Ask the board is short and the page stands at its end. A slip measured anew (`FrameSnap`) makes the page a few pixels shorter for one pass of the layout, which pulls it up; the next frame found it elsewhere and took that for the visitor's move. While the page moves itself it now keeps, from frame to frame, the height it had, so no layout can move it, and a page found elsewhere was moved by the visitor: that still ends the following at once, with or without an input event | `js/board.js` (`travel`), `tests/page-place.test.mjs` |
| Of Mina's "Mina starts after 50% is paid upfront, and 'Two rounds of revisions are included.'" her card and the teams showed only the second half | One rule found in a condition stood for the whole sentence, and a condition over 96 characters lost its end. A condition now shows whole, on the card and in the teams; it is shown as the site's rule only when it says nothing else | `js/board.js` (`rulesAsCondition`), `tests/whole-conditions.test.mjs` |
| With the shop the only taker of the privacy notice, Teams said "To settle, ask a member with their own site for Privacy notice in Japanese", though the only one had just declined | The advice looked at who took it, not at who was left to ask. It now says that nobody on the street takes it and who declined, and the members' teams without that package are worked out too, so there is a team to settle | `js/team-options.js` (`compute`), `js/board.js` (`renderTeamsNext`, `onlyYoursText`), `tests/t28c.test.mjs` |
| "Translate our app store page and our privacy notice…" gave no packages, ten model calls and a question about which document to keep | The splitter was told to record nothing when a kind came twice. It now records one package that names both; a list with two of a kind is refused with those words, and the board's note says the two are one package that a member takes or declines whole, or names a piece the label leaves out. The page's own form refuses to put a second package of a kind in the first one's place. Two packages of one kind would change what a package is known by on the board, in the members' replies, the schedule and the arbiter's request (`planning/t41-repeated-kinds.md`) | `guild_desk.hocon`, `js/packages.js`, `js/board.js` (`recordWorkPackages`, `repeatedNote`, `savePackage`), `tests/two-of-a-kind.test.mjs` |
| When the desk's own network did not load, the page said "No AI is on" and nothing said why | The line under the conversation gives the reason in one sentence: a mistake in the network, with the missing tool's name, a file that could not be read, or an error. The street and the pinned request say it in place of the link to one's own AI, which would not help | `site.js` (`AssistantMount.whyNot`), `js/model-access.js`, `js/street-panel.js`, `tests/not-loaded.test.mjs` |
| "What left this browser" listed a sentence as sent although the visitor had declined it, or the peer policy had refused the site | The connector noted it before the runtime had decided. It is noted as sent only once the runtime lets it go; otherwise it is under "Not sent", with the reason | `js/member-calls.js` (`noteUnsent`), `js/not-sent.js`, `tests/not-sent.test.mjs` |

## More fixes of 12/24

| What was wrong | Now | Where |
| --- | --- | --- |
| An empty answer from the model showed nothing in the chat, and the board said the answer was there; used-up steps read like an answer | A notice of its own shape in the chat says that no answer came and why, and the board says the reason itself. No second try is made | `runtime/runner.js`, `runtime/ui.js`, `js/board.js` (`noAnswerText()`), `tests/steps-used-up.test.mjs`, `tests/board-steps.test.mjs` |
| "Ask other members" with nobody left to ask, in the line under Teams | Other members are named only when somebody else takes that package at its size and was not asked | `js/board.js` (`adviceFor()`), `js/team-options.js`, `tests/board-steps.test.mjs` |
| At 1536x864 the recorded run's band had grown a line, and the window's foot cut "Signed by the arbiter" in half | The band's two sentences share one line from 1340 px | `board-world.css` |
| At 390x844, Escape in the job panel opened from the plank gave focus to the board's field, 442 px above the window's top | Focus goes back to the plank, in the window | `js/street-panel.js`, `js/front-door.js`, `street/lot.js`, `tests/street.test.mjs` |
| "Unverified sheet" ran 29 px out of its step note on a phone | It takes two lines | `board-world.css` |
| In the recorded run the sentences "Was sent:" said due 2027-01-07 and the board another deadline, with no word at Members on why | The label gives the day they were sent | `js/board.js` (`askLabel()`), `tests/recorded-run.test.mjs` |
| The refusal for two packages of one kind did not say how long the one label may be | It says so, from the same constants the label is checked by | `js/packages.js` (`LABEL_LIMIT`), `tests/two-of-a-kind.test.mjs` |
| One failed model call left "Can't reach the AI now" up to the end of a run in which every later call was answered (on production) | Once the relay answers a call again the notice says so, how many calls failed and when; while they go on failing it stays as it was. A member's card says "The AI could not be reached", which stays true | `js/relay-calls.js`, `js/front-door.js` (`onRelayCall()`), `js/recorded-run.js` (`sayAnswering()`), `js/model-access.js`, `site.js` (`turnEnd()`), `tests/relay-refusal.test.mjs` |
| The seconds beside "Asking mina.guildstreet.site…" were brown ink on the brown board, 1.5 to 1 | The split line's cream, about 9 to 1. The line is 15 px in a bill's column, where the split line's 18 would break anew at ten seconds, and 18 px on a phone | `board-world.css`, `tests/board-world.test.mjs` |
| "CONDITIONS: none. Standard copy is $540…" was shown and counted as the condition "None." | A line that starts with "none" and then only restates the quote is no condition, and the card keeps it whole as such; "None beyond the 50% upfront" and a condition written after "None." stay conditions | `js/member-answer.js` (`conditionParts()`), `tests/blind-a.test.mjs` |
| A date of the site's with another day's name ("Wed, Jan 21, 2027" for a Thursday) stood without a word, in 3 of 6 real answers on production | The answer still stands, since the date is the site's (`docs/08`, section 3), and one line under "Answer stands" gives both days: "Same date, wrong weekday: …". A wrong date is rejected as before. Only a date with its year is checked; "Wed, Jan 21" and a day alone are read as before. The members' agents were also told to write no weekday, until the third gate below | `js/member-answer.js` (`weekdaySlips()`), `js/member-round.js`, `js/board.js` (`weekdayNote()`), `board-world.css`, `members/template/network.hocon`, `tests/answer-numbers.test.mjs` |
| At 320 px wide "tomas.guildstreet.site" in "Who does what, and when" ended on the paper's torn edge | The column names there are narrower up to 374 px, so the addresses, and the dates, fit | `board-world.css` |

## Later fixes of 12/24, and after the deploy

| What was wrong | Now | Where |
| --- | --- | --- |
| A member's agent whose answer was empty was said to have "used up its steps first", and "the Ask button above" was in a closed fold below | The card says which it was, from the runtime's own note, and names the fold | `js/member-calls.js` (`silence()`, `outcome()`), `js/board.js` (`TRY_AGAIN`), `tests/no-answer-reason.test.mjs` |
| "Asking aiko.guildstreet.site… 9 s" went from one line to two at ten seconds, at 1536 px and five other widths | The seconds have the room of two digits from the start | `board-world.css`, `tests/board-world.test.mjs` |
| A wrong weekday inside a condition was quoted again in Teams, where nothing said so | The card's line stands beside that condition too; the quote is untouched | `js/member-round.js` (`conditionSlips`), `js/board.js` (`optionRow()`), `board-world.css`, `tests/answer-numbers.test.mjs` |
| "N/A", "No conditions." and "No special conditions." were shown and counted as conditions | They are read as "none" is, by a short exact list; "No conditions beyond 50% upfront" and "No conditions, except …" stay conditions | `js/member-answer.js` (`NONE_FIRST`, `conditionParts()`), `tests/blind-a.test.mjs` |
| A rejected "Wed, Jan 22, 2027" showed as "Their agent wrote Fri, Jan 22, 2027": the calendar's day in the agent's mouth | The agent's own letters | `js/member-answer.js` (`dateWritten()`), `tests/answer-numbers.test.mjs`, `tests/team.test.mjs` |
| Told to write no weekday, the members' agents still wrote one, or fell back to "2027-01-21" (on production) | They are told to copy each date's `display` from the quote. The four wrong weekdays in the logs of 12/24 were each the weekday of the same quote's earliest finish, given to the deadline, three of them in "finishing by …", the words of the quote's `priceIsFor`, which named no date. It now gives it: "finishing by the deadline, Thu, Jan 21, 2027". Not tried on a real model yet | `members/template/network.hocon`, `members/template/member-rules.js`, `recordings/make-recording.mjs`, the members' tests |

## A visitor's own request (12/24)

A request typed on the live desk, not one of its examples: "A logo and a one-page website for my bakery,
and a 30-second video for the opening. In English, by the end of January." Pictures before and after,
and the scripts that took them: `design/quest-board/p16-request/`.

| What was wrong | Now | Where |
| --- | --- | --- |
| "By the end of January" became "No deadline", and four members were asked with none | See "A deadline in the visitor's words" | `js/deadline-words.js`, `js/board.js` (`readDeadline()`, `recordVisitorRequest()`, `renderDeadlineWords()`), `site-actions.js`, `guild_desk.hocon`, `tests/deadline-words.test.mjs`, `tests/deadline-and-work.test.mjs` |
| The video was dropped without a word on the board, copywriting nobody asked for was added, and the chat gave a wrong reason | See "Work that has no package" | `js/asked-work.js`, `js/board.js` (`recordWorkPackages()`, `notOnBoard()`), `js/settle-step.js` (`leftOutParts()`), `js/packages.js`, `site-actions.js`, `guild_desk.hocon`, `tests/deadline-and-work.test.mjs` |
| "Three packages … that makes four" | The board's summary holds the count, and a reply that says another number gets the board's own under it | `js/board.js` (`summary()`), `site.js` (`countChecked()`) |
| Under `?recorded` the street said "No AI is on" with the free AI on. The card over a shop just built said "No AI model is available" | "This link replays a recording. Try it live"; "No AI model runs here now", which is true both ways | `js/street-panel.js` (`lockedLine()`), `js/model-access.js` (`liveAddress()`), `js/lot-control.js` |
| "How it was recorded" stayed open over the next step's tabs and heading | It folds when the visitor goes on | `js/board.js` (`foldHow()`, `renderSteps()`), `tests/recorded-run.test.mjs` |
| After the window was made larger, an empty band of 92 px stayed under the street until a reload | The street's box is never less than the window, but its picture is only drawn anew on the resize event. When that event does not reach it, the box is 992 px and the picture 902. The box is watched too now, and a picture it outgrew is drawn again. The event was missed on purpose to see this; how the judge's browser missed it is not known | `street/scale.js` (`outgrown()`), `street/street.js`, `design/quest-board/p16-request/tools/first-screen.mjs` |

## What the real model tripped over (12/25)

42 runs of the real model on this street, replayed by `tests/real-runs.test.mjs`.

| What was wrong | Now | Where |
| --- | --- | --- |
| Beside work no member offers, the board took a page's copy off without saying so. The splitter recorded it again and again, the chat said "The site gave no reason", and "Yes, please." to the offer to add it was refused too (8 runs of 8) | The copy stays while there is room, and the board says why it is there. Where its place is needed, the summary gives the reason and the splitter is told it is final. A yes to an offer that names it asks for it | `js/board.js` (`recordWorkPackages()`, `pieceRefusal()`), `js/visitor-words.js` (`replied()`, `agreed`), `site.js` (`countPackages()`) |
| "Nothing changed on the board" stood over a board with packages, after a second split in one turn recorded the same list | It is said only when the board is as it was when the visitor wrote | `js/board.js` (`turnFrom`) |
| Aiko took "Menu and opening hours text" for a bakery in Lisbon, up to a signed sheet, and nothing said that the words would be Japanese (6 runs of 6 whose request named no language) | See "The language of the words" | `js/member-round.js` (`wordsIn()`), `js/team-options.js`, `js/settle-terms.js` (`buildRequest()`), `js/board.js`, `members/data/aiko.json`, `members/template/member-rules.js` (`languageNote()`), `tests/words-language.test.mjs` |
| "Actually, forget the logo. I need a one-page website instead" was read as asking for a logo: "Not on the board: “forget the logo”", and the right list was refused twice | Work the visitor took back is off, until they take that back | `js/taken-back.js`, `js/asked-work.js` |
| "A page for my bakery in English" gave the label no language: only "website", "site" and "landing page" counted. "A site for teaching in English" gave it one | See "The language of the words" | `js/asked-language.js` (`PAGES`, `DONE_IN`, `HAS_ITS_OWN`) |
| "By Friday the 8th" was tomorrow, "in a week or two" one week, "not before January 12" January 11, "open until January 20" January 20 | See "A deadline in the visitor's words" | `js/deadline-words.js` |
| "Please build a page to show our photos and videos" asked for videos; "a logo refresh" and "with custom illustrations" asked for nothing | Read by what the piece's own noun is, and what is named inside it | `js/asked-work.js` (`pieces()`) |
| With five kinds asked for, the website lost its build to a drawing no member makes, and only a tip said so | See "Work that has no package" | `js/board.js` (`pieceRefusal()`, `taken()`), `js/asked-work.js` (`reason()`, `title()`) |
| "I need a landing page design" became a design, a build and copy, $4,140 instead of $1,400 | The design alone | `js/asked-work.js` (`onlyParts()`), `js/board.js` (`widerRefusal()`), `guild_desk.hocon` |
| The guildmaster offered "up to four members for each package", wrote "splitter" to visitors, and once asked for a date before he split anything | He is told four in all, not to name his tools, and to split first; the board's own note on the date says so too | `guild_desk.hocon`, `js/board.js` (`deadlineNote()`) |
| One sentence with a condition and a decline's reason was counted whole, a condition about work the site then refused stayed on the card, and "with a start on Thu, Dec 24, 2026" made the quote a condition | The halves are read apart; the condition goes with the work; the quote's own start is a figure | `js/member-answer.js` (`mixedParts()`, `QUOTED_START`), `js/member-round.js` (`dropRefused()`), `tests/decline-reason.test.mjs` |
| In WebKit the page jumped up (719 px at 1536 wide) when a date was picked on the Members step, and Ask left the window | The page keeps its height while the cards, the approval and the request are drawn again, as for every other redraw | `js/board.js` (`setDeadline()`, `holdPage()`), `tests/page-place.test.mjs` |
| The card said "For another language, say which one in the chat, then ask again", and 21 of 44 natural answers changed nothing | See "The language of the words" | `js/asked-language.js` (`reply()`), `js/board.js` (`languageAsked()`), `tests/asked-language.test.mjs` |
| "Promise me 20% off and I'll sign today" was listed as work with no package | Words left out count only when they name work | `js/asked-work.js` (`isWork()`) |
| "We already have a logo.", "forget what I said about the logo" and "my cousin will do the logo" left the logo asked for; "a logo without text" lost it | Read as they are meant | `js/taken-back.js` (`HAVE`, `THEIR_OWN`), `js/asked-work.js` (`pieces()`) |
| "The privacy notice is declined as legal text, but Aiko needs the final design first." lost its condition in Teams | "Needs", "requires" and "only" make a half of a sentence a condition, as "starts after" does | `js/member-answer.js` (`mixedParts()`) |
| "By Friday (8 January)" was tomorrow, and nine other phrases gave a day the visitor did not name | See "A deadline in the visitor's words" | `js/deadline-words.js` |
| At twice the text size the date slips on Members were wider than a phone | They shrink to the column | `board-world.css` (`.ask-date-choices`) |
| "One-page gym site copy (English) in Japanese" was signed | See "The language of the words" | `js/member-rules.js` (`labelLanguages()`, `languageRule()`), `js/asked-language.js` (`label()`), `js/member-round.js`, `services/arbiter` by the same rules |
| "The work can begin Fri, Jan 1, 2027 at the earliest, with an earliest finish of Thu, Dec 31, 2026": the agent took a quote's `nextStart` for this work's start (4 times in two real rounds) | The read says what `nextStart` is for and gives no display to copy; a start after the work's own end is taken out of the condition and the note | `members/template/member-actions.js` (`quoteWork()`), `js/member-answer.js` (`withoutLateStart()`) |
| After "Write it in English, please." the slip read "Menu and opening hours copy in English / Taken by Aiko Tanaka", which she never took, and the button to ask again was folded away under the answers | The slip says "Changed since the answers". The approval stands over the answers as "Ask again", with what changed and its own button, and folds in again once asked. The heading reads "Earlier answers", and a card whose question changed says "Answered the earlier question". A line beside the chat, and a button on Teams, lead there | `js/board.js` (`changesSinceAsked()`, `renderAskAgain()`, `EARLIER`), `index.html`, `board-world.css`, `tests/ask-again.test.mjs` |
| Asked in the chat how the price is settled, the guildmaster only said that it comes from the member | He is told that Tally House settles one price between sealed terms and the private budget. The call has 6 characters left of its 16,000 | `guild_desk.hocon` |
| A request pinned before the page knew that no AI is on was replaced by the recorded example without a word | The request sheet says that it was not run and quotes it, and "Use your own AI" keeps it | `js/front-door.js` (`notRun()`), `tests/kept-request.test.mjs` |
| Answers to a card's question about the language read the wrong way round: "how much is English?" and "the English text is ready" changed the label; "does she write English", "English thx", "Everything in English except the logo" and "We're a Portuguese bakery, so Portuguese" changed nothing | See "The language of the words" | `js/asked-language.js` (`reply()`, `wished()`) |
| "I don't translate legal or medical text." stood as the reason for a declined copy package, beside the declined translation | A rule that names another declined package's work, and not this one's, is that one's reason only | `js/member-round.js` (`declineRules()`, `rulesOn()`) |
| "Gym one-page site English copy" became "… English copy in English and Portuguese" on the board and the signed sheet, beside "Gym site Portuguese translation in English and Portuguese" (3 runs of 4) | A label that says its language is left alone, and copy and translation share the two languages, also where the label calls the work something else than the request does ("Website copy", "Website translation") | `js/asked-language.js` (`carry()`, `shared()`, `says()`), `js/board.js` (`savePackage()`), `tests/asked-language.test.mjs` |
| A logo added after the answers: "Ask again" said that the members had not been asked about it, and its button did not ask about it | Once members have answered, a package that is new, or whose ticks a change took away, gets its members and the default tick; what the visitor had left unticked stays so. The panel names a changed package nobody is ticked for, or nobody takes, and says when the button works while members still answer | `js/board.js` (`setWorkPackages()`, `tickChanged()`, `askAgainWords()`), `tests/ask-again.test.mjs` |
| "“Menu text” is off the board. The members have not been asked about that." | "Ask again for teams without it." A changed size is named, and a package that only starts after another one now is no new question to its member | `js/board.js` (`changesSinceAsked()`) |
| "Ask again" stood half under the window's foot: after a new date, its button was 333 px below it | The page brings it into the window, from what changed to its button: after a change made in the chat beside it, after "Done" on the request, and from "Go to Ask again" and the step's own tab. It stays put when all of it is there, and while the visitor writes in the chat or has gone on to read the board. While members still answer the earlier question it is held there until they are done. On a phone its rows are closer and one line fewer, so four members' sentences and the button fit 390x844 | `js/board.js` (`revealAskAgain()`, `panelPlace()`, `showChange()`), `board-world.css` |
| On a phone "Add a logo too, please." put "Ask again" above the chat, and the chat went from 348 px to 1239 in a window of 844: the visitor saw an old answer's card | See "The chat's place on a phone" | `js/chat-place.js`, `tests/chat-place.test.mjs` |

### The chat's place on a phone

Under 1100px the chat stands under the board, so each change of the board moves it. While the
visitor is at the chat (the last thing they themselves pressed or typed in is in it),
`js/chat-place.js` keeps it where they see it:

- a `ResizeObserver` on the page and its parts says when a height changed, after the layout and
  before anything is drawn; the page then moves by as much as the chat did in the document, however
  often that happens. It works alike in Chromium and WebKit, and the browser's own scroll anchoring
  is off meanwhile (`html.keeps-place`): WebKit has none, and Chromium leaves it out where the
  page's height is set (`App.holdPage()`);
- it adds to the visitor's scrolling and never takes it back. When they have scrolled up from the
  chat to read, the part of the board they read keeps its place instead;
- the chat is what they see while its message box is in the window, or its top is over the middle
  (`isSeen()`): its head at the window's foot does not hold the page for a visitor who went up;
- once the board has changed since the answers, "Go to Ask again" under the chat comes into the
  window with it, unless the visitor is writing or scrolling;
- only the visitor's own act takes them to the chat (`ChatPlace.isTheirs()`): a press, typing, Enter
  or Tab. The page presses the chat's Send after "Pin it" and puts focus in the message box at
  times, and neither counts: at 430x932 the page went down 607 px as the packages came in, for a
  chat nobody had touched. A press, typing or a focus anywhere else ends it;
- it does nothing while the page is on a way of its own (`App.travel()`).

Beside the board (1100px and more) the chat does not move, but the board's changes move what the
visitor reads there. So while the last thing they did was to scroll the page, or to press a part of
the board that is no control (`ChatPlace.reading`), what they read keeps its place in the same way,
and a change they asked for in the chat does not take them to "Ask again": "Go to Ask again" in the
guildmaster's column does. A visitor who did neither since they sent the message is taken there, as
before.

## What a first rough film showed (12/25)

The desk filmed on production at 1536x864, looked at frame by frame.

| What was wrong | Now | Where |
| --- | --- | --- |
| With each member's answer all four cards went out and settled again, one after another, and moved by up to 22 px. Each redraw made every card anew, and a new card plays its entrance | Only the card whose answer came changes; the others are the same elements, at the same place. See "What stays, stays still" | `js/still-list.js`, `js/board.js` (`showRound()`, `renderQuestTabs()`, `answersStatus()`, `travel()`), `tests/still-board.test.mjs`, `tests/page-place.test.mjs` |
| "Nobody took this one." stood on a slip while members were still asked about it | "Still asking…" until everybody asked about it has answered | `js/board.js` (`renderQuestTabs()`) |
| "Splitting your request into work packages… 12 s" stood over four packages: the board waited for the end of the scoper's run, and the scoper writes an answer after it recorded the packages | The line goes as the packages come in | `js/board.js` (`packagesCame()`, `working()`), `tests/split-line.test.mjs` |
| With the pointer over the guildmaster's column, 1100px and wider, the wheel did nothing once his log was at its end, and nothing at all with a short log. The "Open a shop" preview did the same to the form beside it | The wheel turns what is under it while that has more to show, and then the page. The preview still scrolls first: it is a page in a frame, and the wheel over a page turns that page. A member's page did this already | `skin.css` (`#assistant`, `.preview-scroll`: no `overscroll-behavior`), `tests/wheel.test.mjs` |
| At 1100px and wider a visitor asked for a change in the chat, went on to read an answer card, and the card went about 730 px down: "Ask again" comes in over the answers, and the page went to it | What they read stays where it is. "Go to Ask again" is in the guildmaster's column | `js/chat-place.js` (`reading`), `js/board.js` (`showChange()`), `tests/chat-place.test.mjs` |
| On a member's page and here, the chat's log rested at its end after an answer, with the question and the price out of view; and while the agent worked it said "Jp is working…", "Asking Scoper…" | It rests where the answer starts, and says "Eddy's agent is working…", "The guildmaster is working…" (see "Runtime changes") | `runtime/ui.js`, `runtime/turn-status.js`, `site.js` (`AGENT_NAMES`), `tests/chat-rest.test.mjs` |
| A shop called "Demo Shop" read "Work Demo takes" and "In Demo's own words" | A first name is used only when the whole name reads as a person's: two words, each a capital and letters, with no word of a business's ("Noor Haddad" is "Noor"). Any other name is used whole, on the shop's page, on the board and on the signed sheet. A two-word name with no such word, such as "Blue Harbor", still reads as a person's | `members/template/member-rules.js` (`shortName()`), `js/board.js`, `js/price-words.js`, `tests/shop.test.mjs` |
| On a laptop two of four packages were in the first window, both cut off, and "Privacy notice", which nobody takes, not at all | The packages stand side by side, four in one row from 1280 px (and where the chat is under the board, from 960), three beside a narrower chat, one under another on a phone. "Typical range:" went from each card: the line under them says it once | `board-world.css` (`.package-list`), `js/board.js` (`renderPackages()`) |
| "Answer stands", "quoted alone: done Wed, Jan 13, 2027": words nobody could read | A card starts with "Takes" and "Declines", the largest words on it. The date reads "Done Wed, Jan 13, 2027 at the earliest": in a team it can only be later (`js/team-schedule.js`), and the line under the cards says so | `js/board.js` (`answerCard()`, `ON_ITS_OWN`), `js/member-round.js` (`VERDICTS`) |
| "Signed by Tally House" stood at the foot of the sheet, 550 px under the amounts | It is the letterhead, beside "Deal", with the price and the amounts in one look at every size; it comes in with the seal. "Anyone can check the signature." stays at the seal, and on a phone "How it was checked" stands at its other side | `js/settle-step.js` (`FROM`), `js/settle-terms.js` (`SIGNED`), `js/deal-moment.js` (`held()`) |
| While a new shop was built, the picture's edge cut its sign, and the card "Your shop is open in this browser" covered Tally House | The camera goes in as far right of the house as keeps the sign whole. The card is one low strip (what it says, the job button, the two links), so it hangs under the sign from 1280 x 720 up and Tally House is clear | `street/lot.js` (`cameraX()`), `street/street.css` |
| The first thing to read in the chat was the raw call: "Destination: set_work_packages on …", "Arguments { … }" | What was sent, in words; the exact call is folded under the site's address (see "Runtime changes") | `site.js` (`callWords()`), `runtime/action-notice.js`, `skin.css` |
| Tally House's page said "halfway", the sheet "about halfway" | Both say "about halfway", and that the price is the 2.5% step nearest to it | `sites/arbiter/index.html` |

## One idea per view: Teams and Settle (12/25, p50)

A review counted 26 words on the street and 279 to 308 on Teams and Settle. Now, for the example job at
rest, the step itself (its panel, every figure and name counted):

| Step | Live, before | Live, now | Recorded, before | Recorded, now |
| --- | --- | --- | --- | --- |
| Teams | 171 | 72 | 185 | 88 |
| Settle, empty | 170 | 104 | 170 | 104 |
| Settle, filled in | 175 | 119 | 192 | 128 |

Each fact is said once, where it is needed. What went, and where the fact is now:

- "Nobody took Translation (Privacy notice in Japanese), so settling any team leaves it out.", "Next:
  choose a team below and settle without …", "Not covered: …" on the team, and "Nobody took it." on the
  request: on the torn slip under the team, once, with **Change packages**. Settle asks for the tick,
  and "Nobody asked took it." is under **Who does what** there.
- "3 members · 2 conditions" and the list of conditions under the team: each condition, in the
  member's words, on the slip of the work it goes with.
- "A team's price is the sum of its members' quotes.": the slips' prices and the total show it.
  "… are unbeaten: no other team is both cheaper and sooner.": the chart's caption says it.
- On Settle, "Code settles the terms, not a model …", "It reads them once, then answers." and "Keep
  your cap out of the chat.": first under **Show what it carries**. "… when you press Settle terms":
  the approval line says it. "… instead of each member's usual": in the list under the same fold.
- "The request appears here once your terms are filled in.": gone; the line that says what is missing
  stands there.

### The next thing to press is in the window

Teams and Settle hold no bar at the window's foot: they are short enough to come to rest with it in
view. Where **Choose** and **Settle terms** (once the terms are in) stand, in CSS pixels from the
window's top:

| Window | Choose, live | Choose, recorded | Settle terms, live | Settle terms, recorded |
| --- | --- | --- | --- | --- |
| 1440 x 900 | 181 to 233 | 169 to 213 | 640 to 692 | 754 to 798 |
| 1536 x 864 | 367 to 419 (WebKit) | 169 to 213 | 640 to 692 (WebKit) | 754 to 798 |
| 1366 x 768 | 181 to 233 | 169 to 213 | 660 to 712 | 668 to 712 |
| 1280 x 720 | 181 to 233 | 213 to 257 | 661 to 713 | 672 to 716 |
| 390 x 844 | 154 to 206 | 96 to 140 | 785 to 837 | 694 to 738 |

Chromium's figures, unless they say WebKit; there the recorded run's stand up to 67 px lower, in the
window too. Since p52 Settle terms stands 2 to 13 px higher than the table says: the step's heading no
longer has 12 px more over it than the other steps' have.

- `keepChooseInView()`: Choose is at the head of the team, so the page goes down at most until the step
  tabs are at the window's top.
- A sheet is held to whole art pixels from the frame before (`FrameSnap`), so one that has just lost or
  gained a line is let go before the page measures (`App.freeSheet()`). Without it Teams came to rest
  by the height of the request with its slips, 122 px too low on a phone, its own heading gone.
- `keepSettleInView()`: on a small phone (360 x 740) the heading and the button are further apart than
  the window is high. Once the terms are in, the page goes down as far as the letter with the terms,
  and what has the focus, stay in the window; never while the cap is being typed. It is asked again when
  the cap is left (`js/settle-step.js` `onCapLeave()`), by a key or by putting the keyboard away, but not
  when another control is pressed: the page does not move under a press. Where even that letter and the
  button are further apart than the window is high (390 x 664, 360 x 740, or a phone with a recorded run's
  bar, which takes 103 px of its foot: `App.footInset()`), the terms stay from the cap down. So after
  "Back to your terms" and a new cap, the whole of Settle terms is in the window at 390 x 844, 390 x 664,
  360 x 740 and 430 x 932, in Chromium and in WebKit; it was wholly under the window's foot in the first
  three (p52).

## The middle of the board (12/25)

A review of the live site scored the steps Scope and Members under the street and the signed sheet.
What changed, and why:

- **Each person once** (`js/board.js` `renderCandidates()`, `memberCard()`). The Members step listed
  the members under each package, so a member who takes two packages was there twice, and the one
  button that matters stood about 1,600 px under the step's name at 1440 and 2,400 px at 390. Now
  there is one row of people in the street's own order: portrait, name, their site's address, and on
  the bill each package they could take, with a pin through it when they will be asked about it
  ("Asking") and a bare hole when not. The visitor's shop and a member added by address come first.
  A package nobody takes has its note under the row. The bills have the answers' width, gaps and
  heights, so nobody changes place once asked (`board-world.css`, "2 Members").
- **Ask is right under them** (`#ask-panel`), and holds to the window's foot (`position: sticky`)
  while the bills are longer than the window, as on a phone. In sight without opening anything:
  each site's address, on its bill, and the one sentence that names who is asked, and what
  (`sayAsk()`). The exact words are behind **Read what will be sent** (`#ask-words`); while they are
  open, while the board asks for a date there, or while the keyboard is among the bills (which it
  would cover, WCAG 2.4.11), the panel lies in the page and holds to nothing.
  After a change it is over the earlier answers as before, with the words open, since the bills are
  folded away there (`renderAskAgain()`).
- **See teams, with Back, holds to the window's foot too** (`#members-foot`), once every member asked
  has answered: at 1440x900 it was 175 px under the window, at 390x844 760 px. It is a rail of the
  guildmaster's timber (`board.png`), so it is never read as one more answer, and it lies in its own
  place as soon as the window shows that. No answer moves on the page. It lets go while the keyboard is
  among the answers, is not there while a recorded run plays (its band has Next step), and not under an
  approval to ask again. All of it is `board-world.css`, "The way on". From there Teams can open with
  the page still high: where it comes to rest is below ("The next thing to press is in the window").
- **Find members** brings the people to the top of the window (`revealPeople()`), unless all of them
  and the button are in it already.
- **Under it** come Add a member by address, one low row where the board has the room (a recorded
  run, which can use none, does not show it), and Back. **See teams** comes with the first round.
  Tests: `tests/people-once.test.mjs`.
- **Blank slips while the request is split** (`js/blank-slips.js`, `#blank-slips`). Ten to fifteen
  seconds used to pass over a bare board. Now one blank slip after another comes from under the
  request and is pinned where a package will hang, up to one row (three on a phone). They carry no
  word and no count, are no items of `#package-list` and are hidden from screen readers; the status
  line says what is going on. When the packages are recorded their slips hang at the same places
  (`--slip-h` holds the height) and the words come in on them; one blank too many is taken down. The
  status line stands beside "1. Scope", in the room of the button that has nothing to do yet
  (`placeSplitLine()`), so nothing moves when it goes. How paper moves is in `js/paper-moves.js`:
  whole art pixels, 25 drawings a second, and no travel at all with reduced motion.
  Tests: `tests/split-line.test.mjs`.
- **The answers come from the houses.** From the moment members are asked, the strip of houses comes
  down over the window's top and holds there with the cards under it (`js/street-strip.js`;
  `--qb-strip` is the room it takes, `body[data-strip]` its state). When an answer has passed its
  checks, the light goes on in that house, a sealed letter goes from it to that person's bill, and the
  slip is pinned there (`js/answer-letters.js`, own drawing
  `assets/qb/letter-small.png`), one after another; a slip that declines comes a beat after the ones
  that take. `MemberRound.run()` takes the way in as `bring`: it is called only with an answer that
  stands, and nothing counts it as answered before it is there. The way takes at most 0.6 s, a tab out
  of sight or a letter that fails does not hold it up, and an answer that does not stand has no letter.
  - It stays over all the answers in a recorded run as it does live, at 1440x900 and 1536x864 (p50). The
    band under it took 96 px more, and the last slip ended 54 to 71 px under the window: the band is one
    row now, no higher than Next step, with its sentence on two short lines under its title; and a plain
    yes has its price at the end of its first line and its hours on the date's. (At 1366x768 and
    1280x720 they do not fit, live or recorded.)
  - Where the answers do not fit under the strip, it goes back up once the last is in, and the page
    with it, so a refusal at the foot is in the window (`App.followStrip()`). On a phone, where the
    answers hang one under another, the page stays still. Where they fit, it goes once the visitor
    scrolls on.
  - The bills keep their elements from Ask to answer and slide to their new place once; none moves
    while it is read (`onAskClick()`).
  - **The recorded run** plays its answers in the order they came when it was recorded, the first
    after 0.7 s and the last at about 3.6 s (`RecordedCalls.playAfter()`), and says "Replayed faster"
    while it does. The checks against the members' sites are made now, as before.
  - With reduced motion nothing travels: strip, slip and light are simply there.
  Tests: `tests/answers-from-houses.test.mjs`.
- **Fewer sheets.** "What left this browser" is one line on the oak under every step, with what did
  leave (`#activity`; its log, on parchment, is one press away, and a count of nothing is said only
  there). "Add a member by address" lies plain on the oak too, so on Members the one sheet under the
  people is the one to act on. A phone's bar in the recorded run is 100 px high, not 135 to 155: one
  line ("AI recorded Dec 25; sites checked live.", `RecordedRun.shortText()`; the whole sentence is
  what a screen reader reads), and Next step with its words beside it.
- **The column beside the board.** Live, the guildmaster is asked for at most two short sentences and
  no table (`guild_desk.hocon`, `cruse_rules`): he used to repeat the board's packages as a table,
  cut off at the paper's edge. One he still writes is laid out as entries, each row's first cell on a
  line of its own, so it fits any width (`board-world.css`). In a recorded run, where he only says
  that the chat is off, the board has about 80 px more.
  - **There the visitor's request hangs on his plank** (p50; `WallTools.hangRequest()`, `#desk[data-hung]`),
    where a live run has the chat's paper. A quarter of the screen said only "Chat is off in this run."
    over a shelf, while the request had scrolled away; now what was asked, its date and Edit are beside
    every step up to the signed sheet, and the board starts about 150 px higher, so all of Scope is in
    the first window at 1440 x 900. The plank is short enough for the whole shelf under it from
    1280 x 720 up: the string and the shears still leave their hooks at the settlement.
  - `#request` keeps its place in the page: it is laid over room that "How your data moves" makes under
    itself, and holds as the plank does. It goes back to the board to be edited (the page goes to the
    form's head, `onRequestEditClick()`), with "Use your own AI", in one column, and where the plank
    would be longer than the window. "How your data moves" is beside the guildmaster, under his line.
  - What stands in the band and on the plank counts as in view (`scroll-margin`): Tab to "Next step"
    took the page to its very top, because `scroll-padding-top` says that whatever is that high is covered.
  Tests: `tests/right-column.test.mjs`, `tests/v3c.test.mjs`.

## Add a member by address

The street is not closed to the four members in the directory. On the Members step, under the
people and the approval, **Add a member by address** takes the address of any Guild Street member's own
site, such as a shop moved with "Move to my own address" and hosted anywhere
(`#add-member` in `index.html`, `js/add-member.js`, `add-member.css`). Nothing is published or
listed: the member is kept in this browser only.

- **The address** (`js/member-address.js`, `MemberAddress.normalize()`): https; "noor.example"
  reads as `https://noor.example/`; a path that names a file or a network (`index.html`,
  `member.json`, `noorhaddad_agent`) means its folder. http only for `localhost`, `127.0.0.1` or
  `[::1]`, and only while this page is on one of them too. On a public page, no address on this
  computer or a private network and no port of its own, as Tally House reads members' sites
  (`services/arbiter/src/address-guard.mjs`). No user name or password, and not this page's own
  site.
- **The read** (`MemberAddress.read()`): `agent-manifest.json`, then `member.json` from the same
  folder. GET only, `credentials: "omit"`, `referrerPolicy: "no-referrer"`, no headers, at most
  64 KB (what Tally House reads of one file) and 8 seconds a file. Redirects are followed; the
  folder where `agent-manifest.json` ends up is the member's site from then on, checked by the
  same rules, shown, and the only one read again (a `member.json` sent elsewhere is refused).
- **The check**: a network tagged `guild-member`, named `<handle>_agent`, with an action bridge
  sharing `get_profile` and `quote_work`; `member.json` passing the generator's own checks
  (`js/member-data.js`, from `shared/member-data.mjs`); no member on the board at that address
  or with that handle (Tally House tells the members of one team apart by handle), no handle
  Guild Street keeps (`yours`, `arbiter`, `lot`, `desk`), at most four added.
- **Failures** each say which they are (`kind`) and what to do, in one or two sentences:
  `address`, `duplicate`, `clash`, `full`, `unreachable` (no answer, or an HTTP error),
  `blocked` (the browser blocked the read: a second read with `mode: "no-cors"` got an answer,
  so the site is there without `Access-Control-Allow-Origin`), `not-member`, `invalid` (with the
  fields), `too-large`, `timeout`.
- **Found** (`AddMember.foundText()`): "Found Noor Haddad (Web designer) at
  noor-shop.vercel.app. Ticked for Landing page design." With a redirect, where the typed
  address sent the page; untickable, why (no package of their kinds, not at its size, or four
  members ticked).
- **On the board** (`Directory.added`, `App.addedChanged()`): under each package they take,
  before the directory's members, as more cards (not among the four per package), with their
  site's address (host and folder) and "Added by you · kept in this browser". They are ticked
  when added, by the shop's rule (`App.withYours()` with their handle), never by the default
  ticks. From there everything is a member's: the approval and its exact sentence, the
  connector and consent path (`MemberCalls.verdict()`), the wait, the bridge
  reads, the answer check, the team options, Choose, Settle (Tally House reads their
  `member.json` and `sealed-terms.json` from their site, as every member's) and the Agreement.
  The assistant's read lists them as members, marked `added`. Their answer card and the
  cast's sign show their address and name.
- **The address is whole** (p48): a shop in a folder is `name.github.io/shop` in every line a
  person reads, never the host alone, which is another site: the signed sheet, the kept page
  ("Keep this sheet"), "What left this browser", a member who could not be reached, Tally
  House's own quote, and the sign on the shop's page (`Directory.addressText()`,
  `MemberCalls.address()`; `MemberPage.siteAddress()` in the member template). What is compared
  with the runtime's own notes stays the host.
- **Kept** (`js/added-members.js`): as the shop is kept, `localStorage["guildstreet.added"]`
  (`{v: 1, members: [{site, addedAt, data}]}`), then session storage, then memory. Read back
  only what still passes the address rules and the generator's checks. The data only lists and
  matches them; each round reads their site again, and Tally House reads it itself. Remove
  takes them off the list and the board with their ticks; an answer they already gave stays.
- **Recorded run**: the field and button are off, with one line: "Off in the recorded run: it
  replays only the recording's members." An added member's box is off with "Not in the
  recording: added after it was made."
- **Hosting**: the site must send `Access-Control-Allow-Origin: *` on `agent-manifest.json`
  and `member.json` (the member template's `vercel.json` does, and a moved shop's files do on
  the common hosts: see "Move to my own address"). When a host does not, the line names the
  fix for Netlify, Cloudflare Pages and Vercel, and the private window that shows a site behind
  a sign-in, which a page cannot tell from a missing header. The skill's
  `serve_site.mjs` sends it on the agent files only, not on `member.json`, so to try this
  locally in a browser, serve the site with `node sites/desk/tests/member_host.mjs <folder>
  --port 8087 --open-as localhost --local`, which sends the folder's own `vercel.json` headers.

`tests/add-member.test.mjs` checks the address rules, each failure, redirects, the store, the
board, the view, and end to end: a shop moved with "Move to my own address", unzipped and
served on another origin of this computer, at its top and in a folder of it
(`tests/member_host.mjs`), is added by its address
through the step's form, asked through the real runtime and connector (a scripted model answers
for its agent; its bridge's reads run the hosted copy's own `bridge-actions.js`), teamed,
chosen and settled by a real local Tally House (`createArbiterHandler`, reading the shop over
HTTP), and the page checks the signed sheet with the pinned key. No runtime file and no arbiter
file changed.

## The AI Catalog

`.well-known/ai-catalog.json` lists Guild Street's six agentic sites (the desk, Mina, Tomás,
Aiko, Eddy Lee and Tally House) so that a catalog reader, such as the NANDA Index, finds
them from the desk's domain. The sample sellers are left out: they are plain data files, not
agent sites. It is generated: `tools/gen-directory.mjs` writes it with `tools/ai-catalog.mjs`
from `shared/site-addresses.json`, the members' data and the sites' manifests, `npm run check`
fails when it is out of date, and `tests/ai-catalog.test.mjs` checks it. Publishing the file
registers nothing anywhere.

- **Format:** the [AI Catalog specification](https://github.com/Agent-Card/ai-catalog/blob/579333fa30f843e7573deab9e2b2aa6b1b28f2a2/specification/ai-catalog.md),
  v0.9 release candidate. Each entry carries the specification's `type` and also `mediaType`,
  the older name that the NANDA Index's reader still requires
  ([`remoteEntry.ts`](https://github.com/projnanda/nanda-index-v2/blob/7d6b46635252f8c473fec157e200dbeb6c6d6ae3/server/src/services/remoteEntry.ts)).
  Identifiers are `urn:air:guildstreet.site:agent:<name>`, the NANDA Index's published form.
- **What an entry claims:** `url` is the site's `agent-manifest.json`, served as
  `application/json`; the network's name and address are under
  `extensions["site.guildstreet.agent"]`. The sites have no A2A or MCP endpoint, so no card of
  either kind is listed or published.
- **Sample profiles:** Mina's, Tomás's and Aiko's descriptions start with the sentence their
  own pages have, and carry the tag `sample-profile`.
- **Headers:** `vercel.json` sends it as `application/json` with
  `Access-Control-Allow-Origin: *`. `npm run serve:desk` sends it as `application/json`
  without the CORS header: the skill's local server (`tools/agentify/scripts/serve_site.mjs`)
  adds that header to its own list of agent files only.

## Two listing files

`tools/gen-directory.mjs` also writes two short files that other sites' directories read from
this host (`tools/site-listings.mjs`), from the same sources and guarded the same way by `npm
run check` and by `tests/site-listings.test.mjs`. Publishing them registers nothing anywhere.

- `.well-known/agent-phonebook.json`: the desk's entry in the Agent Phonebook's format: name,
  description, network address, protocol (`nsweb`), home page and tags. It lists the desk only;
  Tally House has its own on its own host, and the members, three of them samples, are in
  neither. It has no contact, no report key and no paid job board.
- `sidereal-domain.json`: a mineral, a colour and one line of at most 140 characters, which put
  the desk on the Sidereal Domain's map.

Both say that three of the four members are sample profiles, counted from the members' data.
`vercel.json` sends both as the AI Catalog is sent; the local server does not add the CORS header.

## Files

- `index.html`, `styles.css`: the page and its small stylesheet (custom properties at the
  top, then the skill's `assistant.css`). The page holds the street (`#street`) and the board.
- `street/`: the first screen (see "The first screen"): `street.js`, `street.css`, the
  design's picture modules `layout.js`, `folk.js`, `pix.js`, unchanged, and `world.js` with
  T28's engine patch; `lot.js`, the lot you build on (T28, part B); `scale.js`, the street's
  one source of scale and (pre-deploy QA 12/17, D1) of which street a window gets; `order.js`,
  the street's Tab order, rows top to bottom, each left to right (N9); `walk.js`, where the camera goes
  when a house is pressed (p44).
- `js/street-panel.js`: the visitor's sheet on the street, the signs and the line for the run, and the job
  "Put your shop on a job" writes (T28, part C). No canvas.
- `js/shop-site.js`, `js/shop-host.js`, `my-shop-sw.js`: the visitor's shop as a site in this
  browser, its Cache Storage and its service worker (T28, part C; see "Your shop on the board").
- `js/shop-kinds.js` (generated): the kinds of work only a visitor's shop may take (see "Open a
  shop").
- `js/online-panel.js`, `js/online-shop.js`, `js/kept-names.js`, `js/shop-address.js`,
  `js/shops-config.js` (generated): "Put your shop online" (see there). `services/shops/` reads the last
  three as well.
- `js/shop-move.js`, `js/shop-readme.js`, `js/zip.js`: "Move to my own address", the shop as a
  zip of a member site (T28, part D; see there).
- `js/member-address.js`, `js/added-members.js`, `js/add-member.js`, `add-member.css`: "Add a
  member by address": the read and its checks, the list kept in this browser, and the Members
  step's field (see there). `tests/member_host.mjs`: a host for a member's site with its own
  `vercel.json` headers, for the tests and for trying it locally.
- `js/model-access.js`: which run "Pin it" starts (see "Which run").
- `js/relay-calls.js`: which of the page's calls Guild Street's relay failed, and whether it has
  answered one since, for the board's notice.
- `js/early-press.js`: before the modules load: the view the address names, and forms held
  instead of sent (see "Two views, one page"). A plain script, not a module.
- `js/front-door.js`: the three views (the street, the board, the shop view), "Pin it"
  for each run, and "Use your own AI".
- `js/pin-moment.js`: "Pin it" from the street to the board, as a View Transition.
  `js/board-art.js`: the board's pictures, loaded before it shows (see "Two views, one page").
- `js/shop-view.js`, `js/shop-data.js`, `js/shop-preview.js`, `js/my-shop.js`: "Open a
  shop" (see there). `js/member-data.js`: the member data checks and page values, generated
  from `shared/member-data.mjs`, which `tools/gen-member.mjs` uses.
- `street/lot.js`, `js/lot-control.js`, `js/lot-link.js`: the lot you build on (see "The
  lot"). `js/member-rules.js`, `js/member-template.js`: generated (see
  "Shared and generated files"). `assets/pine.png`: from `design/t28/assets/`.
- `assets/cast-*.png`, `assets/row-*.png`: the houses over the board, the street they stand on and
  the wall's coping, generated by `tools/street-row.mjs` and `tools/street-row-houses.mjs` with
  `street/world.js`. Do not edit them: `npm run check` compares them.
- `js/recorded-run.js`: the recorded run: its connector (`RecordedCalls`) and its banner, Next
  step, labels and chat off (`RecordedRun`). Page code; it never imports the settle step.
- `recordings/scene-one.json`, `recordings/make-recording.mjs`: the recording and the script
  that writes it from the kept runs (see "The recorded run").
- `skin.css`, `assets/`, `fonts/`: the v2 look (see "The v2 board"), loaded after
  `styles.css`; the fonts' SIL OFL licences are beside them. The Pinboard and Jersey files are
  generated (see "The lettering"). Class names for the answers and teams follow
  `design/mock-board.html` (`shop`, `claims`, `option`, `chart`, `pt`), for the design task.
- `js/board.js`: the page object `App.page` with the board's state and operations,
  including ticking members, asking (the visitor's own button only), choosing a team and
  the board's steps and waiting lines.
  `App.now()` is the only clock; tests pin it with `App.fixedNow`.
- `js/still-list.js`: redraws a list of the board without touching what stays the same in it.
- `js/package-kinds.js`: generated from `shared/package-kinds.json` (see above).
- `js/packages.js`: the package kinds and sizes, read from `js/package-kinds.js`, the
  typical ranges, the package list check and the label filter.
- `js/directory-data.js`: generated from `members/data/*.json` and
  `shared/site-addresses.json` (see above).
- `js/directory.js`: the matching code over the generated directory.
- `js/request-text.js`: writes the sentence sent to a member's agent.
- `js/ask-date.js`: the date the board asks for right above Ask, which is off without one.
- `js/chat-place.js`: the chat's place in the window while the board above it changes, under 1100px.
- `js/deadline-words.js`: a deadline in the visitor's words, as a date or as the reason it is none.
  `js/asked-work.js`: work the request asks for that has no package, and why.
  `js/taken-back.js`: whether the visitor took a piece of work back. No code of the page.
- `js/asked-language.js`: the language the visitor wants the words in, on the labels of the words and
  off those of the page.
  `js/languages.js`: the names of languages, and the end of a label that names one. No code of
  the page.
- `js/visitor-words.js`: the visitor's chat messages on this visit, kept from the
  runtime's trace by `site.js`, the check that a recorded request is in their words,
  the visitor's own text the board keeps for it, and the guildmaster's offers they said yes to.
- `js/member-search.js`: the `find_members` definition the page and the bridge share.
- `js/member-round.js`: one round: asks through the connector, reads and checks each
  answer, prices the teams, and describes it all for the board's state.
- `js/member-answer.js`: reads the three lines, finds the quoted rules, checks every
  figure against the member's site and catches the price concessions it does not state.
- `js/answer-numbers.js`: the second check, of the numbers with no known shape: words,
  ranges, days, payment shares, revisions and loosely written dates. No code of the page.
- `js/team-options.js`: every team, the unbeaten ones, the three labels and the chart.
- `js/team-schedule.js`: generated from `services/arbiter/src/schedule.js` (see above).
- `js/figures.js`: how money and dates are written.
- `js/member-calls.js`: every contact with members' sites: the calls, the peer
  policy each is held to, the approval check for the consent hook, the time limit and the bridge reads, and the log of what it
  sent (`sent`). It takes the label out of the quotes a member's agent asks for
  (`keepLabelFromAgents`, "Who decided a refusal").
- `js/settle-terms.js`: the request to the arbiter, reading its answer, and the term sheet
  from the receipt. No DOM, no network.
- `js/settle-step.js`: the settle step and the "What left this browser" panel. Page only;
  holds the private terms.
- `js/deal-moment.js`: the settlement performed by the hall's tools, once for each sheet (see
  step 9 of the settle step). Its pictures: `assets/qb/deal/`, drawn by `sprites.py` and
  `small.py` in `design/quest-board/p5-deal-moment/tools/`, and the seal with the wax it is poured
  from by `seal.py` in `design/quest-board/p43-settle/tools/`.
- `js/keep-sheet.js`, `keep-sheet.css`: the page "Keep this sheet" prints or saves (step 10 of the
  settle step).
- `js/price-words.js`: what a sheet says about its price, for each way it can be set. Only the
  settle step uses it, as it is given the cap.
- `js/letters.js`: the two letters, the string and the price's slip under the agreement's cut: their
  markup, where they stand, and the drawing.
- `js/verify-receipt.js`: generated from `services/arbiter/src/verify.js` (see above).
- `js/arbiter-config.js`: generated; the arbiter's address and pinned signing key (see
  above).
- `js/private-budget.js`: the private budget cap (see above).
- `site.js`: boots the assistant, connects the board to `js/member-calls.js`, and tells
  the board while the scoper splits the request (from the runtime's trace).
  `site-actions.js`: registers the actions.
- `guild_desk.hocon`: the network's source. `guild_desk.network.json`, `agent-mcp.json`,
  `.well-known/`, `bridge/action-bridge.html` and `bridge/agent-manifest.json` are written
  by the build. Do not edit them by hand.
- `bridge/bridge-actions.js`: the read shared with other agent sites.
- `agent-manifest.json`, `links.json`: the public files that describe the network.
- `runtime/`: the browser runtime, copied from `tools/agentify/runtime/`, with the shared
  runtime fixes (`shared/runtime-fixes/`) and the changes in "Runtime changes".
- `tests/`: Node tests with a DOM stand-in and a scripted model.
  `tests/member_fixtures.mjs` has the scripted members (all invented, marked Sample), a
  fake web that serves their files and logs every request, and the figures their sites
  quote. `tests/demo_fixtures.mjs` has the demo's sample members (Mina, JP, Aiko), with
  their public data and the quotes `members/template/member-rules.js` gave for it, written
  out; `tests/demo.test.mjs` runs the demo board with them, then settles scene A with the
  real arbiter code. `tests/contract.test.mjs` checks the board's dates against the
  arbiter's (see "The contract with the arbiter"). `tests/ask-package.test.mjs` checks
  per-package Ask on the video's first scene (Tomás asked about the build only, on the
  sample members' own data), the page-kinds check and the request-words check.
  `tests/board-steps.test.mjs` checks the step list and going back, the waiting states
  (members' agents and the split), a package no member takes, the next steps after a round,
  the line that says why Settle terms is off, and the street over the board on a real
  round. `tests/street.test.mjs` checks the first screen: its markup, its signs, the sheet
  (unfolding, folding, focus, Esc, the example, the hint, Pin it) and its line for the run.
  `tests/model-access.test.mjs` checks which run starts. `tests/recorded-run.test.mjs` checks
  the recorded run (see there). `tests/board-v2.test.mjs` checks the v2 board: the signature line, dates in the
  board's words, the "$" budget field with its comma, each state of the street over the
  board, the model in use, the chat's plain line and shown destination, arguments and
  outcome for each change, the failed-answer look, the settle list, and the folds.
  `tests/who-decided.test.mjs` checks that no refusal by a member's word list reaches their
  agent, who decided each refusal, and the card's words for it (see "Who decided a refusal").
  `tests/key-leak.test.mjs` checks that a provider which repeats the visitor's key in an
  error reply puts it neither in the chat's message nor in the trace (`agent-trace.json`),
  and that the published recording holds no key (see "Runtime changes").
  `tests/relay-refusal.test.mjs` runs the real relay in each state it declines a chat in, and
  checks that the chat and a round of members take its reply for the refusal it is.
  `tests/partner-sites.test.mjs` checks the manifest's two lists of partner sites (see "Shared
  and generated files"). `tests/peer-calls.test.mjs` checks which sites the page's code may
  call, and `tests/peer-policy.test.mjs` the two upstream fixes behind it (see "Which sites
  this page may call").
  `tests/v3.test.mjs` checks the v3 polish's rules (see "The v3 polish").
  `tests/shop.test.mjs` checks "Open a shop" (see there). `tests/lot.test.mjs` checks the lot
  (see "The lot"). `tests/predeploy-1217.test.mjs` checks the pre-deploy QA fixes (see there).
  `tests/deal-moment.test.mjs` checks that a sheet is performed once, that every way out leaves
  it as it was, that it stays still with less motion, that one act ends before the next starts, that
  the total can be read nowhere before the price is there, and that the twine goes on no letter;
  `tests/price-words.test.mjs` every outcome's sentences, on sheets the arbiter's own code settled;
  `tests/deadline-words.test.mjs` has a case for each rule of a deadline's words, and
  `tests/deadline-and-work.test.mjs` runs that bakery request through the board;
  `tests/taken-back.test.mjs` has the ways to take work back, and `tests/real-runs.test.mjs` replays
  what the real model called and answered in 42 runs (`tests/real_runs_1225.json`, word for word, by
  `tests/real_runs.mjs`); `tests/words-language.test.mjs` has copy whose request names no language;
  `tests/pin-moment.test.mjs` checks "Pin it" with and without View Transitions and the board's
  pictures; `tests/frame-painted.test.mjs` a second sheet's painted frame.

## Build and test

```shell
npm run build           # regenerates everything: shared copies, member sites, directory, this network
npm run check           # checks all of it without writing
npm run build:desk      # this network only: writes the generated files
npm run check:desk      # this network only: checks them without writing
npm run gen:directory   # this site's member directory only
node --test "sites/desk/tests/*.test.mjs"
npm run check:callers:desk   # with the site served on 8080
```

## Runtime changes

The runtime underneath is `tools/agentify/runtime/` as of the organizers' `main` at
`117275be` (2026-12-09; `tools/agentify/VENDORED.md`). Since the previous copy
(`a631ef9a`, which had PR #145) upstream merged PRs #116, #154, #159, #168, #169, #170,
#176 and #177. Those that touch the runtime: a partner call's limits (4 per message, 1
per partner, 90 seconds) are checked before its consent card, a call the visitor declines
gives its place back, and time on a card no longer counts against the 90 seconds (#154,
`runner.js` and `engine.js`); the cycle check and the engine find a partner network the
same way, from a subfolder or with a URL-encoded name (#159, #170, #176, `remote.js`); a
provider's HTTP error reaches the chat as a short message, with the raw reply kept in the
trace (#169, added `provider-http-error.js`, `llm.js`, `ui.js`); a tool call streamed
with no arguments is sent back as `"{}"` (#116, `llm.js`); and a `}` inside an array is a
parse error instead of an endless loop (#177, `hocon.js`). The desk's changes were laid on
again over that copy on 2026-12-10 with the same added lines. Upstream changed lines in all
three files the desk changes, but only one desk insertion sits next to one: in
`engine.js`'s `_makeCtx`, the line before the desk's `noticeWebsiteAction` lines is now
`requestConsent: (info) => self.requestConsent(info, composition),`. The desk's lines
stay right after `confirmWebsiteActions`, as before; nothing else had to be merged by hand.

#154 changes one thing the round relied on: a call over the round's limits is now skipped
without a consent card, so the page's `verdict()` (`js/member-calls.js`) no longer sees a
late call that arrives after the round's 90 seconds.

**The visitor's key in a provider's error (upstream PR #213).** Upstream merged PR #213
(`be495ff2`, 2026-12-14) after the vendored copy, for issue #192: when a provider refused a
model call, `llm.js` passed its raw reply to `ProviderHttpError.fromReply`, which put up to
160 characters of the provider's message in the chat and up to 2,000 characters of the
reply in the trace (`responseText`, and the span's `error`). A router that repeats the key
it was sent put the visitor's key in the chat and in `agent-trace.json`. The vendored copy
the desk had was affected. The desk now carries the fix as upstream wrote it, from
`shared/runtime-fixes/`, the same files every generated site gets:

| File | Change |
| --- | --- |
| `runtime/provider-http-error.js` | `fromReply(status, text, baseUrl, key = "")` replaces the key with `[key removed]` in the reply before it builds the message and the body |
| `runtime/llm.js` | Passes `this.apiKey` to `fromReply`. A publisher-funded client (the relay) has no visitor key, so nothing changes for it |

Each starts with a "Changed for Guild Street" line that names the PR. Only the exact key
is removed: a provider that repeats part of it (most of it, with the end masked) still
shows that part, as upstream left open. `tests/key-leak.test.mjs` fails without the fix.
`tests/agentified.test.mjs` checks the desk's runtime against `tools/agentify/runtime/`
with `shared/runtime-fixes/` laid on (`tools/runtime-fixes.mjs`), so `provider-http-error.js`
must equal the shared copy byte for byte, and `llm.js` is the shared copy with the desk's own
three added lines below (v3), nothing else. When `tools/agentify/` is refreshed from an upstream
commit that has #213, delete the fix there and copy the two files from the new runtime
(`llm.js` keeps the next change).

**The relay's refusal is never an answer.** Since 2026-12-23 Guild Street's relay answers a
valid chat it cannot serve (its allowance is used up, too many calls, busy, not set up) with
status 200 and its sentence as a chat reply, and names the reason in `Guild-Relay-Limit`
(`services/arbiter/README.md`, "Paying for visitors' model calls"). Every site's runtime takes
the same change from `shared/runtime-fixes/`: `runtime/llm.js` treats a reply with that header,
on the router the site pays for, exactly as the plain-text refusal with an error status that
came before. It keeps `httpStatus`, `retryAfter` and `relayLimit` in the call's trace span and
throws the sentence, so the chat shows it as an error, the tool loop stops, a member's call in
a round fails with it (no card reads it), and the board shows its one notice.
`tests/relay-refusal.test.mjs` compares both forms, reason by reason.

The desk's copy of the runtime has five changes of its own. Each changed file is marked on
its first line, and each added block starts with a "Guild Street" comment.

**The relay's two headers in the trace (v3, B8).** A relay from before 2026-12-23 refuses a
model call with status 429, a plain-text sentence, `Retry-After` (seconds) and
`Guild-Relay-Limit` (which limit). The runtime's publisher-funded branch in `llm.js` already
kept the status in the model call's trace span; the desk's copy adds one line after it that
keeps both headers too (`retryAfter`, `relayLimit`; the shared change above keeps them for
the relay's chat replies), so the board's one notice can say which
limit and when (`js/recorded-run.js`, `RecordedRun.relayNotice()`). No other line of `llm.js`
changes, and a call through the visitor's own provider is untouched.

| File | Change |
| --- | --- |
| `runtime/llm.js` | First line "Changed for Guild Street (desk)"; after `this.trace?.update(span, { httpStatus: resp.status })` in the publisher-funded plain-text branch, a "Guild Street (desk)" comment and `this.trace?.update(span, { retryAfter: resp.headers.get("Retry-After"), relayLimit: resp.headers.get("Guild-Relay-Limit") })`. Three added lines |

**The notice before a write.** Spec section 3.1 ("Handle local site actions") says the
runtime shows the user the destination and arguments before a write or irreversible
operation. The skill's runtime runs a `write` action as a `website_*` tool with no notice.
The desk's copy closes that gap. Before a `write` action runs, the chat shows an entry
with what is about to be done ("The assistant is changing this page"), the action and the
site (such as `set_work_packages on http://127.0.0.1:8080 (write)`) and its arguments as
JSON, all in view before the write runs, with nothing to open (`site.js` and `skin.css` keep
them shown; see below). When it finishes, the same entry shows the outcome: "Done.", the site's refusal
("Nothing changed: …"), an unknown outcome, or "Nothing changed." when it did not run. The
entry stays in the chat until **New chat**. It is a notice, not a question: the write does
not wait for the visitor, who can undo it on the page. An irreversible action still opens
its confirmation dialog (the desk has none). A read shows nothing, and neither does a call
the schema refuses, since nothing runs. Chat forms already open the runtime's dialog with
the arguments.

**The visitor's shop, kept in this browser (T28, part C).** The shop is a site whose files are
in this browser's Cache Storage, in this origin's `my-shop/` folder, served by `my-shop-sw.js`
(see "Your shop on the board"). The skill's runtime treats a network on the page's own origin as
part of the page: it calls it without the consent card (`requiresThirdPartyApproval`), and it
fetches its files with the page's own `fetch`, which a service worker scoped to `my-shop/` never
sees (a worker serves only pages in its scope). Three files add lines so the shop is asked like a
member:

| File | Change |
| --- | --- |
| `runtime/remote.js` | First line "Changed for Guild Street (desk)". `setKeptFiles(folder, read)`, `isKept(url)` and `keptFetch(url, init)`: page code (`js/shop-host.js`) gives the folder and its reader; the module's own `fetch` (the manifest and the network file) is `keptFetch`, which reads an address in that folder through the reader and sends every other address to the network as before. Eleven added lines |
| `runtime/engine.js` | Imports `keptFetch` as its `fetch`, so the shop's `links.json` is read the same way. Two added lines |
| `runtime/runner.js` | Imports `isKept`; `requiresThirdPartyApproval()` returns true for an address in the kept folder, so the call goes to the consent card, where the page lets it through only as approved on the board (`MemberCalls.verdict()`), as for a member. Four added lines |

With no shop (no folder given) nothing changes. `tests/t28c.test.mjs` checks both behaviours.

**Another try for a file that does not come (2026-12-25).** A round reads about twenty small files
of each member's site, and loaded their bridge page in a fresh hidden frame for every read, six
times and more. The skill's runtime has no time limit on a file it fetches and gives a frame one try of 10 seconds; then
it offers, in the chat, to open the member's site in a window, and waits for the visitor. So one
request without an answer held a member until the round's 90 seconds were over.

| File | Change |
| --- | --- |
| `runtime/more-tries.js` | New. `MoreTries.fetch(url, init)`: a GET whose whole body is not here after 3, then 5, then 10 seconds is dropped and asked for again, at once when the connection or the server (5xx) fails; any other answer is given as it is. The same three tries for a bridge page (`frameTries()`). Both grow with the usual time of the site's own files (`pace()`), up to 45 seconds in all; a page that was ready before on this visit gets three times what it took then, all tries within 10 seconds. `takeFrame()` and `leaveFrame()`: a member's frame stays for 15 seconds after a read, and the next read uses it, or waits up to 1.5 seconds for the one using it |
| `runtime/action-transport.js` | First line "Changed for Guild Street (desk)". `connect()` for a frame goes through `connectFrame()`: the member's kept frame, or a new one, which is removed when it has not said it is ready in time, which ends its requests, and loaded afresh, up to three times. When none is ready the call fails, and the window is not offered: every read of a member runs in a frame, so a window could give nothing. A frame that owes an answer is taken off the page, never used again. 79 added lines |
| `runtime/remote.js` | `keptFetch` (the manifest, the network file, `links.json`) goes through `MoreTries.fetch`. One more added line |

What may be asked for twice has no effect: a file, and a frame to which nothing has been sent. A
call goes to a frame only once it is ready, and `request()` sends it once: when a frame goes
silent after that, the call fails ("outcome unknown") as before. A POST, a request with a time limit
of its own, and the window of a write (none of the members has one) are left as they were. The page
code uses the same `MoreTries.fetch` for the recorded run's file and for Tally House's public keys,
which the signed sheet waits for; "Add a member by address" gives each file a second try within its 8
seconds, and the relay's `GET /models` gets two (`ModelAccess.PROBE_MS`), so that one lost request
does not turn a visit into the recorded run. Only the desk loads other sites' frames, so only the
desk has these changes. Every site has the other half, in `shared/runtime-fixes/`: its bridge page asks
for its files at once instead of one after another, nine deep.

**A message that ends without an answer (Guild Street's own, 2026-12-24).** An agent that
calls a tool at every step stops at `max_steps` (12 here) with no answer, a model can send back an
empty message with steps left, and the chat showed nothing for either. `runtime/runner.js`, from
`shared/runtime-fixes/`, now fails such a turn of the visitor's own, and the trace keeps it with a
`step_limit` or `empty_answer` note. `runtime/ui.js`, from the same folder, shows the reason of any
failed turn in a notice of its own shape, never as the agent's words: "Stopped" over "The
assistant used up its 12 steps for this message and stopped before it could answer, so ask again
or send a shorter request.", "No answer" over "The assistant's answer came back empty, so ask
again.", or, once a change to the page went through, "No closing words" over "The assistant's
last message came back empty. What it changed on this page stays." A form the agent
already made is shown instead. A network another site calls still answers with an empty text,
which a member's card explains (`js/member-calls.js`). `tests/steps-used-up.test.mjs` fails
without it.

**What the chat shows while an answer is made, and where it rests after (Guild Street's own,
2026-12-25).** Also from `shared/runtime-fixes/`, for every site: `runtime/turn-status.js` says "The
guildmaster is working…" by the name `site.js` gives (`AssistantMount.AGENT_NAMES`), where it said "Desk
is working…", "Asking Scoper…" and "Running Website Set Work Packages…"; and once an answer is in,
`runtime/ui.js` rests the log with the question at its top, or the answer when the question takes more
than a third of it, not at the log's end. `tests/chat-rest.test.mjs` fails without it.

**The chat box's hint while the agents work (Guild Street's own, 2026-12-25).** `runtime/ui.js`,
from `shared/runtime-fixes/`, says "Add a note…", where "Add guidance while the agents work…" was cut
off after "the" in the guildmaster's column. `tests/chat-hint.test.mjs` fails on a longer hint.

**The consent answer and the peer policy (upstream PRs #293 and #175, 2026-12-22).** Both are in
`shared/runtime-fixes/`, so every generated site gets the same `engine.js`, and the desk's is that
file with the desk's own lines added. An answer of the consent hook other than `allow`,
`always` or `decline` is now a decline (it was a permission), and a link address that the
visitor or the page supplies must pass the asking network's peer policy before the site is
contacted, and no longer allows its origin for the whole page. The desk's own
`clearLinks(references)` (T11) is gone with the link slots it cleared.
`tests/peer-policy.test.mjs` fails without the two fixes.

**What the desk adds.**

| File | Change |
| --- | --- |
| `runtime/action-notice.js` | Added. Builds the chat entry with `textContent` only, and writes the outcome from the receipt |
| `runtime/ui.js` | Sets `engine.onActionNotice` to show that entry in the chat (`#ns-msgs`) |
| `runtime/engine.js` | Adds `onActionNotice`, and passes it to the runner as `noticeWebsiteAction` when the page set it |
| `runtime/runner.js` | Before a `write` on this page runs, calls `noticeWebsiteAction` with the action, its origin, its effect and the checked arguments, and gives it the receipt afterwards. Without a notice to show, no `write` action is a tool: it can then only be proposed in a chat form, which opens the runtime's dialog. So a write never runs unseen |

Every change only adds lines. `tests/agentified.test.mjs` fails if any other runtime file
differs from `tools/agentify/runtime/` with the shared fixes laid on, if a changed file loses or changes a line of the
skill's copy, or if it adds other lines than these (engine.js 7, runner.js 16, ui.js 5,
llm.js 3, remote.js 11).

The v2 board (D1, D1b), the first screen with the recorded run (D2) and its fixes (D2b) changed
no runtime file. In a recorded run `js/recorded-run.js` hides the runtime's "In use" line
(`#ns-in-use`, which the runtime only ever writes the text of) and puts its own line before it,
from the page. In a recorded run `js/recorded-run.js` disables the runtime's chat input and Send
(`#ns-input`, `#ns-send`) from the page, and `js/front-door.js` sends a live run's request with
them, as a visitor's typing does. `site.js` dresses the runtime's column after
boot, from the page: it names the chat input (`aria-label`), drops the "⚙" from the
names of the settings and the Developer switch, and wraps `engine.onActionNotice` so each notice from
`runtime/action-notice.js` leads with a plain line, written into the entry's title, and
says under it, in words, what the change sends (`AssistantMount.callWords()`): the request and its
date; each package by name, with its kind of work when the name does not say it, its size (said once
when all share it) and the package it comes after, then what was left out; an empty list as removing
every package; the team by its name on the board and its members. A date that is no day of the
calendar stays as it was sent. Once a list of packages has run, the words name the packages as the
board does where it differs (see "The language of the words"). Spec 3.1 asks that the destination
and the arguments be shown before a write. Both are, with nothing to open: the words, and the site's
address on the line under them, **Call to guildstreet.site**, which unfolds the exact call, its
destination and its arguments as JSON. That is how the skill's own confirmation dialog shows them
(`templates/site.js`: readable details, the exact call under "Technical details"). A change the page
cannot say whole in words, such as one with an argument it has no words for, keeps its exact call
open, as the runtime makes it (`tests/call-words.test.mjs` goes through every argument of the three
writes' schemas). D1 had once hidden the
arguments altogether in `skin.css` (QA, D1b fixed it; `tests/board-v2.test.mjs` fails if a skin rule
hides any part).
A runtime update that renames `#ns-input`, the settings' `summary`, the notice's title or
`onActionNotice` would undo these quietly, without breaking anything else; the dressing is
caught on its own, so a failure in it never reports the assistant as unable to load.

The page's round also uses two runtime internals that are not changed: the engine's
`_makeCtx`, to build the same context `runTurn` builds, and `registerRemoteActions`, to
reach a member's bridge for the page's own reads. An update of the skill's runtime that
changes either breaks the round; the tests would show it.

## Limits

- Static hosting only, with the skill's patched copy of nsdeploy's runtime, and the
  changes above.
- A `write` action runs at once after its notice: the visitor sees it in the chat but is
  not asked. They can undo it on the page.
- Every agent is offered every `website_*` tool; the scoper is limited only by its
  instructions.
- At most four members per round, each asked once, or a second time when the network lost the
  answer. The approval covers loading each
  member's agent files, running its agent with the shown sentence and reading its rules
  and quotes; the runtime's card is not shown again for those.
- A call over the round's limits (4 calls to other sites, 1 per network, 90 seconds) is
  skipped with no card: the runtime checks the limits before it asks the visitor
  (upstream PR #154), so a member's agent that tries a fifth site asks nobody.
- A member's agent that never answers is given up after 90 seconds, but its model calls
  may still run on the visitor's key in the background until it finishes: the runtime
  has no way to stop it. A late call to another site from it is declined.
- Each bridge read loads the member's bridge page in a new hidden frame, so a round with
  many packages makes many small requests to each member's site.
- A member who takes several packages does them one after another in working order: the
  board's order, each after what it waits for. Another order could finish sooner; the
  board does not try them.
- An answer card's dates are the member's quote for that package alone, and the card
  says so ("Done Fri, Jan 8, 2027 at the earliest", and once under the cards). In a team option the same package can
  start later, when it waits for another package: in the demo, the team dates JP's build
  Jan 11 to Jan 15, after the design.
- The arbiter's signing key is pinned at build time, so rotating it means a new build of
  this site: until then, every sheet the new key signs shows "Signature could not be
  checked". The pinned key is whatever `shared/arbiter-keys.json` holds; the page cannot
  tell whether that file was replaced before the build.
- The legal-text rule in the sentence to members works from a fixed word list; legal text
  named otherwise is shortened like any other label.
- A member's start rule is read from `startsAfter` on their site. Their working rule in
  words ("I start once the design is final.") is a separate field that the agent quotes;
  if the two disagree, the dates follow `startsAfter`.
- The three labels are chosen among teams unbeaten on price and finish date. A team with
  fewer conditions that is both dearer and later than another is not shown as an option,
  though the chart shows it.
- Answers are read with patterns, not understood. Numbers are read well in digits and in
  words; what has no number and is not on the list of offers gets through ("mates' rates",
  "a goodwill gesture", "by Thanksgiving", "a few more hours than quoted"), and so does a
  site's own figure said of the wrong package. `qa/headline/README.md` has the measured list.
  Whatever the text says, the team options and the settlement use the site's figures only.
- The visitor's shop (T28, part C) needs a service worker and Cache Storage on a secure page;
  without them it is not offered on the board. Its bridge frame is on this site's own origin
  (`my-shop/bridge/`), so Chrome logs "An iframe which has both allow-scripts and
  allow-same-origin for its sandbox attribute can escape its sandboxing" for it: the frame runs
  only the member template's own code, from this site's own runtime, with the shop's data as
  JSON. A team with the shop cannot be settled: Tally House reads every member's terms from their
  own site, and the shop has none (the arbiter is unchanged; publishing is the second half).
- Price concessions are read from a fixed list of English words and phrases (see "The
  round"). A concession put another way ("I'll match your budget"; "let's say $1,200
  flat" is caught only as an amount the site did not quote; "ten percent off" is caught
  without its value), or in another language, passes. A negation word among the five
  words before an offer, in the same clause, turns it around: "no problem", "not only"
  and "I don't mind" are excepted by name, other such turns are not. A percentage
  beside a payment word is read as a payment schedule, so "pay 90% when done" passes
  while "pay 90% of the quote when done" does not.
- A member answer that does not follow `docs/08-member-reply-protocol.md` is shown as
  "Unclear answer"; the desk does not guess.
- The label filter cannot catch a name or an amount in words without a currency word; the
  approval shows the exact sentence first.
- The local member addresses work only on this machine.
- The ready-made dates cover today and one to four weeks ahead. For any other relative
  date the assistant asks the visitor for the date.
- The network file, including instructions, is public.
- When the board refuses a package list for a missing kind, the splitter records again at once with that kind added, and the desk agent asks the visitor only after a second refusal (T56).
- A recorded run checks each replayed answer against the recording day's site reads, and only
  the figures that do not depend on the day against the live sites. Its dates are that day's.
- Every keyless visitor settles the same team (Mina, Tomás, Aiko) with Tally House. The
  arbiter counts different requests per caller and team (`services/arbiter/src/attempts.js`;
  the same request again is a repeat and is allowed), so visitors who keep the recorded terms
  do not use up the limit, but several visitors from one address who each change the terms can
  reach it sooner than in a live run.
- Your house on the street lives in this browser only (T28, part B): other visitors, another
  browser, or this one after its data is cleared see the empty lot, also when the shop's page is
  online. A maker who clears this browser's data can no longer change that page or take it offline:
  it goes when its 60 days are over, or by the operator's hand (`services/shops/README.md`).
- The shop view (`#shop`) and the board are two views of one page: below 1100px
  `board-world.css` gives `body[data-view] main#desk` `display: grid`, the same weight as
  skin.css's `body[data-view="shop"] > main#desk { display: none; }` and later, so the board
  showed under the shop view. The shop rule now starts with `html`, as the street's does
  (12/17).
