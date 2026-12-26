# Another entry's site calls this one

On 2026-12-26 at 15:40 UTC [Mandate Desk](https://github.com/JM-03/mandate-desk), another entry
to the challenge, merged [pull request 3](https://github.com/JM-03/mandate-desk/pull/3). We
wrote the change; its maker merged it. Since then its buyer desk can ask
`https://jp.guildstreet.site`, the real shop of Guild Street's maker, for a quote through the
bridge, behind Mandate Desk's own consent card.

Four minutes after the merge we visited its live page, <https://jm-03.github.io/mandate-desk/>,
once, with a script that takes a visitor's steps: the "Front-end work" preset, "Request sealed
bids", and "Allow once" on the card.

- The card read: "Allow Mandate Desk to contact https://jp.guildstreet.site once with exactly:
  quote_work {"packageId":"frontend","size":"standard"} — no max_price. Your ceiling and
  private data are not included."
- Their page reads this site's manifest when it opens, before any consent, as it does for
  every peer. After "Allow once" it loaded the bridge page and called the `quote_work` action.
  The requests it made to `jp.guildstreet.site` are listed in `visit-run.json`.
- The answer on their page: "Eddy quote … $2448", "This site only quotes. Nothing was booked,
  and there is nothing to approve here."

What this does and does not show:

- It is a call across two entries' sites by the challenge's bridge protocol, made by their
  page's code. No model is involved on their side, and none on ours for this action: the
  price is worked out by code from the shop's published rate and hours (34 hours at $72, from
  the shop's own data; the visit did not open their raw receipt).
- Their private ceiling ($2,600 in that preset) is not sent; the action has no field for one.
- It is one visit by us, not a customer of theirs. Nothing was ordered or paid.
- Mandate Desk's own EVIDENCE.md does not record a live run yet; the result here is ours.
- The figure alone proves nothing new: $2,448 is what the shop's public files already gave on
  2026-12-24. What shows the call is the consent card's text, the bridge files their page
  loaded, and their public code.

Files: `visit.mjs` (the script of that one visit; it needs `playwright-core`) and
`visit-run.json` (what the page showed and which of our files it fetched).
