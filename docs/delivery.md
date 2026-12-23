# V1 delivery and verification

[Issue #1](https://github.com/Richcholo/poke-lab-brain/issues/1) is complete.
See the [README](../README.md) for installation, tool inputs and challenge approval.

| Scope | Delivered | Limits |
| --- | --- | --- |
| #2 Lookup | Local stdio MCP server, pinned dex, form and learnset lookup | Historical move sources alone cannot establish legality. |
| #3–4 Research | Attributed sets, monthly usage, sample teams and explicit cache fallback | [Upstream data](sources.md) can change. Team references point to source indexes, sometimes without original posts. |
| #5–6 Rules and validation | Read-only ruleset, approval-gated challenge CLI, roster and set checks | The operator obtains approval. Unsupported combinations and unresolved rules remain unknown. |
| #7 Coverage and matchups | Defensive type chart and fixed damaging-move coverage for supplied rosters | Excludes battle state, ability and item effects, damage, speed and win predictions. |
| #8 Skills | Six building skills and two workflows, with [45 timestamped reviews](playlist-coverage.md) | Review covered machine transcripts only. Visual details, names and exact mechanics need independent checks. |
| #9 Workflow | All eight tools exercised over stdio with controlled upstream fixtures | Live research depends on availability of the external sources. |

## Verification record

V1 acceptance on 2026-12-23: `npm run typecheck` passed, `npm test` passed 19/19,
and `npm run smoke` passed 4/4. The [36 review scenarios](skill-scenarios.md)
checked written guidance. The automated skill tests check inventory, timestamps,
mappings and links without the original media.

The live run checked lookup and recorded these research snapshots (SHA-256):

| Source | Snapshot |
| --- | --- |
| Sets | `dd9aadbe094602c88a448b6a97cc2f8c5b1b5f3a476ced01a574b10ce5285968` |
| Usage | `de5a146d20b6b8ee80bd47caa586a477c40f902a8638bd771e3cbeb9e7245036` |
| Teams | `c311021884fb881698ed04ad7f98782424e8e74fa3870180673f2fddd9a47f8d` |
