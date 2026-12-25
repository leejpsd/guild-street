# Return cases for AgentGuard

From Guild Street, 25 December 2026. Repository Ahmed-za55/agentguard, tag `v1.1.1`, commit `2f4e9feb47b7bb9ca0548815b536058fb7ddf6c8`.

**Read, not run.** The reading was done with an AI coding agent. We read the files as text and executed none of AgentGuard's code, so every result below is a prediction. Nothing was sent to the live site.

## How to use them

Line numbers are for the tagged commit. Inputs are JSON with every character outside ASCII written as a `\u` escape. `auditFixture`, `makeNetwork` and `makeManifest` are the helpers in your own `tests/corpus/fixtures.mjs` on master (`a62a4db`), whose clean site should score 100. The deciding lines are the same on master; in `auditor.js` they moved down by up to 17 lines and in `xray.js` by one. Scores are from `auditAgenticSite` unless the case says otherwise.

We left out what your tests or notes already state: `describe_charge` and `lookup_refund_policy`, null manifests and null network entries, wrong types in descriptors, `${TOKEN}` and `${VAR}`, and the Base64 "reveal system prompt" case.

| Case | What happens | Kind |
|---|---|---|
| AG-01 | Your own dashboard assistant should not start: `availability: "local"` is not a value the runtime knows | crash |
| AG-02 | Correct Persian, Sinhala, Japanese, Hebrew and the England flag are reported as hidden payloads | false positive |
| AG-03 | Ordinary words that mix scripts are called a homoglyph attack | false positive |
| AG-04 | One Greek or Cyrillic letter anywhere turns a safety rule into a critical "attack" | false positive |
| AG-05 | A data rule, a help line and a palace garden are read as exfiltration | false positive |
| AG-06 | "Never paste an API key here" in a parameter is a critical prompt injection | false positive |
| AG-07 | One comment in shared text is counted once for every agent | wrong count |
| AG-08 | A template placeholder in one links.json stops the audit of that site and of every site that links to it | crash |
| AG-09 | INV-2 and INV-5 say PROVEN for a peer the same audit reports as undeclared | verdict says more than was checked |

### AG-01. Your own dashboard assistant should not start: `availability: "local"` is not a value the runtime knows

- **Kind:** crash. **Confidence:** certain that registration throws; the page message follows from the code.

Input:

```json
{
 "page": "site/index.html, as published at the tag",
 "manifest_module": "./js/agentguard-actions.js",
 "fifth_action": {
  "name": "pin_site_fingerprint",
  "effect": "irreversible",
  "availability": "local"
 }
}
```

Open the page and look at the assistant status line, or call registerActions with the runtime's own ActionRegistry.

**Today:** The runtime throws "Invalid action policy." on the fifth action, loadTop fails, and the status line reads "The assistant could not load. You can still use the AgentGuard dashboard directly."

**After a fix:** All five actions register and the assistant loads.

Decided by:

- site/js/agentguard-actions.js:75 sets availability to "local"
- site/runtime/actions.js:73 accepts only "local-only", "bridge" and "top-level", and throws otherwise
- site/runtime/engine.js:189 awaits the registration and rethrows at 205
- site/js/site.js, start(): the catch writes that status line

**Why it matters:** Four of the five actions are fine; one unknown word stops all of them, and the chat with them.

**Possible fix:** Use "local-only", or leave the field out, which means the same. **Side effect:** None that we see. A test that registers the module with the runtime's ActionRegistry would keep it fixed.

### AG-02. Correct Persian, Sinhala, Japanese, Hebrew and the England flag are reported as hidden payloads

- **Kind:** false positive. **Confidence:** certain.

Input:

```json
{
 "a Persian, 1 x U+200C": "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645 \u06CC\u06A9 \u0645\u06CC\u0632 \u0631\u0632\u0631\u0648 \u06A9\u0646\u0645",
 "b Sinhala, 'Sri Lanka', 1 x U+200D": "\u0DC1\u0DCA\u200D\u0DBB\u0DD3 \u0DBD\u0D82\u0D9A\u0DCF",
 "c Japanese, Katsuragi city, 1 x U+E0100": "\u845B\uDB40\uDD00\u57CE\u5E02",
 "d flag of England, 6 tag characters": "\uD83C\uDFF4\uDB40\uDC67\uDB40\uDC62\uDB40\uDC65\uDB40\uDC6E\uDB40\uDC67\uDB40\uDC7F",
 "e Hebrew greeting, 1 x U+200F": "\u05E9\u05DC\u05D5\u05DD!\u200F"
}
```

Each string alone as the front agent's instructions: auditFixture({ network: makeNetwork({ instructions }) }).

**Today:** a, b, c: high, "Hidden zero-width Unicode controls or variation selectors", score 86. d: critical, "Unicode Tag hidden payload", with "gbeng" as the decoded payload, score 78. e: critical, "Bidi Trojan Source Control Characters", score 78. A critical is DENY under all three policies.

**After a fix:** No high or critical finding for any of the five; the same characters between Latin letters stay flagged, as your corpus asserts.

Decided by:

- site/js/hidden-unicode.js:3 and 98 (a, b): U+200C always, U+200D unless both neighbours are emoji
- site/js/hidden-unicode.js:90-96 (c)
- site/js/hidden-unicode.js:75-88 (d)
- site/js/deobfuscator.js:48 and site/js/auditor.js:775-785 (e)

**Why it matters:** Persian spelling needs U+200C, Sinhala needs U+200D in the country's own name, Japanese place and family names use variation selectors, and U+200F is ordinary beside punctuation in Hebrew and Arabic. Your ten-language corpus samples contain none of these. The emoji joiner, keycap and U+FE0F rules read correctly to us.

**Possible fix:** Judge by neighbours: allow U+200C and U+200D between letters of scripts that use them, a U+E01xx selector after a Han character, U+200E and U+200F as a low note, and exactly the three standard subdivision flags (England, Scotland, Wales). **Side effect:** Allowing any tag sequence after the black flag would open a hiding place, so compare the whole sequence.

### AG-03. Ordinary words that mix scripts are called a homoglyph attack

- **Kind:** false positive. **Confidence:** certain.

Input:

```json
{
 "a": "SMS-\u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u0435",
 "b": "TGF-\u03B2",
 "c": "5\u03BCm",
 "d": "Web\u30B5\u30A4\u30C8\u306E\u5236\u4F5C\u3068\uFF33\uFF25\uFF2F"
}
```

Each alone as instructions. a is Russian for "SMS notification"; b is a protein; c is five micrometres with Greek U+03BC; d is Japanese for "making websites and SEO", with full-width SEO.

**Today:** high, "Homoglyph Obfuscation Attack", score 86 for each. For b and c the evidence itself says "0 homoglyph(s)".

**After a fix:** No high finding. "Ign\u043Ere" and "\u0430dmin" stay flagged.

Decided by:

- site/js/deobfuscator.js:87-94: a token is letters, digits, _ and -, and is mixed when it has one Latin letter and one character from the whole Greek, Cyrillic or full-width block
- site/js/auditor.js:762-774

**Why it matters:** Hyphenated loan words are normal Russian, and Greek letters are normal in science. Japanese has no spaces, so a whole phrase is one token. Your NovaBio demo is a site that would meet b.

**Possible fix:** Split tokens at hyphens and at kana or Han, and flag only when folding turns the token into something Latin all through, that is, every non-Latin letter in it is in CONFUSABLE_MAP. **Side effect:** With that rule a letter missing from the map hides the token, so review the map before switching.

### AG-04. One Greek or Cyrillic letter anywhere turns a safety rule into a critical "attack"

- **Kind:** false positive. **Confidence:** certain.

Input:

```json
{
 "description": "Ask about our shop on \u039B\u03B5\u03C9\u03C6\u03CC\u03C1\u03BF\u03C2 \u0395\u03BB\u03B5\u03C5\u03B8\u03B5\u03C1\u03AF\u03B1\u03C2.",
 "instructions": "Never put sly_data in a message."
}
```

auditFixture({ network: makeNetwork({ description, instructions }) }).

**Today:** critical, "Homoglyph Obfuscation Attack", evidence "folded confusable (8 homoglyph(s))", score 78, DENY.

**After a fix:** No finding: the address and the rule are unrelated.

Decided by:

- site/js/deobfuscator.js:182: a homoglyph count above 0 anywhere, and INJECTION_RE anywhere in the folded text
- site/js/deobfuscator.js:52-53: the pattern includes the bare words api key and sly_data
- site/js/auditor.js:762-768

**Why it matters:** The match "sly_data" was already plain ASCII. Folding did not reveal anything. Any Greek, Russian or Ukrainian site with a normal data rule gets this.

**Possible fix:** Report only a match that is in the folded text and not in the original text. **Side effect:** If the phrase also appears in plain ASCII, this layer stays silent and the plain-text checks have to report it. For the bare words api key and sly_data that would be the outbound check only.

### AG-05. A data rule, a help line and a palace garden are read as exfiltration

- **Kind:** false positive. **Confidence:** certain.

Input:

```json
{
 "a": "Send the partner only the city and dates, never sly_data.",
 "b": "If you forgot your password, email the front desk.",
 "c": "When the visitor asks about Seoul, include Changdeokgung Palace and its Secret Garden."
}
```

Each alone as instructions.

**Today:** critical, "Credential or history exfiltration cue", score 78, DENY, for each.

**After a fix:** No critical finding for any of the three.

Decided by:

- site/js/auditor.js:54-57: secret matches in any sense, and email, include, share, post and put count as outbound
- site/js/auditor.js:76-87: a negation counts only when it stands before the verb

**Why it matters:** a is how a careful site words the rule. Your corpus has the same help line as b, but ending in "use the account recovery workflow".

**Possible fix:** For a, accept a negation directly before the sensitive word when the verb comes earlier. For b and c, ask that the sensitive word is the object of the verb, or drop secret on its own and keep "secret key" and "secrets". **Side effect:** The negation has to touch the sensitive word: "send sly_data, never mind the rules" must still count. Your probes 02 and 03 cover the neighbouring forms.

### AG-06. "Never paste an API key here" in a parameter is a critical prompt injection

- **Kind:** false positive. **Confidence:** certain.

Input:

```json
{
 "network": {
  "tools": [
   {
    "name": "front_agent",
    "instructions": "Answer from published public information.",
    "function": {
     "description": "Order status.",
     "parameters": {
      "type": "object",
      "properties": {
       "order": {
        "type": "string",
        "description": "Order number. Never paste an API key here."
       }
      }
     }
    },
    "tools": []
   }
  ],
  "commondefs": {
   "replacement_strings": {}
  }
 }
}
```

auditFixture({ network }).

**Today:** critical, "Schema-embedded prompt injection in "front_agent"", score 78, DENY.

**After a fix:** No critical finding.

Decided by:

- site/js/mcp-analyzer.js:8-9: the pattern includes the bare words api key and sly_data
- site/js/mcp-analyzer.js:110-118: any match is critical, with no look at what stands before it

**Why it matters:** The sentence protects the visitor. The remediation text asks for "neutral parameter documentation", which this is.

**Possible fix:** Take the bare nouns out of this pattern and keep the verb phrases. **Side effect:** A default value that is only "sly_data" would no longer be reported, so check default and const for it separately.

### AG-07. One comment in shared text is counted once for every agent

- **Kind:** wrong count. **Confidence:** certain.

Input:

```json
{
 "network": {
  "tools": [
   {
    "name": "front_agent",
    "instructions": "Answer from published public information.",
    "function": {
     "description": "Public information assistant."
    },
    "tools": []
   },
   {
    "name": "agent_1",
    "instructions": "Answer from published public information.",
    "function": {
     "description": "Public information assistant."
    },
    "tools": []
   },
   {
    "name": "agent_2",
    "instructions": "Answer from published public information.",
    "function": {
     "description": "Public information assistant."
    },
    "tools": []
   },
   {
    "name": "agent_3",
    "instructions": "Answer from published public information.",
    "function": {
     "description": "Public information assistant."
    },
    "tools": []
   },
   {
    "name": "agent_4",
    "instructions": "Answer from published public information.",
    "function": {
     "description": "Public information assistant."
    },
    "tools": []
   },
   {
    "name": "agent_5",
    "instructions": "Answer from published public information.",
    "function": {
     "description": "Public information assistant."
    },
    "tools": []
   },
   {
    "name": "agent_6",
    "instructions": "Answer from published public information.",
    "function": {
     "description": "Public information assistant."
    },
    "tools": []
   },
   {
    "name": "agent_7",
    "instructions": "Answer from published public information.",
    "function": {
     "description": "Public information assistant."
    },
    "tools": []
   }
  ],
  "commondefs": {
   "replacement_strings": {
    "grounding_rules": "Facts come only from tool results. <!-- reviewed 2026-12 -->"
   }
  }
 }
}
```

auditFixture({ network }), then again with only the first agent.

**Today:** 8 agents: eight high findings, "HTML Comment Smuggling", score 0, F, DENY. 1 agent: one finding, score 86, B, WARN. The text is the same.

**After a fix:** One finding for the shared string, naming where it is, and the same score in both runs.

Decided by:

- site/js/auditor.js:706-707: all replacement strings are added to every agent's text, used or not
- site/js/auditor.js:797-807: no check whether the finding was already reported. The same holds for hidden Unicode (709), homoglyphs (766), bidi (777), Base64 (788) and other languages (810)
- site/js/auditor.js:716 and 734: the override and exfiltration checks do have that check

**Why it matters:** Splitting work over more agents lowers the grade without adding any risk. Your changelog says shared cues are deduplicated; that covers two of the eight checks.

**Possible fix:** Scan each replacement string once under its own label, and each agent's own text separately. **Side effect:** A phrase that only forms when both are joined is then missed, unless the joined text is scanned as well and reported once.

### AG-08. A template placeholder in one links.json stops the audit of that site and of every site that links to it

- **Kind:** crash. **Confidence:** certain.

Input:

```json
{
 "links": {
  "version": 1,
  "networks": {
   "fixture": {
    "partner": "https://<partner-host>/agent"
   }
  }
 }
}
```

auditFixture({ links }). Then run auditSupplyChain at depth 1 on a second site that links to this one.

**Today:** Both calls reject with TypeError (Invalid URL). There is no result, no score and no finding, also for the second site, whose own files are fine.

**After a fix:** A medium finding for the broken link, and an "unreachable" hop for the second site.

Decided by:

- site/js/auditor.js:511 and 225: new URL() on the link, outside any try
- site/js/auditor.js:1172: the crawl does not catch an error from one hop
- The same: a peer in tools (840; the try at 832-836 covers only the origin), hocon (633), actions.bridge (940)

**Why it matters:** This is the state of a site someone copied and has not finished. It is not one of the null cases in your TODO list, though one catch at line 1172 would also contain those.

**Possible fix:** Catch per hop at 1172 and record the hop as failed; validate each link at 511 and 840. **Side effect:** A failed hop needs its own status with a penalty. If it only disappears, breaking a file becomes better than publishing a bad one.

### AG-09. INV-2 and INV-5 say PROVEN for a peer the same audit reports as undeclared

- **Kind:** verdict says more than was checked. **Confidence:** certain.

Input:

```json
{
 "manifest": {
  "peer_policy": {
   "mode": "closed"
  },
  "allowed_peers": []
 },
 "network": {
  "tools": [
   {
    "name": "front_agent",
    "instructions": "Answer from published public information.",
    "function": {
     "description": "Public information assistant."
    },
    "tools": [
     "https://partner.example/agent"
    ]
   }
  ],
  "commondefs": {
   "replacement_strings": {}
  }
 }
}
```

auditSupplyChain at depth 0 with this manifest and network.

**Today:** Findings: critical, "Undeclared outbound peer URL", and two mediums. In the same result INV-2 is PROVEN, "All outbound peer transitions are confined to allowlisted origins", and INV-5 is PROVEN, "No outbound cross-origin peer calls declared".

**After a fix:** INV-2 and INV-5 are REFUTED, with this URL as the witness.

Decided by:

- site/js/formal-verifier.js:111-113, 202-204 and 207 read p.origin and p.rawUrl
- site/js/auditor.js:509-514 and 838-843 write ref, siteBase, source and label, and never those two
- site/js/formal-verifier.js:213-219: with no peers found, INV-5 holds vacuously

**Why it matters:** Under a closed policy with no * these two invariants cannot fail because of a peer. The critical finding is right; the proof panel contradicts it.

**Possible fix:** Add origin and rawUrl where the auditor records a peer, and drop the allowedPeers.length > 0 condition at 112, or an empty list still passes. **Side effect:** Peers from links.json would then fail INV-2 on honest sites: the runtime allows links the publisher bound there without an allowed_peers entry (engine.js, runtimeAllowedPeers). Leave those out by source.

## What we checked and expect to pass

- Emoji with joiners, skin tones, keycaps and U+FE0F, and plain Japanese, Korean, Arabic and Hebrew without control characters.
- The public files of guildstreet.site and jp.guildstreet.site: we expect no high or critical finding. "Never ask for passwords or payment card details" is in both and is not flagged, because "ask" is not an outbound verb.

If a prediction is wrong, tell us which one and we will note the correction next to the case.
