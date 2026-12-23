# Runtime fixes

Upstream fixes to the browser runtime that came after the vendored copy in
`tools/agentify/` (`tools/agentify/VENDORED.md`), and one change of Guild Street's own.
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
byte, or with only its own marked lines added in `llm.js` (copy them by hand, see
`sites/desk/README.md`, "Runtime changes").

## When `tools/agentify/` is refreshed

The build stops when a fixed file's vendored copy is not the one in `base_sha256`: the new
copy may already have the fix, or have other changes the old patched file would undo.
Then, for each fix:

- If the new upstream copy has the fix, delete `runtime/<file>` and its entry in
  `fixes.json`, and copy the new file to `sites/desk/runtime/` (unless the desk changes it).
  `llm.js` stays: lay Guild Street's own change (below) on the new copy and update
  `base_sha256`.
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
