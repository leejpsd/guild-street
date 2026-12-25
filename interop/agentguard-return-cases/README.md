# Return cases for AgentGuard

[AgentGuard](https://github.com/Ahmed-za55/agentguard), another entry in the Open Agentic Web
Challenge, is a security scanner for agentic sites. It asked for a read of its code on
2026-12-25. These are the cases that came back.

- 20 cases against its tag `v1.1.1` (commit `2f4e9feb`). **All are read, not run**: an AI coding
  agent read the files as text and none of AgentGuard's code was executed, so every result is a
  prediction with the line that decides it.
- `cases.md` is for people, `cases.json` for a harness.
- They hold AG-01 to AG-09. AG-10 to AG-20 are ways past the scanner or ways to stop it, so
  they went to AgentGuard privately and are not in this folder.

## What AgentGuard did with them

From its public record at tag `v1.2.0`, published the same day:

- Its [CHANGELOG.md](https://github.com/Ahmed-za55/agentguard/blob/v1.2.0/CHANGELOG.md) describes
  1.2.0 as a security and hardening release "resolving all 20 code-audit cases" that Guild Street
  reported, and names two regression suites written for them:
  `tests/v120-audit-hardening.test.mjs` and `tests/v120-public-cases.test.mjs`.
- One case, AG-11, it chose not to enforce strictly, and says why in its
  [docs/COMMUNITY_AUDITS.md](https://github.com/Ahmed-za55/agentguard/blob/v1.2.0/docs/COMMUNITY_AUDITS.md):
  the strict rule also marked down an honest bridge, Guild Street's own and one of the
  organizers' reference examples.

The predictions in `cases.md` describe AgentGuard's code before 1.2.0.

## Second read, of the fixes

We read the fixes again under the same terms, at AgentGuard's commit `a65211e`, and sent the
result to its maker on 2026-12-25. Its 1.2.1, tagged the same night, is described in its
[CHANGELOG.md](https://github.com/Ahmed-za55/agentguard/blob/v1.2.1/CHANGELOG.md) as hardening
from that second read, with a regression suite of its own (`tests/v121-second-pass.test.mjs`).
We read 1.2.1 as well and sent what we still saw open.

The cases of the second and third read stay with the maker for now. They are added here when
the parts that are still open are closed, together with what we got wrong along the way.

## AgentGuard's check of Guild Street

AgentGuard ran its read-only audit on two Guild Street sites on 2026-12-25 and, with our
agreement, published the results in the same
[docs/COMMUNITY_AUDITS.md](https://github.com/Ahmed-za55/agentguard/blob/v1.2.0/docs/COMMUNITY_AUDITS.md),
with what they do not cover. See "Tested by other entries" in this repository's README.
