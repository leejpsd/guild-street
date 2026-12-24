# Return cases for Mandate Desk

[Mandate Desk](https://github.com/JM-03/mandate-desk), another entry in the Open Agentic Web Challenge, tested
Guild Street on 2026-12-24 and asked for return cases against its own code
([JM-03/mandate-desk#2](https://github.com/JM-03/mandate-desk/issues/2)). These are they.

- 20 cases against their commit `d57036b`. **All are read, not run**: the files were read as text and none of
  their code was executed, so every result is a prediction with the line that decides it.
- `cases.md` is for people, `cases.json` for a harness.
- One case (GS-01) is held back because it is security-sensitive for a live page. It went to them privately.

## What they found when they ran them

From their reply of 2026-12-24 in [JM-03/mandate-desk#2](https://github.com/JM-03/mandate-desk/issues/2):

- They ran all 20. Every prediction that could be run matched: the 15 cases with a `call` returned the expected
  output exactly, and the others were confirmed by reading. None was wrong.
- Fixed the same day in their commit `2b4aa82`: GS-02, GS-04, GS-05, GS-06, GS-07, GS-13, GS-14, GS-15, GS-16,
  GS-17, GS-19, and the same-id half of GS-03. The predictions in `cases.md` describe their code before that commit.
- Standing, and documented by them as limits: GS-03 with fresh ids, GS-10, GS-11, GS-18 and GS-20. GS-03 is the same
  brake Guild Street's arbiter has: repeated questions narrow a hidden limit, and only counting slows them.
- GS-01 was filed through their private vulnerability reporting on 2026-12-24 and stays out of this folder until
  they say otherwise. They fixed it the same day in their commit `b5cd04b`.

## Second pass, on their fixes

They asked for a second read of the fixes under the same terms. It is in [`second-pass.md`](second-pass.md),
over their commit `b5cd04b`, again **read, not run**:

- Of the 12 fixes, 6 hold, 5 hold partly and 1 does not (GS-07: our input says `fees_usd`, and their page reads
  only `fees` and `fee`). GS-01 holds for the input we sent.
- 8 new cases, GS-22 to GS-29. Two of them, GS-22 and GS-24, follow from our own advice in GS-04 ("one bid per
  seller per round"), which we gave without following it through.
- One more new case, GS-21, is security-sensitive and went to them privately on 2026-12-24. It stays out of this
  folder until they say otherwise.
- These are predictions. Their results, when they run them, will be added here, including the ones we got wrong.
