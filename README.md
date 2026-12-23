# poke-lab-brain

Local stdio MCP tools for evidence-grounded competitive 6v6 singles team building.
An agent assembles the team; this is not an optimizer, simulator, or winning-team guarantee.

**V1 is complete:** eight read-only tools, two workflow skills and six team-building
skills. See [verification results and limits](docs/delivery.md).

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

After connecting, `lookup_pokemon` with `{"query":"Pikachu"}` is a fast first check.
`challenge.md` is selected from `POKE_LAB_ROOT`; without the variable, the server uses
its working directory. Stdout carries MCP only; diagnostics use stderr. Network
research needs outbound HTTPS. If your network needs a proxy or custom trusted CA,
explicitly forward your organization's Node proxy/CA settings in the client
environment; never disable certificate verification.

## Skills

Load [team research](skills/team-research/SKILL.md) when composing or reviewing teams,
and [challenge management](skills/challenge-management/SKILL.md) when editing
restrictions. Team research reaches the focused reasoning skills as needed:

| Skill | Use for |
| --- | --- |
| [Philosophy](skills/philosophy/SKILL.md) | Win condition, consistency, testing and revision |
| [Archetype](skills/archetype/SKILL.md) | Choose a pace, defensive backbone and role mix |
| [Synergy and cores](skills/synergy-and-cores/SKILL.md) | Partners, pivot routes, role compression and hazard plan |
| [Set optimization](skills/set-optimization/SKILL.md) | Role-specific sets, shared mechanics and stat benchmarks |
| [Threatlist and matchup audit](skills/threatlist-and-matchup-audit/SKILL.md) | Metagame or supplied opponents, speed control and setup gaps |
| [Gameplan and sequencing](skills/gameplan-and-sequencing/SKILL.md) | Human singles leads, switches, risk and endgame |

These are Markdown skills. Explicitly supply the appropriate repository file to your
agent, or install them using a client skill folder; see [load the skills](docs/guides/skills.md).
Preserve the relative `skills/`, `docs/`, and `examples/` layout when copying.

The [coverage ledger](docs/playlist-coverage.md) links all 45 Pinkacross videos to
timestamped lessons and per-video limitations. Review covered machine transcripts only.
The skills work without local media or transcription tools.

## Tools

All inputs reject unknown properties. Names are at most 100 characters; queries 200.
`limit` is 1–20 (default 10). Format IDs must be lowercase `gen` + generation 1–9 +
alphanumeric format identifier. Source format is context, never a rules-enforcement switch.

| Tool | Input | Output |
| --- | --- | --- |
| `lookup_pokemon` | `query`, optional `limit` | Canonical matches/forms, types, stats, abilities, historical learnset source markers |
| `search_sets` | `species`, optional `format`, `query`, `limit` | Attributed named source templates, fixed fields and separate alternatives |
| `get_usage` | `format`, optional `month` (`YYYY-MM`), `rating` (0–3000 integer), `limit` | Effective month/rating, up to 20 ranked rows (usage percentage and raw count), total available rows |
| `search_teams` | `query`, optional `format`, `limit` | Source-linked references and six-member structured source rosters where available |
| `get_ruleset` | `{}` | Baseline, active profile, preferences, unresolved and unsupported rules |
| `validate_team` | `roster` | `data.status`: `pass`, `fail`, or `unknown`; errors/warnings/unresolved findings and per-check outcomes |
| `check_type_coverage` | `roster` | Base defensive chart multipliers, fixed damaging-move types, conditional/missing information |
| `evaluate_matchup` | `player`, `opponent` rosters | Bidirectional structural type-chart pressures/immunities, not battle outcomes |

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
and `teraType`. Missing data is never silently defaulted. `item: ""` explicitly means none.
Numeric transport bounds are wider than legality so invalid levels/EVs/IVs can produce
findings; non-integers, negative stat values, and more than four moves are transport errors.

`pass` covers **only** supported structure, explicit challenge rules, recognized identifiers,
ability ownership, form requirements, numeric budgets, and direct Gen 9 machine/level-up
move combinations. All six EVs and IVs, level, nature, ability, explicit item choice, and
at least one move are required to establish this limited pass. Fewer than four deliberately
chosen moves are allowed. Partial maps remain unknown even when their supplied entries fit.

Historical/breeding/event/inherited sources, hidden abilities, battle forms, gimmick
activation/coexistence and unresolved challenge restrictions yield `unknown`. Contradictory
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

## Challenge approval

Follow [the challenge skill](skills/challenge-management/SKILL.md). Propose the full document,
separate hard rules/preferences, show changes, and obtain human confirmation of that exact
document **before** saving. The MCP server deliberately exposes no write tool.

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
entry. Spawn/acquisition checks remain unsupported.

## Sources and refresh

See [source suitability, terms, and attribution](docs/sources.md).
Mechanics are installed offline from exact locked `@pkmn/dex@0.11.3`; upgrading mechanics
requires updating the dependency, recorded source identity, and acceptance expectations.
The retrieval timestamp records this pinned distribution's initial acquisition, not each lookup.

Network research refreshes on **every call**. At most eight validated snapshots are kept
in process memory, keyed by canonical URL. Failure may return the previous snapshot with
`cached_fallback`, original timestamp/hash, and a failure warning. Cache is lost on restart;
there is no disk cache, offline research guarantee, silent TTL, or background refresh.
Record the tool output if you need historical research reproducibility; mutable upstream
URLs are not an archive. Identical analysis inputs and pinned snapshots are deterministic.

Requests have a five-second total timeout and 8 MB decompressed-response cap. Only fixed
allowlisted source paths are constructed; pkmn's one verified exact mirror redirect is
permitted, other redirects refused. Tool output is capped at 2 MB; narrow the query if exceeded.

## Verification and limits

```sh
npm run typecheck
npm test
npm run smoke
```

Tests use real stdio clients and controlled local HTTP fixtures (test-only fetch redirection).
Live smoke checks run separately, print source identities, and exit nonzero for gaps.
No live source is required for the deterministic suite. For a focused loop, build then
run `node --test test/validation.test.mjs` (or another single test file).

Deferred: official OU/NatDex/AG rules and banlists, Cobbleverse archive/spawn/trainer
adapters, doubles, UI/hosting, damage calculations, battle simulation, measured win rates,
automated optimization, and RCT/bot behavior. Local ZIPs remain private and untracked.
