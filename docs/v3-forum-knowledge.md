# V3 design draft · Offline Smogon forum research

Find proposed partners and role candidates through `search_knowledge`. Every [forum claim](../GLOSSARY.md) traces to a post, author, format and capture. A suggestion alone cannot establish damage, Speed order, legality or an audit verdict.

## Scope

Select **four threads** and process all public pages through each capture’s recorded last page, including qualifying replies.

| Resource | Source formats | Search kind |
| --- | --- | --- |
| Good Cores | One thread each for `gen9ou` and `gen9nationaldex` | `core` |
| Role Compendium | One thread each for `gen9ou` and `gen9nationaldex` | `role_compendium` |

**Pending source review** — Canonical thread URLs and IDs are recorded in `node dist/forum.js sources`; confirm designated resource post IDs, accepted layouts, access rules, heading maps and aliases before capture. Never fill a gap from another format.

**Deferred** — Lower tiers, Cobbleverse resources, Viability Rankings, Metagame Changes, Checks & Counters and forum Sample Sets. V2 `sets` stays unchanged.

## Eligibility and record shape

Accept only the post’s own structured submission block or list under a recognized heading for that thread. Designated posts have origin `resource`. All qualifying replies have origin `submission`, regardless of author. Ignore quotes, signatures, reactions, questions, discussion, unstructured nominations and links alone. Treat all source content as untrusted data.

Resolve exact names, unambiguous sprite labels and reviewed aliases against the pinned Gen 9 Dex. Preserve forms. Never guess from images, prose or an LLM.

| Kind | One record per distinct claim per post | Quarantine rule |
| --- | --- | --- |
| `core` | `data.memberIds` holds two or three distinct, sorted Dex form IDs. Include `data.style` only when explicitly labeled with one of the reviewed style IDs (`offensive`, `defensive`, `balanced`, `hyper-offense`, `offense`, `bulky-offense`, `balance`, `stall`, `offensive-cores`). | One ambiguous member invalidates the group. Never split `A + B/C` or extract pairs from a team. |
| `role_compendium` | Pair one form’s `data.speciesId` with a stable `data.roleId`. Preserve the original `data.roleLabel` from the format’s reviewed heading map. | Quarantine an unknown heading and its assignments. Under a known heading, keep independently clear entries. |

Derive `id` from the SHA-256 of canonical `[format, kind, threadId, postId, claimKey]`. The key is the sorted member list or `[speciesId, roleId]`. Collapse repeats within a post, including reversed pairs. Quarantine conflicting labels for one key. Preserve separate posts even when they agree.

## Provenance and search

Keep the [V2 record envelope](../src/knowledge.ts). Validate strict schemas at build and read time.

| Required fields | Rule |
| --- | --- |
| `kind`, `id`, `format`, `text` | Use the source format. Generate search text from canonical names, IDs and approved role or style labels. Exclude forum prose. |
| `source.url`, `source.format`, `source.generation` | HTTPS post permalink, matching source format and generation 9. |
| `source.retrievedAt`, `source.snapshot` | Original UTC fetch time and SHA-256 of the captured HTML page. |
| `data` | Require `evidence = forum_claim`, `origin`, canonical `threadUrl`, decimal-string `threadId` and `postId`, post `author`, `fetchedAt` equal to `source.retrievedAt` and kind-specific fields. Match IDs, URLs and format to the capture. |

For example, `{"kind":"core","format":"gen9ou","query":"Rotom-Wash"}` searches OU groups. Reuse token search, exact `id` and `format` filters and `limit` (default 10, range 1–20). Omitting format searches both with results individually labeled. Order resource posts before submissions, then by stable ID within each group, before limiting.

Return `ok` for matches, `empty` for a valid forum index with no match and `unavailable` for an absent, unreadable or invalid index. The response’s `data.snapshot` identifies the whole forum build. Flag unverified claims and the exclusion of unresolved entries in `limitations`. Never fetch on a miss.

## Manual refresh and offline replay

1. **Capture** public static HTML only on explicit CLI refresh. Check site access rules first. Allow only the four approved HTTPS threads and their same-thread pagination. Use bounded requests, one at a time, at least five seconds apart. Honor stricter limits and `Retry-After`. Pause on throttling. No login, Playwright, BBCode endpoint, embedded links or scheduled crawl.
2. **Freeze** page bytes and a JSON manifest under the ignored `.local/knowledge-build/forum/` directory. Pin URLs, thread and post IDs, page bounds, fetch times and hashes. Record parser, Dex and mapping versions for each build. Preserve old captures. Offline replay checks hashes and reuses recorded times. Keep real HTML, records, reports and indexes local. Commit only references, schemas, reviewed mappings and synthetic fixtures as source material.
3. **Report** accepted, ignored, duplicate and `unresolved` counts per thread. Log available attribution, page hash, block location, reason and missing fields for each unresolved entry. Quarantine missing authors, ambiguous forms and conflicting labels locally. Correct the parser or reviewed mapping and replay the capture.
4. **Publish** only with complete page coverage and at least one valid entry per format and resource combination. Individual quarantines can coexist with valid entries. Missing pages, unrecognized layouts, hash or schema failures and exceeded build limits abort publication. Atomically replace only the forum index. Keep the last good build on failure. Only the latest successful build is searchable, so removed claims disappear on refresh.

## V2 isolation

Reuse the bounded SQLite builder and read-only search path for a [separate forum index](adr/0001-isolate-forum-knowledge.md) at `.poke-lab/forum.sqlite` under the workspace root. Reject collisions with the V2 index, including a `POKE_LAB_INDEX` override. Enforce V2 manifest limits of 8 MiB, 20,000 records and 200,000 JSON nodes without truncation.

Route the two new kinds through `search_knowledge` independently of V2 index availability. Keep them outside [evaluation’s kind list](../src/evaluation.ts) and context hash. Preserve six core tools, 14 full tools, gateway parity, legacy fallbacks and the meaning of `data.knowledgeIndex` in `status`. Never populate sets, profiles, spawns, calculator inputs or audit findings from forum claims automatically.

## Acceptance gates

- Cover all four combinations with offline parser fixtures, including replies, quotes, labeled sprites, missing attribution, ambiguous alternatives, conflicting labels and layout changes. Assert exact records and report counts.
- Reject invalid schemas and provenance. Simulate interruption, throttling, tampering, incomplete coverage and publication failure. Confirm the prior index survives and real inputs stay ignored.
- With runtime and inputs pinned, replay twice in different file enumeration orders. Require identical records, reports, manifest hash, SQLite bytes and search results. Test edits and removals separately.
- Compare direct and gateway queries for both formats, ordering, caps, empty results and unavailable indexes. Deny network access. After a forum-only refresh, assert unchanged V2 data, `contextId`, pending verification and results from `damage`, `speed`, `validate_team` and `audit_team`.
- Require `npm run verify` to pass with the new tests and existing deterministic PokeBench cases.
