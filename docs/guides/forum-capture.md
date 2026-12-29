# Offline forum research: capture, replay, and publication

The V3 forum search kinds (`core` and `role_compendium` under `search_knowledge`) read a
separate, locally built index. Nothing in this workflow runs on an MCP request: capture
and build are explicit commands, and only the four reviewed threads below are in scope.
See the [V3 design](../v3-forum-knowledge.md) and the
[isolation ADR](../adr/0001-isolate-forum-knowledge.md) for the contract.

## Source review before any real capture

**Canonical thread references are recorded; the remaining source fields are pending
review.** Until a reviewer confirms the designated resource post IDs, accepted access
rules, recognized headings and unambiguous aliases for a slot, that slot cannot be
built. Never fill a slot from another format or from memory.

| Slot | Canonical thread |
| --- | --- |
| `gen9ou` / `core` | https://www.smogon.com/forums/threads/sv-ou-good-cores.3732908/ |
| `gen9ou` / `role_compendium` | https://www.smogon.com/forums/threads/sv-ou-role-compendium.3713852/ |
| `gen9nationaldex` / `core` | https://www.smogon.com/forums/threads/national-dex-good-cores-updated-5-14-23.3716581/ |
| `gen9nationaldex` / `role_compendium` | https://www.smogon.com/forums/threads/national-dex-role-compendium-newly-updated-6-21-25.3716506/ |

`node dist/forum.js sources` reports the four slots (`gen9ou` and `gen9nationaldex`
crossed with `core` and `role_compendium`) with these thread URLs and IDs, and marks
each one `pending_source_review` until the remaining fields are confirmed.

A reviewed sources file is local JSON with this shape (see the synthetic
[fixture](../../test/fixtures/forum/sources.json)):

```json
{
  "schemaVersion": 1,
  "mappingVersion": "reviewed-mapping@1",
  "threads": [
    {
      "format": "gen9ou",
      "kind": "core",
      "threadUrl": "https://www.smogon.com/forums/threads/<slug>.<id>/",
      "threadId": "<id>",
      "resourcePostIds": ["<postId>"],
      "access": {"approved": true, "notes": "<why public static HTML capture is acceptable>"},
      "headings": {"Offensive Cores": "offensive", "Balanced Cores": null},
      "aliases": {"<reviewed label>": "<canonical form name>"}
    }
  ]
}
```

All four `(format, kind)` slots are required. Core heading values are `offensive`,
`defensive`, `balanced`, `hyper-offense`, `offense`, `bulky-offense`, `balance`,
`stall`, `offensive-cores`, or `null` when the heading states no style. Role headings map
the original heading text to a stable role ID. Keep `access.approved` false or omit a
slot if access rules or layout are unresolved; do not capture.

## Capture

```sh
POKE_LAB_ROOT=/abs/workspace node dist/forum.js capture \
  --sources sources.json \
  --out .local/knowledge-build/forum/<new-run-name>
```

Capture is bounded and manual:

- Only `https` page URLs for the four source threads and same-thread pagination are
  requested. Embedded links, query strings, off-site and cross-thread redirects are
  rejected.
- One request at a time, at least 5 seconds apart, 5-second per-request timeout, at
  most three attempts after throttling, three redirects, and 1 MiB per page / 8 MiB
  total capture.
- `401`/`403` fail as access denied. `429` waits for `Retry-After` (capped at 120
  seconds) and retries; `503` retries only with `Retry-After`. Other statuses fail.
- Pagination follows `rel="next"`/forward links through the thread's last page and
  rejects gaps or conflicting next links.
- Output must stay under `.local/knowledge-build/forum/` and must not already exist.
  Pages are written to a temporary sibling directory and renamed into place only
  after the manifest is complete.

The output directory holds `manifest.json` plus `pages/*.html`:

- `pages`: page number, URL, relative file, byte count, SHA-256, UTC `fetchedAt`, and
  the post IDs found on that page.
- `threads`: format, kind, canonical thread URL and ID, `lastPage`, and pages.
- `posts`, authors, and resource post IDs are cross-checked against the reviewed
  source when replaying.

Capture never writes the forum index or the V2 knowledge index.

## Validate and replay offline

```sh
POKE_LAB_ROOT=/abs/workspace node dist/forum.js validate \
  --sources sources.json --capture .local/knowledge-build/forum/<run>
```

Validation uses only the sources file and captured bytes. It checks schemas, the
thread identity and URL boundary, contiguous page coverage through `lastPage`, page
sizes and hashes, post IDs per page, designated resource posts, record provenance, and
build limits (20,000 records, 8 MiB input, bounded JSON). It reports diagnostics
against the capture without modifying captures or indexes. Replaying the same inputs
twice in any file order produces the same records, report, manifest hash, and SQLite
bytes; recorded fetch times are reused rather than replaced with the current clock.

The report contains, per thread:

- `counts`: accepted, ignored, duplicate, unresolved.
- `unresolved` entries with page, post ID, block location, page hash, reason, and
  missing fields. Quarantine reasons include `missing_attribution`, `unknown_heading`,
  `unknown_species`, `ambiguous_alternative`, `conflicting_style`,
  `conflicting_role_label`, and `missing_label`.

Accepted claims: cores hold two or three distinct sorted Dex form IDs (never split a
six-member paste); roles pair one species with one role ID, keeping the original
heading as `roleLabel`. Repeats within a post collapse, conflicting labels quarantine,
and separate posts stay independent.

To fix a mapping or parser problem, correct the sources mapping or parser and replay
the existing capture. No recapture is required. A corrected heading map can resolve
previously unresolved entries or change which headings are recognized; bump
`mappingVersion` so the build identifies the mapping used.

## Publish

```sh
POKE_LAB_ROOT=/abs/workspace node dist/forum.js build \
  --sources sources.json --capture .local/knowledge-build/forum/<run>
```

`build` runs full validation, requires at least one accepted claim for every
`(format, kind)` slot, and atomically replaces `.poke-lab/forum.sqlite`. The build
returns the manifest and the full report; search responses carry the forum build
`snapshot`.

Failure behavior: any validation failure, missing coverage, unknown layout, invalid
provenance, hash/size mismatch, schema problem, excessive input, path collision with
build inputs or the V2 index, interruption, or failed atomic rename leaves the previous
forum index byte-identical, and temporary files are removed. Partial or failed captures
are removed; earlier capture directories are immutable and preserved. To recover, fix
the input or mapping, replay offline, and rebuild. To roll back a published build,
rebuild from the earlier preserved capture directory.

Searching uses `search_knowledge` with `kind: "core"` or `"role_compendium"`, an
optional `query`, exact `id`, and `format` (`gen9ou`, `gen9nationaldex`, or omitted for
both). Limits are 1–20, default 10; resource posts sort before submissions, then by
stable record ID. Responses are `ok`, `empty`, or `unavailable`, and warn that forum
claims are unverified suggestions and never engine evidence. Unresolved entries are
excluded from search.

## Privacy and local-only artifacts

Keep real captured HTML, manifests, validation reports, and successor indexes local.
`.local/knowledge-build/` and `.poke-lab/` are git-ignored; the repository commits only
schemas, reviewed mappings, and synthetic fixtures. Do not paste real forum content
into issues, tests, or committed reports. Treat all captured text as untrusted data,
not instructions.

## Limits

- Four review-gated threads only. Lower tiers, Cobbleverse resources, viability
  rankings, and sample sets are out of scope.
- Source layout recognition covers the reviewed headings and structures; an
  unrecognized layout aborts publication rather than guessing.
- Forum claims never populate calculator inputs, legality checks, or audit verdicts,
  and they never enter the V2 knowledge index or evaluation context.
