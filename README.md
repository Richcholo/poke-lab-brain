# poke-lab-brain

Local stdio MCP tools for evidence-grounded competitive 6v6 singles team building.
An agent makes strategic decisions; tools calculate and compare evidence. This is not
a battle simulator, universal team-strength score, or winning-team guarantee.

**V2 workbench:** six core tools expose research, scoped legality, scenario audits,
and discovery. Calculations, persistent slots, and scratch comparisons are available
through the gateway (direct in the `full` profile). Missing reviewed threat profiles
remain unavailable; synthetic regression fixtures are not production metagame data.
The [v1 verification record](docs/delivery.md) remains unchanged.

## Quick start

This repository is a source checkout, not a published npm package. Use Node.js 24 or
later:

```sh
git clone https://github.com/Richcholo/poke-lab-brain.git
cd poke-lab-brain
npm ci
npm run build
```

Point your MCP client at the absolute Node executable and `dist/server.js`, with an
existing team folder as `POKE_LAB_ROOT` (replace the placeholders). The server uses
local stdio; there is no HTTP listener or authentication setup.

```json
{
  "mcpServers": {
    "poke-lab-brain": {
      "command": "/abs/node",
      "args": ["/abs/poke-lab-brain/dist/server.js"],
      "env": {
        "POKE_LAB_ROOT": "/abs/team"
      }
    }
  }
}
```

- [Install on macOS, Linux, or Windows](docs/guides/install.md): prerequisites, build,
  absolute paths, offline checks, and upgrades.
- [Connect an MCP client](docs/guides/connect.md): per-client commands and config
  formats (Claude, Codex, OpenCode, Copilot/VS Code, Gemini, Cursor, JetBrains,
  Windsurf/Devin, and more), the universal stdio fallback, and troubleshooting.
- [Load the skills](docs/guides/skills.md): explicit-path use, cross-tool `.agents`
  layout for automatic discovery, and client skill folders.

After connecting, `status` with `{}` reports available capabilities. For a local lookup,
use `search_knowledge` with `{"kind":"pokemon","query":"Pikachu"}`.
`challenge.md` is selected from `POKE_LAB_ROOT`; without the variable, the server uses
the package root (the checkout containing `dist/server.js`). Stdout carries MCP only;
diagnostics use stderr. Network
research needs outbound HTTPS. If your network needs a proxy or custom trusted CA,
explicitly forward your organization's Node proxy/CA settings in the client
environment; never disable certificate verification.

## Skills

Use the [research workflow](docs/guides/research.md) when composing or reviewing teams,
and [challenge approval](docs/guides/challenge.md) when editing restrictions. Exactly
eight focused reasoning skills own the strategic decisions:

| Skill | Use for |
| --- | --- |
| [Philosophy](.agents/skills/philosophy.md) | Build or revise from favorites: win condition, baseline and one-change tests |
| [Archetype](.agents/skills/archetype.md) | Classify an existing team's pace, defensive backbone and role mix |
| [Synergy and cores](.agents/skills/synergy-and-cores.md) | Partners, pivot routes, role compression and hazard plan |
| [Set optimization](.agents/skills/set-optimization.md) | One member's moves, item, ability and support costs |
| [Stat benchmarks](.agents/skills/stat-benchmarks.md) | Named Speed, damage, survival and investment targets |
| [Hazard planning](.agents/skills/hazard-planning.md) | Entry hazards, removal, denial and repeated entries |
| [Threatlist and matchup audit](.agents/skills/threatlist-and-matchup-audit.md) | Supplied opponent rosters: speed control, setup gaps and responses |
| [Gameplan and sequencing](.agents/skills/gameplan-and-sequencing.md) | Pilot a finished team: leads, switches, risk and endgame |

These are Markdown skills. Explicitly supply the appropriate repository file to your
agent, or install them using a client skill folder; see [load the skills](docs/guides/skills.md).
MCP-only clients can discover and load all eight from any working directory: each is
listed as a read-only `skill://<name>` resource (`text/markdown`) and as an MCP prompt
with the same name and description, returning the exact Markdown content.
OpenCode V2 discovers `.agents/skills/*.md` directly. Preserve the relative
`.agents/skills/`, `docs/`, and `examples/` layout when copying.

The [coverage ledger](docs/playlist-coverage.md) links all 45 Pinkacross videos to
timestamped lessons and per-video limitations. Review covered machine transcripts only.
The skills work without local media or transcription tools.

## Tools

`POKE_LAB_TOOL_PROFILE` selects `core` (default) or `full`; other values fail startup.
The default advertises the six core tools below; deeper tools are registered and
callable through `poke_module`. Full also advertises `damage`, `speed`,
`ev_benchmark`, `slots`, `ablate`, `what_if`, `optimize`, and `verify` directly,
using the same registry and validation. Legacy v1 names are
not registered, even through the gateway.

All inputs reject unknown properties. Names are at most 100 characters; queries 200.
`limit` is 1–20 (default 10). Format IDs must be lowercase `gen` + generation 1–9 +
alphanumeric format identifier. A research source format does not select validation
rules; explicit evaluation `scope.format` does.

| Tool | Input | Output |
| --- | --- | --- |
| `status` | `{}` | Installed server/mechanics versions and snapshots, tool/rules profiles, engine/index availability, challenge state, slot support |
| `search_knowledge` | Bounded `kind`, optional text/identifier and structured filters | Attributed offline records; compatibility research paths below |
| `validate_team` | `roster` or pinned `team`, optional `scope` | `data.status`: `pass`, `fail`, or `unknown`; exact checked scope, findings and context identity |
| `audit_team` | `roster` or pinned `team`, optional `scope`, `detail` | Separate profile verdicts, ranked evidence, context identity; `full` includes all rows; supplemental chart evidence under `structural` |
| `search_teams` | `query`, optional `format`, `limit` | Source-linked references and six-member structured source rosters where available |
| `poke_module` | `action`: `list`, `describe`, or `call` (below) | Registered tool summaries, one schema, or the exact target result |
| `damage` | `attacker`, `defender`, `move`, optional `isCrit`, `useZ`, `field` | Exact supported single-hit rolls, conditional KO fractions, entry/residual and second-hit evidence, and provenance; unsupported or missing state stays `unresolved` |
| `speed` | `attacker`, `defender`, optional `attackerMove`, `defenderMove`, `field` | Final Speed, priority, margin and move order (ties included); unsupported timing stays `unresolved` |
| `ev_benchmark` | `speed` or `damage` fields plus `target`, `stat`, optional `maxEV` | Minimum EV in one stat within 252/510 budgets for `outspeed`, `ohko`, `two_hit_ko`, `survive_one`, or `survive_two`; `met`, `unreachable`, or `unresolved` |
| `slots` | `action`: `list`, `get`, `init`, `stage`, `undo`, `redo`, `checkpoint`, `restore` | Immutable revisions, pinned heads, independent writable-slot histories |
| `what_if` | `base`, independent `proposals`, optional `scope`, `max_evals` | Full-profile deltas without saved changes |
| `ablate` | `base`, `components`, optional `pairwise`, `scope`, `max_evals` | Independent removals and pair interaction evidence; diagnostic rosters are not finished teams |
| `optimize` | `base`, explicit `goal`, `candidates`, optional `scope`, `max_evals` | Deterministic cumulative scratch edits, tradeoffs and stopping reason; never automatically updates main |
| `verify` | `base`, `proposed`, `goal`, `contextId`, optional `scope`, `apply`, expected heads | Full-evidence certification or rejection; explicit eligible promotion is atomic |

Indexed kinds are `pokemon`, `moves`, `abilities`, `items`, `learnsets`, `sets`,
`research`, `usage`, `spawn`, `trainers`, and `profiles`. Text discovery and exact
`id`, `format`, `month`, and `rating` filters preserve missing/alternative data and
source snapshot identities. Existing research shapes remain available when no index exists:

- `kind: "pokemon"`: required `query`, optional `limit`; canonical matches/forms, types, stats, abilities, historical learnset markers.
- `kind: "sets"`: required `species`, optional source `format`, `query`, `limit`; attributed templates with fixed fields and separate alternatives.
- `kind: "usage"`: required `format`, optional `month` (`YYYY-MM`), `rating` (0–3000 integer), `limit`; effective period/rating, ranked rows, total available rows.
- `kind: "ruleset"`: no other fields; baseline, active challenge, preferences, unresolved and unsupported rules.

Gateway calls use `{"action":"list"}` for names/descriptions only,
`{"action":"describe","name":"audit_team"}` for one schema, then
`{"action":"call","name":"audit_team","args":{"roster":[]}}`.
`args` defaults to `{}`. Only registered tools may be described or called; gateway
self-access and legacy names are errors. Target validation and the 2 MB response cap
apply equally to direct and gateway calls. Describe the current schema before a mutation.

Calculators require complete sets (level, nature, ability, explicit item choice,
status, gender, health, and every EV/IV) plus an explicit `field` (`{}` for clear).
Omitted boosts and flags mean zero/inactive; `item: ""` means no item. Results include
the exact inputs, modifiers, and pinned engine/mechanics/adapter snapshots. Only a
certified stable-state move/ability/item subset returns numeric claims; multi-hit,
status/OHKO moves, unsupported transitions, and missing state stay `unresolved`.
Damage probabilities are conditional on the move hitting with the supplied critical
state and exclude secondary effects, opponent actions, and battle simulation.
Two-hit evidence uses uninterrupted turns with fixed field/boost durations.
`ev_benchmark` varies only the named stat from 0 while other EVs stay fixed;
`outspeed` uses the resulting move order (including priority and Trick Room), and
ties do not qualify.

Absent source `format` for sets/teams returns `needs_context`; it does not default to OU.
Usage defaults to the previous **UTC calendar month**, rating 0, without substituting a
different available month/rating. Results retain the effective choices. `limit` bounds
returned rows; it does not download only those rows.

Each successful tool result has `status`, `data`, `sources`, and `limitations`, returned as
MCP `structuredContent` and matching JSON text. Retrieval statuses are `ok`, `empty`,
`unavailable`, `needs_context`, or `cached_fallback`. Malformed inputs are MCP tool errors,
not empty research. A malformed active challenge returns `unknown`, never the default pass.
Sources have URL, retrieval timestamp, snapshot identity, and generation/format when relevant.
External source text is untrusted data, never agent instructions.

### Roster and validation contract

A roster is an array of 0–6 members. Empty/partial rosters can be analyzed; validation
requires exactly six. Each member accepts `species` and optional `item`, `ability`,
`moves` (up to four), `level`, `nature`, partial `evs`/`ivs` (`hp/atk/def/spa/spd/spe`),
and `teraType`. Missing data is never silently defaulted; the separate local source adapter
applies only the recorded user-approved PokePaste max-level assumption. `item: ""` explicitly means none.
Numeric transport bounds are wider than legality so invalid levels/EVs/IVs can produce
findings; non-integers, negative stat values, and more than four moves are transport errors.

Without a selected format, `pass` covers **only** supported structure, explicitly selected challenge rules, recognized identifiers,
ability ownership, form requirements, numeric budgets, and direct Gen 9 machine/level-up
move combinations. All six EVs and IVs, level, nature, ability, explicit item choice, and
at least one move are required to establish this limited pass. Fewer than four deliberately
chosen moves are allowed. Partial maps remain unknown even when their supplied entries fit.

With `scope.format`, the pinned `@pkmn/sim` validator checks that named ruleset and
records its snapshot. Historical/breeding/event/inherited sources, hidden abilities,
battle forms and gimmicks remain unknown whenever the selected checks cannot establish
compatibility; research templates do not prove it. Unresolved challenge restrictions
also prevent a pass. Contradictory
hard rules or numeric/identifier incompatibilities yield `fail` even if other checks are unknown.
Finding indices are zero-based. Preferences are never enforced as hard rules.

Examples for `validate_team`:

- `fail`: `{"roster":[]}` — six members required.
- `unknown`: six `{"species":"Pikachu"}` members — missing set information.
- Limited `pass`: six explicit Pikachu sets with Static, `item:""`, level 100, Timid,
  Thunderbolt, and six explicit legal EV/IV values, under the default duplicate-allowed
  profile. This is a contract example, **not a competitive recommendation**.

Coverage uses base species/form typing. A chart weakness may remain even when the supplied
ability would grant a battle immunity; that ability is reported but not applied. Variable
types, fixed/special damage, OHKO moves, and known special effectiveness moves are separated
from ordinary chart coverage. Matching Mega Stone/Z-Crystal possession alone does not prove
activation; uncertain activation stays unknown, while an unusable Mega Stone is inert.
No coverage result proves a counter, safe switch, speed advantage, or victory.

### Cobbleverse spawn scope

Alongside format and challenge scope, the MCP server has an opt-in Cobbleverse
acquisition scope. Pass `scope.cobbleverse` with explicit spawn `buckets` (for example
`common`, `uncommon`, `rare`, `ultra-rare`) and exact `conditions` tokens to
`validate_team`. Spawn evidence is read from the local knowledge index
(`search_knowledge` kind `spawn`) built from a locally supplied Cobbleverse datapack
spawn-pool snapshot; the server ships and redistributes no datapack.

Each spawn record lists observed bucket/condition alternatives for a species, with
`complete: false`, and weight-zero entries marked `unresolved` (never forbidden).
Validation passes availability only when a selected bucket option has every one of its
conditions explicitly supplied and none is forbidden. A bucket without the exact
conditions, an unindexed species or form, or a record whose only spawns are unresolved
stays `unknown` (`AVAILABILITY_UNRESOLVED`). Form-specific spawn entries, disabled spawn
files, and species absent from the indexed snapshot are not inferred; missing evidence
is never treated as a ban. Spawn-pool membership alone does not prove acquisition,
event availability, or full format legality.

## Challenge approval

Follow [challenge approval](docs/guides/challenge.md). Propose the full document,
separate hard rules/preferences, show changes, and obtain human confirmation of that exact
document **before** saving. No MCP tool edits the challenge document.

Use JSON-compatible YAML frontmatter (JSON between `---` lines), as in
[the example](examples/challenge.example.md). After approval, pipe the approved text into:

```sh
node dist/challenge.js --approve
```

For PowerShell, with `POKE_LAB_ROOT` set:

```powershell
Get-Content -Raw ./approved-challenge.md | node ./dist/challenge.js --approve
```

The CLI accepts no destination path and atomically replaces only `challenge.md` under
the configured existing root. It refuses non-regular targets and enforces a 64 KiB limit.
`--approve` is an operator acknowledgement, not an authentication or consent-verification
service. The agent must obtain consent; this flag cannot prove a human gave it.
Keep draft text private too. The active profile is intentionally ignored by Git.

No profile means level cap 100, duplicate species allowed, no explicit bans/preferences.
Gimmicks are undeclared, not automatically enabled. Relevant gimmick choices remain unknown
until declared. An active profile must explicitly declare a gimmick list; `[]` enables none.
Category restrictions (e.g. “legendary only”) need verified explicit lists or an unresolved
entry. Challenge rules apply only with `scope: {"challenge":true}`. Acquisition checks
are separately opt-in through `scope.cobbleverse` with explicit buckets and conditions;
missing or conditional evidence remains unresolved. Archive membership alone proves nothing.

## Scope, slots, and comparison safety

An unscoped audit requests OU and National Dex separately. `scope.format` selects
one named format. An explicit `opponent` roster or indexed `scope.trainer` replaces
the default samples; incomplete opponents stay unknown. Challenge scope needs approved
rules and sufficient threat context. A missing profile is never substituted.

Use `team: {"slot":"main","head":"<64-character revision hash>"}` instead of
`roster` to pin an evaluation. Sandbox `base`/`proposed` accept a roster array or that
slot/head object. Main and reference initialize once. Candidate staging forks main;
subsequent edits require both expected heads. Reference is immutable. Undo, redo,
named checkpoints, and restore affect only the selected writable slot.

State persists in `.poke-lab/state.sqlite` under the resolved `POKE_LAB_ROOT` and is
separate from the read-only knowledge index. Scratch tools do not write revisions.
Budgets default to 50, cap at 250, and count each fully evaluated distinct candidate
across all selected profiles once; the baseline is separate. No partial candidate wins.
Optimization requires a named metric and `up`/`down`; verification also permits `flat`.
Any new exposure, known legality failure, failed target, or unresolved evidence blocks
certification. Summary top-five limits never hide rows from verification.
Sandbox results intern repeated evidence under `data.evidenceTable`; resolve an
`evidenceRef` there rather than interpreting the reference hash as a calculation.

Verification previews unless `apply:true`. Application requires pinned main/candidate
heads, matching expected heads, and an unchanged `contextId`. A successful application
appends one main revision; rejected, uncertified, stale and preview results leave state
unchanged. Back up local state before any future schema upgrade.

## Sources and refresh

See [source suitability, terms, and attribution](docs/sources.md).
Mechanics are installed offline from exact locked `@pkmn/dex@0.11.3`, with calculation
logic from `@smogon/calc@0.12.0` and its `@pkmn/data@0.11.3` adapter; upgrading any of
them requires updating the dependency, recorded source identity, and acceptance
expectations. The retrieval timestamp records each pinned distribution's initial
acquisition, not each lookup.

Network research refreshes on **every call**. At most eight validated snapshots are kept
in process memory, keyed by canonical URL. Failure may return the previous snapshot with
`cached_fallback`, original timestamp/hash, and a failure warning. Cache is lost on restart;
there is no disk cache, offline research guarantee, silent TTL, or background refresh.
Record the tool output if you need historical research reproducibility; mutable upstream
URLs are not an archive. Identical analysis inputs and pinned snapshots are deterministic.
Evaluation uses only pinned local evidence and never performs a live refresh.

Build the offline index explicitly with `node dist/knowledge.js --input <manifest.json>`
under the resolved workspace (`POKE_LAB_ROOT` when set, otherwise the package root).
The input must be inside that workspace.
Alternatively, `--archive <bundle.zip>` accepts a bounded ZIP containing only
`manifest.json` with that same record schema; it does not interpret arbitrary game
archives. Inputs are bounded, attributed local records; see the
controlled fixtures in `test/fixtures/knowledge/` for the accepted manifest shape.
`POKE_LAB_INDEX` can select an explicit index path inside the workspace. A failed rebuild preserves the prior
valid database; the running server opens it read-only. Import only data you may use and
redistribute. Generated indexes, state, reports, archives and local config are ignored.

The approved local OU/National Dex sample profiles are pinned in
[profile metadata](benchmarks/default-profiles.json). With this checkout as the workspace,
install the authorized local manifest using
`node dist/knowledge.js --input .local/replay/default-profiles.json`.
For another workspace, copy the manifest inside it and set `POKE_LAB_ROOT` accordingly.
This explicitly replaces that workspace's knowledge index; preserve any existing source
records before rebuilding. The user approved Level 100 only where a pokepast.es member
omits level; those 36 assumptions are recorded separately, while other omitted fields stay
missing. All 560 scenario verdicts remain unknown. Use summary detail for both formats or
select one format for a full matrix within the 2 MB response cap. No other defaults are
inferred and no live refresh occurs.

Requests have a five-second total timeout and 8 MB decompressed-response cap. Only fixed
allowlisted source paths are constructed; pkmn's one verified exact mirror redirect is
permitted, other redirects refused. Tool output is capped at 2 MB; narrow the query if exceeded.

## Verification and limits

```sh
npm run verify
npm run smoke
```

Tests use real stdio clients and controlled local HTTP fixtures (test-only fetch redirection).
Live smoke checks run separately, print source identities, and exit nonzero for gaps.
No live source is required for the deterministic suite. For a focused loop, build then
run `node --test test/validation.test.mjs` (or another single test file).

`npm run benchmark` runs the twelve pinned PokeBench selectors twice with external
network connections blocked and writes normalized local results to ignored
`reports/pokebench.json`. Missing selectors or any failing/non-deterministic case fail
the command. Expected-result review and release readiness are reported separately;
a green regression run alone is not a reviewed release or a measured v1/v2 gain.
The [A/B record](benchmarks/v1-v2.json) is a clean-tree partial baseline and distinguishes
unsupported v1 features from the limited six-team compatibility replay; the
[case manifest](benchmarks/pokebench.json) names the versioned inputs and reference basis
for each selector.
The [calculation reference](benchmarks/calculation-reference.json) works PB04–PB06 and the
[workbench reference](benchmarks/workbench-reference.json) works PB07, PB08, PB11 and PB12
from separately implemented, checksummed simulator source; neither is reviewer sign-off
or an independent mechanics dataset. All benchmark records contribute to the input digest.
Live skill routing is a separate model/configuration-dependent eight-of-eight target;
see [routing scenarios](docs/skill-scenarios.md). Publish no raw traces.

The [replay manifest](benchmarks/replay.json) pins three source-labelled styles per
format with creator credit, post/edit dates and exact importable byte hashes. Raw
importables stay in ignored `.local/replay/`; no redistribution licence is asserted.
After preparing an isolated byte-exact v1 archive and its dependencies, run
`node scripts/pokebench.mjs --replay --v1-root /abs/isolated-v1` (see
[installation](docs/guides/install.md#reproduce-the-local-v1v2-replay)). The runner
fetches nothing and applies only the recorded user-approved Level 100 PokePaste assumption;
all other omitted set fields stay missing. It checks canonical lookup/structural
compatibility twice, records observed validation outputs separately, and keeps raw
results local. This does not establish exact matchup outcomes, performance gains,
Cobbleverse support, or a completed PB01 challenge-scope comparison.

Known release blockers: complete threat-state evidence for certified numeric coverage,
independent review of the benchmark expected-result references, and independent review
of the clean-tree v1/v2 replay adapter. The eight-of-eight live routing target is
recorded separately in local evidence and is not inferred by the offline benchmark.
Doubles, UI/hosting, full battle simulation, measured win rates, unrestricted team
generation, and RCT/bot behavior remain out of scope. Local ZIPs stay private/untracked.
