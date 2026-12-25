# Runtime fixes

Upstream fixes to the browser runtime that came after the vendored copy in
`tools/agentify/` (`tools/agentify/VENDORED.md`), and changes of Guild Street's own.
`tools/agentify/` is never edited, so a change that every Guild Street site needs goes here
instead:

- `runtime/<file>`: the vendored file with the change laid on, its first lines a
  "Changed for Guild Street" comment for each change;
- `fixes.json`: one entry per file, with `base_sha256`, the SHA-256 of the vendored file the
  fix was made from, the upstream change, why, and Guild Street's own change (`own`), if any.

`tools/runtime-fixes.mjs` lays these files over `tools/agentify/runtime/`.
`tools/gen-member.mjs` (every member site) and `tools/gen-arbiter-site.mjs` (the arbiter's
site) copy that runtime, so `npm run build` puts the fix in each site's `runtime/` and
`npm run check` fails while a site lacks it. The desk keeps its own runtime copy:
`sites/desk/tests/agentified.test.mjs` fails unless the desk carries the same files byte for
byte, or with only its own marked lines added (copy the changes by hand, see
`sites/desk/README.md`, "Runtime changes").

## When `tools/agentify/` is refreshed

The build stops when a fixed file's vendored copy is not the one in `base_sha256`: the new
copy may already have the fix, or have other changes the old patched file would undo.
Then, for each fix:

- If the new upstream copy has the fix, delete `runtime/<file>` and its entry in
  `fixes.json`, and copy the new file to `sites/desk/runtime/` (unless the desk changes it).
  `llm.js`, `runner.js`, `turn-status.js` and `ui.js` stay: lay Guild Street's own changes (below) on the new
  copies and update `base_sha256`.
- If not, lay the fix on the new copy here and update `base_sha256`.

Run `npm run build`, `npm run check` and `npm test`.

## The fixes

### Upstream PR #213: the visitor's key in a provider's error

Merged 2026-12-14 as `be495ff20bb06af2034dd466513d21cba6d7f4e5` (issue #192). When a
provider refused a model call, `llm.js` passed the provider's raw reply to
`ProviderHttpError.fromReply`. Up to 160 characters of the provider's message went into
the chat, and up to 2,000 characters of the reply into the trace as `responseText` (the
span's `error` holds the chat's message too). A router that repeats the key it was sent,
as some proxies and self-hosted routers do, put the visitor's key in the chat and in
`agent-trace.json`.

| File | Change |
| --- | --- |
| `runtime/provider-http-error.js` | `fromReply(status, text, baseUrl, key = "")`: replaces the key with `[key removed]` in the reply before it builds the message and the body |
| `runtime/llm.js` | Passes `this.apiKey` to `fromReply`. A publisher-funded client has no visitor key (`""`), so nothing changes for it |

The changed lines are upstream's, word for word. Upstream also added two lines about it to
`runtime/README.md`; that file is not copied here, so the sites' `runtime/README.md` stays
the vendored one. Only the exact key is removed: a provider that repeats part of it still
shows that part, as upstream left open.

Every site's `tests/key-leak.test.mjs` runs the real model client against a stand-in
provider that repeats a fake key, and fails without the fix.

### Upstream PR #293: an unknown consent answer

Merged 2026-12-22 (UTC) as `efa895f06791b88423f8b880e98f5e64975fc872` (issue #284).
`engine.requestConsent` treated every answer of the consent hook other than `decline` as
permission: a hook that answered `deny`, `no`, `null` or nothing still opened the call.

### Upstream PR #175: a supplied link and the peer policy

Merged 2026-12-22 (UTC) as `b760bd04baf1cd9bea08883f1d22763149583e6e` (issue #63, item 1).
`engine.resolveLink` contacted whatever address the visitor or the page gave for a link slot,
and then allowed its origin for every network on the page. Neither step looked at the published
`peer_policy`, so a closed policy did not close this way out.

| File | Change |
| --- | --- |
| `runtime/engine.js` | #293: `requestConsent` returns only `allow` or `decline`; any other answer of the hook is a decline, with a console warning. `always` and the headless default (no hook) are as before |
| `runtime/engine.js` | #175: `resolveLink` takes the asking network's manifest and holds a supplied or saved address to its policy before contacting the site. A saved address the policy refuses is forgotten (`_forgetLink`). Only a link the publisher bound in `links.json` still goes into `runtimeAllowedPeers` |

The changed lines are upstream's, with one difference: upstream's `resolveLink` has a parameter
`composition` before `manifest`, from an earlier change (#171) that the vendored copy does not
have, so here `manifest` is the fifth parameter, not the sixth. Upstream also added lines about
both to `runtime/README.md`, which is not copied here, and corrected the comment over
`consent()` in `templates/site.js`: the sites' own `site.js` say the same now.

Every site's `tests/peer-policy.test.mjs` runs the real engine against a stand-in site, and
fails without the two fixes.

### Guild Street's own: the relay's refusal comes as a chat reply

When Guild Street's model relay cannot serve a valid chat (its allowance is used up, too many
calls, busy, or no provider key), it answers with status 200 and one sentence as an ordinary
streamed chat completion, and says why in the `Guild-Relay-Limit` header
(`services/arbiter/README.md`, "Paying for visitors' model calls"). The vendored client would
take that sentence for the model's answer: the chat would show it as the agent's words, and
a member's agent that was declined would seem to have answered.

| File | Change |
| --- | --- |
| `runtime/llm.js` | After the error-status branch: a reply with a `Guild-Relay-Limit` header, on the router the site pays for, is a refusal. It keeps the status, `Retry-After` and the limit in the call's trace (`httpStatus`, `retryAfter`, `relayLimit`), reads the sentence without passing any of it to the chat or the trace as an answer, and throws it as the plain-text refusal above it does. So the chat shows the sentence as an error, the tool loop stops, and a caller gets a failed call |

A reply with no such header, and every reply on the visitor's own key, is read as before.
The desk's and each member site's `tests/relay-refusal.test.mjs` fail without it. (The
arbiter's site runs on the visitor's own key, so it never calls the relay.)

### Guild Street's own: the bridge page asks for its files at once

A caller loads a site's bridge page in a hidden frame and waits until it says it is ready. Its script
imported `action-transport.js`, that one the next, then came the manifest, the site's
`bridge-actions.js` and what that imports: nine files, one after another. A connection that takes a
second for a file took nine for the page, and a caller waits ten (QA 12/25: with every file a second
late, the desk lost all three members it had asked).

| File | Change |
| --- | --- |
| `runtime/action-bridge.js` | The page's one script imports nothing. It asks at once for the runtime's modules, the manifest beside the page and `bridge-actions.js`, the only name the build accepts; the modules' own imports then find them there. `bridge-actions.js` is still used only when the manifest names it. A site without that file gets one 404 for it: every site here has one |
| `runtime/action-transport.js` | `serveActionBridge(started)` takes the manifest's request the page has made already |

The page itself (`bridge/action-bridge.html`) is the skill's, byte for byte: its build writes and
checks it, so the list is here and not in `<link rel="modulepreload">` lines. A site's
`bridge-actions.js` should import all it needs by itself, not through another module
(`members/template/bridge/bridge-actions.js`), so that a member's page is ready after four files in a
row. An old caller gains from it too, and nothing in the protocol between the two changed.
`sites/desk/tests/more-tries.test.mjs` counts the steps.

### Guild Street's own: an answer that breaks off is not an answer

The client took whatever had come when a stream ended for the whole answer. When a provider or the
connection broke in the middle, a member's card said "Answer stands" over half a sentence, and a tool
ran with half its arguments, read as none (QA 12/25).

| File | Change |
| --- | --- |
| `runtime/llm.js` | A stream is over when it says so: a `finish_reason`, or `[DONE]`. One that ends with neither, holds an error event, or loses its connection fails the call with `AnswerBrokeOff`, "The AI's answer broke off before its end.", and `brokeOff` in the call's trace |
| `runtime/runner.js` | When it was the answer to the visitor's own message, the turn ends with that sentence in the chat's notice ("Answer broke off"), under the words that did come, and "so send your message again." After a write in the same turn it says instead that what it changed on this page stays, "so look at that before you send your message again." |

Nothing is sent again by itself in the chat. The desk asks a member's agent once more
(`MemberCalls.secondAsk()`), since an agent only reads. Every site's `tests/broken-answer.test.mjs`
fails without it.

### Guild Street's own: a message that ends without an answer

An agent makes at most `max_steps` model calls for one message (12 unless its network says
otherwise). When the model asks for a tool in every one of them, both tool loops (`runner.js`
and the bundled LangChain one) stop with an empty text. The chat shows no bubble for an empty
answer, so a visitor who asked saw nothing at all, with nothing in the console. The Agentic Web
spec's section 6 asks for a visible error on an over-budget request. A model can also send back an empty message with steps left (QA 12/24):
the same silence, for another reason.

| File | Change |
| --- | --- |
| `runtime/runner.js` | `executeToolCalls` counts the rounds of tool calls of the agent whose context it runs in, which both loops call once a step. `runAgent` then knows an empty text that comes from the limit from one the model gave: it notes `step_limit` in the trace, with the agent and the limit, and for the front agent of the visitor's own message it throws "The assistant used up its 12 steps for this message and stopped before it could answer, so ask again or send a shorter request.", with the limit from the network. An empty text with steps left is noted as `empty_answer` and throws "The assistant's answer came back empty, so ask again.", or, when a `write` of this page had succeeded in the same turn, "The assistant's last message came back empty. What it changed on this page stays." The chat shows the sentence in a notice, never as the agent's words, the run's trace span fails with it and says which it was (`noAnswer`: `steps` or `empty`, with `maxSteps`), and the conversation keeps no empty answer |
| `runtime/ui.js` | A failed turn's message goes in a notice of its own, `.ns-stop`: a title ("Stopped", "No answer" or "No closing words") over the sentence, in a dashed frame each site's stylesheet draws, with `role="status"`. It was "⚠️" and the sentence in the bubble answers come in. Every failed turn uses it, so a refusal by the relay or the provider does too. The empty element is on the page before its words are, so that screen readers say them, and words the page puts in it first stay (`RecordedRun.pointAtNotice()` on the desk) |

Nothing is asked again by itself: each model call is paid for, by the visitor or for them. If the
agent had already made a form or widget, the turn ends with that, as before. An agent called by another agent, and a network called by another site, still return
an empty text (`tools/agentify/references/linking.md` tells callers what it means;
`sites/desk/js/member-calls.js` says it on the member's card).

Upstream's `main` has a fix of its own since PR #200 (merged 2026-12-16; read at `4eff5fc`),
later than the vendored copy: the default loop fails for every agent with "Agent desk used all 12
of its steps on tool calls and gave no answer.", and its README says that the LangChain loop
still answers nothing. So there is nothing to send. Guild Street keeps its own sentence, which
names no agent and says what to do, and covers both loops; when the vendored copy is updated,
lay it over theirs. Every site's `tests/steps-used-up.test.mjs` fails without it.

### Guild Street's own: what the chat shows while an answer is made, and where it rests after

Two things a first rough film of a member's page showed (12/25). While Eddy Lee's agent worked, the chat
said "Jp is working…", then "Running Website Quote Work…": the ids of the agent and of the site's tool.
And once the answer was in, the log stood at its end, with the question and the price out of view.

| File | Change |
| --- | --- |
| `runtime/turn-status.js` | A page can give its agents names, by their ids in the network. The line then says who is at work, "Eddy's agent is working…", also while that agent uses a tool of the page or an agent that the visitor knows by the same name (the desk's scoper is the guildmaster's), and "Eddy's agent is putting the answer together…" at the end. Another service (a partner's network, MCP) keeps its own name. A page that gives no names gets the lines as before |
| `runtime/ui.js` | Passes `engine.agentNames`, which the page's `site.js` sets after boot (`AssistantMount.AGENT_NAMES`), to it. And after a finished turn `restAtAnswer()` puts the question at the top of the log with the answer under it, or the answer when the question takes more than a third of the log. When all of it fits, that is the log's end, as before. While the agent works, and for a notice or a card that asks something, the log goes to its end as before, and the working line is its last line, also after a notice came in under it |

Each member site's and the desk's `tests/chat-rest.test.mjs` fail without it. The arbiter's site
names no agent, so its line is the runtime's own.

### Guild Street's own: the chat box's hint while the agents work fits the box

While a turn ran, the box's hint was "Add guidance while the agents work…". The desk's column is
narrow and so is a member's page on a phone, where "Update" and "New chat" stand beside the box, and
the visitor read "Add guidance while the" (12/25, on camera).

| File | Change |
| --- | --- |
| `runtime/ui.js` | The hint while a turn runs is "Add a note…". Measured in Chrome at its font, it is 87px in the desk's box of 178px (1280 to 1536 wide; 251px at 390) and 92px in a member page's box of 202px (1280 and 1440) and 112px (390). The button's title still says "Add guidance to the running turn" |

`sites/desk/tests/chat-hint.test.mjs` fails on a longer hint.
