# Vendored: agentify-website skill, runtime and examples

Source: https://github.com/cognizant-ai-labs/agentic-web, `main` at commit `117275be06031ec80ff33ae895d6046b4ac1b0e5` (2026-12-09, merge of PR #177), Apache License 2.0 (see LICENSE). The latest release tag is still 0.2.2; this copy is newer.

History: first copied 2026-12-01 from `main` at `f8a4713` (after tag 0.2.2). Refreshed 2026-12-08 for PR #145 (`d3ddbdc`, "Accept AQ. Google keys and keep more tool-call streams apart"), which changed only `runtime/README.md`, `runtime/llm.js`, `runtime/model.js` and `runtime/ui.js`, here and in the three examples' runtimes. Refreshed 2026-12-10 from `a631ef9a` to `117275be` for PRs #116, #154, #159, #168, #169, #170, #176 and #177: 45 files here changed (41 changed, 4 added: `runtime/provider-http-error.js` and its copy in each example's runtime). Upstream's `tests/` and `docs/agentic_websites.md` are not copied.

- `SKILL.md`, `references/`, `templates/`, `scripts/`, `runtime/`: copied unchanged from `skills/agentify-website/`.
- `spec/`: `docs/worldwide_agentic_web_mvp_spec.md` and `docs/providers/`.
- `examples/`: the upstream example sites, for reference only.

Do not edit files in this folder. A site's own copy of `runtime/` is where runtime changes go, and each change is listed in that site's README.
