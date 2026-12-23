# Issue #1 delivery status

Parent: [Spec: agent-first competitive 6v6 singles MCP builder](https://github.com/Richcholo/poke-lab-brain/issues/1).
The eight delivery slices cover a local stdio server, eight MCP tools, six building
skills and two workflow skills. The [coverage ledger](playlist-coverage.md) records
approval of the 45 ASR reviews, their limitations and the removal of the raw text.

| Slice | Delivered evidence | Remaining limitation |
| --- | --- | --- |
| #2 Runnable lookup | Official SDK stdio server, exact pinned dex, strict discovery/input checks, canonical forms and historical learnsets | No complete mechanics implementation or format validator |
| #3 Sets and usage | Verified canonical retrieval paths, strict bounded inputs, separate alternatives, monthly/rating provenance, validated cache fallback | Mutable external datasets; copyrighted set material is not bundled |
| #4 Sample teams | Curated pkmn endpoint, bounded searches, source references and six-member source rosters, source fields preserved | References link structured source/index, not original forum posts; no general crawling |
| #5 Challenge/rules | Approval-gated fixed-target CLI, machine-readable Markdown, get_ruleset, default/malformed/ambiguous handling | Agent/operator is responsible for obtaining genuine human approval |
| #6 Validation | Stable findings; six-member/numeric/ban/duplicate/identifier/ability/form checks; limited direct-source combinations | Full historical/event/hidden-ability/gimmick compatibility stays unknown, never official AG legality |
| #7 Coverage/matchups | Deterministic base chart, dual types/immunities, damaging-move coverage, conditional caveats | Abilities/items/battle-state effects not applied; no damage/speed/win claims |
| #8 Playlist skills | 45/45 ASR-text reviews; timestamped lessons/exclusions; six reasoning skills plus two workflow skills; scenario/citation checks; explicit coverage/gap approval and verified removal of 45 raw transcripts | ASR-only scope explicitly accepted; audiovisual, visual-only, exact-mechanics/name/timing gaps remain disclosed, not resolved |
| #9 Complete workflow | Real stdio fixture-backed acceptance, live smoke command, installation/contracts/source docs; playlist scope accepted and cleanup audited | External sources can change; the workflow does not establish current competitive viability |

## Verification record

Final acceptance (2026-12-23): `npm run typecheck` passed, `npm test` passed **19/19**
and the separate live smoke run passed **4/4**. The stdio tests now distinguish
malformed five-member samples and HTTP 503 failures from an empty search (#4),
check required form items and incomplete teams independently (#6), and verify
that preferences permit a pass while malformed or unresolved rules prevent it.
The full workflow checks source presence for all eight tools and format context
for all three research calls (#9). Both ZIPs remain ignored and untracked. The
workspace and index scans found no raw transcripts or captions.

- TypeScript build/typecheck and deterministic suite exercise public stdio calls, strict
  inputs, exact form lookup/inheritance, network failures/malformed/timeout/size/redirect
  behavior, cache provenance, challenge approval/readback, validation statuses, coverage,
  and the full eight-tool workflow. Run `npm test` for current results.
- Live smoke (2026-12-23 local / 2026-12-22 UTC): all four checks successful after verifying
  the exact canonical pkmn mirror redirect. Sets snapshot `dd9aadbe094602c88a448b6a97cc2f8c5b1b5f3a476ced01a574b10ce5285968`;
  usage snapshot `de5a146d20b6b8ee80bd47caa586a477c40f902a8638bd771e3cbeb9e7245036`;
  teams snapshot `c311021884fb881698ed04ad7f98782424e8e74fa3870180673f2fddd9a47f8d`.
  Hashes identify observed data, not a promise future calls return it. Live sources are
  deliberately excluded from core acceptance.
- Dependency audit after exact pins: no reported vulnerabilities (`npm audit`).
- At the initial server delivery no transcripts had been generated or deleted. The
  resumed playlist slice reviewed 45 ignored ASR files, then deleted them only after
  explicit user approval of coverage and verification gaps.
  Archive inputs remain untouched and ignored.
  Existing untracked agent instructions/docs are user material and are not included in
  implementation commits.

## Resumed playlist review

The [coverage ledger](playlist-coverage.md) now indexes all 45 local timestamped ASR
reviews and maps lessons to shipped skill sections. Five parallel review batches read
the complete supplied text, including examples and endings; the implementation agent
reconciled their summaries into structure, roles/synergy, coverage/matchups, and reliable
planning. Historical advice and exclusions remain separate from source-verified mechanics.
Challenge management stays issue-derived. No server behavior or dependencies changed.

`test/skills.test.mjs` checks the 45 unique inventory entries, numbered source reviews,
multiple lesson ranges within listed duration, skill mappings, and local file/section
links without relying on raw transcripts. These checks do not prove lesson truth.
The [scenario record](skill-scenarios.md) covers reasoning and evidence boundaries.
Independent document walkthrough: 20/20 scenarios supported after three clarity fixes.
Verification for this slice: `npm run typecheck`, focused `test/skills.test.mjs` and
`test/workflow.test.mjs`, and `npm test` (15/15 passing). Live-source smoke was not rerun:
no server or retrieval behavior changed. Transcript cleanup was subsequently performed
as recorded below.

The user then explicitly approved **ASR-text coverage** and accepted the documented
audiovisual/visual-only/mechanics/name/timing gaps, including row 13's unknown short tail.
After post-commit review, exactly 45 inventory-matched ASR files were deleted. A recursive
hidden/ignored workspace scan and Git-index check found no raw transcript/caption files
or partial copies. Audio, metadata, models/environment, helpers/logs, and unrelated user
material were preserved; ZIPs were not targeted. See the ledger's exact cleanup record.
This is accepted scoped coverage, not an audiovisual-completeness claim.

Post-commit review against user-confirmed baseline `b358f86`:

- **Standards:** no actionable findings.
- **Spec:** no actionable findings; ASR grounding spot-checks supported the sampled
  Web sequencing, role-compression, and calculation-order citations.
- Both axes explicitly distinguished document checks from media/mechanics verification.

## Post-commit review

Reviewed from user-confirmed baseline `0a5c7e0` on two independent axes:

- **Standards:** no hard violations; one optional repeated category-selection expression.
  Replaced it with one shared four-entry ban table map.
- **Spec:** three implementation defects: inert Mega Stones treated as activation,
  fixed/special damage treated as ordinary effectiveness pressure, and malformed usage
  tables treated/cached as empty evidence. Each was reproduced red through stdio, fixed,
  and covered by regression tests. Crystal possession also remains unknown rather than
  being falsely treated as activation. Malformed tables now require complete structure,
  consistent battle count, and valid ranked rows before caching.
- **Deferred at that review:** playlist lesson coverage remained accepted follow-up, not a
  repaired or passed acceptance item. The workflow skill scenarios are document inspection,
  not independent model-quality evaluation.

## Continuation verification

2026-12-23, issue #8 continuation from `8b832f5` (user-confirmed review baseline).
All six skills and all 45 retained lesson reviews were compared in the
[framework propagation audit](skill-scenarios.md#framework-propagation-audit).
Refinements make the eighteen historical utility prompts, competing action/health
budgets, hazard rebuilding/clearing conflicts, marginal setup costs, and opponent-policy
uncertainty explicit. No new skill, dependency, server behavior, or test seam was added.
The implementation-agent document walkthrough supports 26/26 scenarios; it is not
audiovisual verification, independent model execution, or a bot-AI validation.

| Check | Result |
| --- | --- |
| `npm run typecheck` | PASS (exit 0), repeated during the continuation. |
| `node --test test/skills.test.mjs` | PASS: 2/2 at baseline, after skill edits, and on final document rerun. |
| First `npm test` | FAIL: 14/15; the new delivery link preceded its target heading. Added this section to repair the reference. |
| Final `npm test` | PASS: 15/15, including the build, skill references, strict tool schemas, and stdio workflow. |
| `git diff --check` | PASS (exit 0); Git reports only the existing Windows LF-to-CRLF conversion warnings. |

There is no configured lint command or standalone skill/frontmatter validator in this
repository. The existing skill tests check inventory, timestamps and local links; the
full suite also checks strict MCP schemas and tool behavior. Neither proves source truth.
Live-source smoke was not rerun because no retrieval/server behavior changed.

Cleanup re-verification: a recursive `Get-ChildItem -Force -Recurse -File` workspace scan
(including hidden/ignored paths) found zero `.asr.jsonl`/partial, `.transcript.*`, `.vtt`
or `.srt` paths; a broader name scan found only the preserved transcription helper and
three status logs outside dependency/model environments. `git ls-files` filtered for
transcript/caption paths returned no matches. No new raw source was generated, and no
deletion was needed. The earlier scope-specific cleanup approval remains unchanged;
audio, metadata, models, environments and unrelated user files were preserved.

## Additional populated skills

The previous revision added hazard planning and stat benchmarks, bringing the total to
eight skills (six reasoning, two workflow). Both contain executable decision checklists,
failure branches, completion/output criteria, and timestamped lesson attribution.
Detailed procedures moved out of the original skills; routing, README discovery and
the coverage index were updated. For current destinations see the [mapping](playlist-coverage.md#distillation-decisions).

The previous walkthrough covered the first 32 [scenarios](skill-scenarios.md),
including six new hazard/stat cases. No server logic, dependency,
or test seam changed; the existing document checks discover both new skill directories.
The earlier continuation and independent-review records above are historical, not
claims that those reviews covered these new files. Results for that revision follow.

| Check | Result |
| --- | --- |
| `npm run typecheck` | PASS, exit 0. |
| `node --test test/skills.test.mjs` | PASS, 2/2; discovers both new skills and resolves their citations/local links. |
| `npm test` | PASS, 15/15, including build, strict schemas and stdio workflow. |
| `git diff --check` | PASS, exit 0; existing Windows line-ending conversion warnings only. |
| Recursive hidden/ignored workspace scan and Git tracked-path scan | PASS, zero raw ASR/transcript/caption matches; no generation or deletion performed. |

No standalone lint/frontmatter validator is configured. Live-source smoke and fresh
audio/video verification were not performed; this is skill-only, retained-review-grounded
work. User-approved ASR-only gaps and the original cleanup record remain unchanged.

## Six building skills (#8)

The [workflow](../skills/team-research/SKILL.md) now routes to six task-specific
skills. Clients with a copied installation should replace the previous six reasoning
directories using the [current list](../README.md) and retain both workflow skills.
The [ledger](playlist-coverage.md#distillation-decisions) translates historical review tags.

An independent document walkthrough found **36/36 scenarios** supported across the
six skills and two workflows. The retained evidence covers 45 reviews with 262
timestamped lesson groups. The first pass prompted three refinements: compare a
team without field support, plan around repeated Choice scouting, and look for
disruption shared across unusual strategies. This checks written guidance only.

Checks: `npm run typecheck` passed; `node --test test/skills.test.mjs` 3/3;
`npm test` 16/16 including strict MCP schemas and stdio; `npm run smoke` 4/4
(lookup, sets, usage and sample teams). No separate lint or schema command exists.
Recursive workspace and Git index scans found zero raw transcripts or captions.
The approved cleanup had already removed the raw text. Preserved audio, metadata,
status logs and transcription tooling remain local.
