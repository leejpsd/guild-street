# Sample sellers' private terms

`<id>.private.json`: the plain-text private terms of the arbiter's two sample sellers
(Harbor Inn and Lantern Walks, `sites/arbiter-sellers/`), with a `sealSecret` so that
`tools/gen-arbiter-site.mjs` seals them repeatably (`tools/seal-offer-terms.mjs`). The
format is `checkOfferTerms` in `services/arbiter/src/offer-data.js`.

Both sellers are invented for the demo; their limits are made up. The files are kept here,
outside `sites/`, so no deploy of a site folder can publish them. A real seller never
writes such a file: it seals in its own browser with the arbiter's seal tool.
