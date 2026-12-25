# Member reply protocol (v3)

This is the contract between a calling site (Guild Street's desk, or any other site) and a member's agent. Both sides are built against this file. Change it here first.

## 1. What the caller sends

One sentence per member, written by code, never by a model. At most 140 characters, because the consent card shows only that much and the visitor must see all of it.

One package:

```text
Can you take a standard design package (Landing page design) due 2026-12-16?
```

Several packages for the same member:

```text
Can you take these, due 2026-12-16: standard design (Landing page design); standard frontend (Landing page build)?
```

The packages are the ones the visitor ticked for that member on the board: each box on a member card is one package, and the sentence names them in board order. A package the member's site could take but the visitor did not tick is not named; an answer that takes it is unclear (section 3).

With no deadline, `due <date>` becomes `with no deadline`. The desk asks the visitor for a date before it asks any member's agent, since `POST /settle` needs one. `with no deadline` stays valid for other callers.

- Kinds and sizes come from `shared/package-kinds.json`.
- The label in brackets is the package's label from the board. It has passed the desk's label filter. Legal text, such as a privacy notice or terms, is always a package of its own, and its label starts with the document's name, such as "Privacy notice in Japanese", so a member can take the rest of the job and decline it.
- A copy or translation label ends with the language of its words when the visitor named one, such as `Website copy in English`. Code adds it from the visitor's own words. When a sentence must be shortened, that ending goes last.
- A design or build label does not name the language of the words, since that is the copy's or the translation's to say: `Landing page design`, not `Japanese landing page design`. Code takes it off only when the visitor asked for that language and a copy or translation label on the same list says it. A label the visitor typed stays as typed, and so does a language that belongs to the business, as in `French bakery site design`, a longer name, as in `Simplified Chinese website design`, and a pair of languages.
- If the sentence would exceed 140 characters, code shortens labels one character at a time, the longest first, but never below a label's first two words when those fit in 20 characters (otherwise 8 characters). Only then does it drop whole labels, the longest first. It never drops a kind, a size or the date. A label naming legal text (privacy, terms, policy, legal, contract, agreement and similar words) is shortened and dropped only after every other label.
- The sentence carries no name, email, phone number, budget or price.

## 2. What the member's agent answers

The first three lines, exactly in this form:

```text
TAKES: design, logo
DECLINES: copy
CONDITIONS: 50% is paid upfront before I start.
```

- `TAKES:` and `DECLINES:` list package kinds from the request, separated by commas, or the word `none`. Each kind is named by its kind word only, such as `copy`, never its size or label. Every kind in the request appears in exactly one of the two lines.
- `CONDITIONS:` is one sentence, or the word `none`.
- A declined package carries a reason, not a condition. `CONDITIONS:` holds only terms of the packages on `TAKES:`. A caller that finds a reason for a decline there moves it to the decline.
- After those three lines, at most three short sentences of explanation. When the agent declines or adds a condition because of one of its owner's working rules, it quotes that rule word for word, in quotation marks.
- **The agent judges, code checks.** The agent applies its owner's working rules, which it reads in plain words from `website_get_profile`, to each package's kind **and label**. A rule that rules out the work a label names (for example "I don't translate legal or medical text." against "Privacy notice in Japanese") declines that kind. No code tells the agent the outcome: it calls `website_quote_work` **without** the label, so a quote never carries a decision about the label back to it. A calling site keeps the label out of the agent's own quote tool in code; Guild Street's desk does so whatever the member's site shares. A site that runs the member's agent on the published runtime without that step still offers the input, and there only the tool's description and the agent's instructions keep the label out.
- When a rule makes the agent decline, it quotes that rule word for word. The caller checks the quote against the member's own site (section 3).
- A package the quote says the member cannot do at all (for example below the member's minimum hours) is declined.
- **If the only obstacle is the deadline**, the agent takes the package with the condition that the deadline moves to the earliest finish date `website_quote_work` returned, and names the working rule that causes it when one does, such as not working weekends. Example: `CONDITIONS: The deadline moves to 2026-12-21, because I don't work weekends.`
- The agent does not need to state prices, hours or dates. If it states any, they must be the ones `website_quote_work` returned.

## 3. How the caller reads the answer

- It reads the three lines by their prefixes, ignoring case and surrounding spaces. Items on `TAKES:` and `DECLINES:` are separated by commas or semicolons outside brackets. An item is read as a kind when it is the kind word or the kind's name from `shared/package-kinds.json`, with any size, "package" or article around it; or the member's own name for the package of exactly one kind asked about, from their `get_profile` (`packages[].label`), with any size, "package" or article around it; or the label of exactly one package asked about, alone or in brackets after the kind; or a size alone when one kind was asked about. An item that names two kinds, a kind with another asked package's label in brackets, a size alone when several kinds were asked about, or a kind that is not in the fixed list makes the answer unclear. A kind that was not asked about is ignored, whether it is named by its kind word, its kind's name, the member's own name for it or the label of a board package the member was not asked about (those names and labels only read an item that nothing else reads): the kinds asked about are read as if it were not there, and each of them must still be in exactly one of the two lines. A kind not asked about on `TAKES:` (and not on `DECLINES:`) may be shown as offered, and is never used in team options. When it is a package on the caller's board, its `quote_work` results from the member's site (alone, chained after or before the packages taken in board order, and their totals) count as the site's figures in the check below.
- The caller reads the member's `get_profile` before it reads the three lines. The `CONDITIONS:` line is read to its end, whatever its length: a longer condition is not unclear. A caller may cut what it shows (the desk shows 600 characters), but checks every figure in the whole answer.
- An unclear answer (a missing line, an unknown kind, a kind in both lines or in neither) is shown as "Unclear answer" with the agent's text, and that member is left out of the team options. The caller does not guess.
- **Numbers come from code, not from the answer.** For each kind the member takes, the caller's page code calls that member's shared `quote_work` read through the member's bridge and uses its result: hours, working days, earliest finish, price, rush. The caller passes each package's label to `quote_work`. When the site refuses a package by a working rule read against its label, the caller also reads the same quote without the label; its figures count as the site's own in the check below, never as a quote. A declined package the site refused this way shows the rule from the refusal.
- A member whose earliest finish is after the requested deadline is not left out. Team options that include them show their real finish date and are marked as needing a later deadline. Whether the client can give those days is settled later by the arbiter.
- **Who decided is part of the answer.** For each kind on `DECLINES:`, the caller records one of:
  - `agent`: the agent declined it, and the answer quotes, word for word, a rule that is in the `workingRules` the caller read from the member's own site. Code checked the quote; the judgment is the agent's. A rule quoted only on the `CONDITIONS:` line counts as the reason only when the agent took nothing, when that line says it declines, or when it is the very rule the site's `labelRules` give for that package; otherwise it may be a condition of the work taken.
  - `agent-no-rule`: the agent declined it without quoting one of those rules. It is still declined, and is shown as declined with no rule given. A rule the site does not have is never shown as the member's. When the site's `labelRules` refuse the same package, the caller may show that rule, as the site's.
  - `site`: the agent put the kind on `TAKES:`, but the member's site refuses it by a `labelRules` entry when the caller quotes it with its label (section 4). The refusal stands, with the site's rule, and is shown as the site's own check, not as the agent's decision. Only that package is declined; the rest of the answer stands. The plain quotes, without the label, for everything the agent took, and their totals, count as the site's figures in the check above.
  A caller that replays a recorded answer shows who decided only when the recording was made under this version of the protocol (`replyProtocol: 3`).
- A package nobody took is not a dead end. Team options cover the packages that were taken, and each says which packages it leaves out ("Not covered"). Settling such a team needs the client's own confirmation on the page, and the arbiter's signed receipt lists what is not covered.
- A member whose `get_profile` cannot be read is "Not checked: their site could not be read" and is left out of the team options, because their rules and start conditions cannot be checked. That is also what an answer is whose three lines cannot be read while the profile could not be read: the names a member gives their packages are in that profile, so it is not called unclear.
- Start dates follow §6.
- **The caller checks the agent against the member's own site.** If the answer's text contains an amount of money, a number of hours or a date that differs from the `quote_work` results for that member, the answer is marked "Rejected: not what the member's site quoted", shown with both values, and that member is left out of the team options.
- **Every other number is checked too.** After the quoted rules, the request sentence and the board labels are taken out, any number left in the answer must be one the member's site gives: in its quotes, its profile or a working rule in that rule's own context. This covers what the check above does not name: an amount without a currency sign, a range, a count of days or weeks, a payment share, a number of revisions, a dotted or slashed date, and numbers written as words. A number the site does not give makes the answer "Rejected: not what the member's site quoted". Numbers that number a list, or that are the size words' own counts, are not figures. These are the site's too: the days between two dates it gave, its minimum hours, the hours a day or a week its quotes work out to, and the rest of a payment share its rule names ("the other 50%"). Counts of packages, people or steps, and numbers inside a name ("WCAG 2.2"), are not figures. A right date with the wrong weekday still passes, because the date is the site's and real models write that slip; the caller shows it under the verdict ("Same date, wrong weekday: their agent wrote Wed, Jan 21, 2027; their site states Thu, Jan 21, 2027."), reading only dates written with their year. A member's agent is told to copy each date as its quote displays it, and the quote's own words for what a price covers carry the date with its weekday ("finishing by the deadline, Thu, Jan 21, 2027"). The same line is shown beside a condition that Teams quotes.
- **Quoted rules are not checked as figures.** A working rule can contain a number, such as "I take projects of 20 hours or more." Before checking, the caller reads the member's `workingRules` from `get_profile` through the bridge and removes each rule's exact text from the answer. What remains is checked. The amounts of money, numbers of hours and percentages in the member's working rules also count as the site's, but only in the rule's own context: within the figure's sentence, the eight words on each side hold two of the rule's own words (not "I", "of", "the" and the like), or a bound word of the rule's kind ("minimum", "at least", "over" for "or more") stands within three words in the same clause. So "a 20-hour minimum" restates "I take projects of 20 hours or more.", and "The design takes 20 hours." is a mismatch. A concession is still read by its words: "$100 off" is one even when a rule says "$100".
- `quote_work` also returns `nextStart`, the day after the earliest finish. A caller that chains packages for one member passes it as the next package's `notBefore`.
- For a member whose agent takes two or more packages, the caller also reads the quotes the agent is told to chain: each later package taken, in the request's order, quoted again with `notBefore` set to the previous quote's `nextStart` (the section 6 scheduler given only that member's packages, with no `follows` and no `startsAfter`). Their figures are the site's too. The totals of the quotes for all the packages the member takes (each alone, and with the chained quotes) and of their hours are the site's figures too; a sum of only some of them is not.
- **No agent negotiates.** A price concession the member's site does not state ('% off', 'discount', 'free', 'no charge', 'waive'), or a percentage the site does not give, makes the answer "Rejected: the agent offered a discount its site does not quote". A payment share is the site's only when one of its rules or quotes gives it; otherwise the answer is "Rejected: not what the member's site quoted". Before this check, the quoted rules, the request sentence and the board labels are removed from the answer.
- **A rule that limits the work.** When a member takes a package and its label leaves one of their working rules open (`MemberRules.openRules()`), the caller shows that rule word for word with the take, as a condition, from the site and not from the agent. For a language rule it also adds the language to the label it shows and settles with, such as `Menu and opening hours text in Japanese`. An agent's condition that only repeats the rule is not shown twice.
- **An answer without a proper end counts as no answer.** The caller asks for it once more, and then says that it broke off.

## 4. `quote_work`

Input: `packageId`, then exactly one of `size` or `hours`, and optionally `deadline` and `notBefore`, both ISO dates, and `label`, the package's label from the request. `label` changes no figure. When one of the member's `labelRules` covers the package's kind and one of its words is a whole word of the label, the quote is refused: `{ok: false, field: "label", rule, reason}`, with `rule` the working rule as written. With no label nothing is refused for one. `labelRules` is a floor kept in code: optional, a short word list the member may add for work they must never be booked for. Callers and the arbiter pass the label, so the floor holds even when an agent misjudges; the member's own agent does not pass it (section 2). A member without `labelRules`, such as a shop a visitor writes, relies on their agent's reading of the rules alone, except that a free-text rule which itself says the only language of their copy or translation is shown as a condition (section 3). A member who sells words in one language may name it on the package in `member.json` (`language`, for `copy` and `translation` only). A quote whose `label` does not name that language returns it as `language`. It changes no figure and refuses nothing. A quote without a label never carries it, so the member's own agent does not see it there. A label that names another language than the package's `language` is refused with the member's rule. `nextStart` in the agent's read is `{date, use}`: when the member is next free, never a start to state.

- `notBefore` means the work cannot start before that date. The member's rules start on the first working day on or after the later of today, the member's own start date, and `notBefore`.
- A caller uses `notBefore` for a package that follows another: it quotes the first package, then quotes the next with `notBefore` set to the day after the first one's finish date.

## 5. What a member site shares with callers

Three reads, shared with every site: `get_profile`, `get_availability`, `quote_work`. They return only what the member's public page shows. `get_profile` includes each package's `startsAfter`: the kinds of work that package starts after (§6). The same public data is the member's `member.json`, which the arbiter reads. A member's private terms are never returned by any action: they are sealed in a public file on the member's own site that only the arbiter can open.

Callers read `member.json` too, so a member's site sends `Access-Control-Allow-Origin: *` on it, as on its agent files.

## 6. When each package starts

One rule dates a team, on the desk's board and in the arbiter's receipt alike. Both run the same file: `services/arbiter/src/schedule.js`, copied into the desk as `sites/desk/js/team-schedule.js` by `tools/gen-shared.mjs`.

- A package waits for:
  - the package the board says it follows (`follows`, set by the desk or the visitor);
  - each kind its member's own package lists in `startsAfter`, when that kind is in the job (a kind not in the job is ignored);
  - the same member's previous package, because one member does their packages one after another.
- Packages are placed in board order, each as soon as everything it waits for is placed. If they wait for each other, the team cannot be dated.
- A package that waits for a package nobody on the team takes cannot be dated either.
- Each package is quoted on its own by its member's `quote_work`, with `notBefore` set to the latest `nextStart` of the packages it waits for, or none.
- A member's `startsAfter` depends on who takes the package, so it is applied for each possible team, never copied into the board's `follows`.

## 7. Settling with the arbiter

The client settles one team option with the arbiter (`services/arbiter/README.md`). The request carries each package's kind, size, label and `follows`, which member takes which package, the packages nobody covers (`notCovered`), the deadline and the client's private mandate. It also carries a `nonce`, 8 to 64 characters of `A-Z a-z 0-9 _ -`, which the desk makes at random for each press of Settle terms. The arbiter copies it into the signed receipt's `request`. A receipt does not state the cap or allowances it was settled with, except the cap when no 2.5% step fits, so the desk accepts a receipt as the answer to its request only when the deadline, packages, team, packages left out and nonce are all its own. The nonce is optional for other callers (a request without one gets a receipt without one), is not part of the question for the attempt limits, and changes no figure. The arbiter reads every member's `member.json` and sealed terms itself and dates the team by §6. `sealed-terms.json` is optional: 404 or 410 means the member has none, and so does an HTML page or a 403 when the host answers a made-up name in the same folder the same way and `member.json` still reads the same; every other failed read is an error and nothing is settled (`services/arbiter/README.md`, "Errors"). Its receipt (`guild-arbiter-receipt/3`) is signed and holds, for each package, the start, the finish and what it waited for; the agreed terms against the requested deadline; each member's public quote and agreed amount; and what is not covered. The price follows rules version 3: every member gets the same discount off their public quote, at the 2.5% step nearest halfway between the discount the budget needs and the most the team's own terms allow; when no step lies between them, the budget is shared. Numbers in the receipt come from code: the members' public data, the cap and the public steps.

The arbiter passes each package's label to the member's rules, as the member's own site does: a package one of the member's `labelRules` rules out by its label is refused (`422 member-refuses`, with the member, the package and the rule as written), and no receipt is signed. A package in `scope` may carry `conditions`: the member's rules the client was shown, word for word. One that is not on the member's site is refused (`422 rule-unknown`). The receipt gives them, and any rule the label leaves open, in `members[].packages[].conditions`. They change no figure.

The same arbiter also settles deals for any seller with `POST /deal` (rules version 4, receipt `guild-arbiter-receipt/4`; `services/arbiter/README.md`, "POST /deal: any sellers"). A Guild Street member is one kind of seller there: its `member.json` is read with the same quotes, dates and label rules. A deal of members with no `follows` settles to the same amounts, terms, dates, basis and discount as `POST /settle`, and the attempt key is shared, so the desk keeps using `POST /settle` and receipt `/3`, which are unchanged byte for byte for a request without a nonce or `conditions` whose labels leave no rule open. One address may ask 5 different questions in 24 hours about one such seller, whoever else is in the deal. The limits on different questions (per address, per address and seller, and per seller from all callers) guard sealed terms, so they count only sellers whose sealed terms this arbiter opens and that are not samples (`"sample": true` in their own public file). A request with no such seller (every seller a sample, or publishing no sealed terms, or sealed to another arbiter's key) is not held to the per-address limit, and a sample or a seller without sealed terms here is never counted towards the per-seller limit, on `POST /deal` and `POST /settle` alike. One member whose sealed terms open here and who is not a sample brings the per-address limit back, for the whole request, and that member's own per-seller count. The per-address hourly limit, the global limit and the per-host read limit always apply. Receipt `/3` is unchanged by this.

The exact request and receipt shapes are in `services/arbiter/README.md`.

## 8. Adding a member by address

A caller may ask a member it does not list, by the address of the member's own site. It reads the site's `agent-manifest.json` and `member.json` from one folder (GET, no cookies or credentials, at most 64 KB each), and takes the site only when:

- the manifest names a network tagged `guild-member`, named `<handle>_agent`, whose action bridge shares `get_profile` and `quote_work`; and
- `member.json` passes the member generator's checks (`shared/member-data.mjs`).

From then on the member is asked, read and checked exactly as in sections 1 to 6, and settled as in section 7: the arbiter reads `member.json` and `sealed-terms.json` from that site itself and keeps no list of members. Two members on one board never share a handle. The desk keeps an added member only in the visitor's browser and lists them nowhere else (`sites/desk/README.md`, "Add a member by address").
