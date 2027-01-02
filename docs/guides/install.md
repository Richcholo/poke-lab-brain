# Install poke-lab-brain

`poke-lab-brain` is distributed as source. It runs locally over stdio; there is no
package to publish, hosted endpoint, or account to create.

## Requirements

- Node.js 24 or newer and npm (bundled with Node.js).
- Git to clone the repository.
- Outbound HTTPS only for research tools; the deterministic tests and local
  mechanics work after the one-time dependency install.

Check Node in a terminal:

```sh
node --version
```

The output must start with `v24.` or higher.

## Build the server

Run these commands in macOS, Linux, or Windows (PowerShell or Git Bash):

```sh
git clone https://github.com/Richcholo/poke-lab-brain.git
cd poke-lab-brain
npm ci
npm run build
```

`npm ci` installs the exact versions in `package-lock.json`. Pass it a folder path;
do not use `sudo`. `npm run build` creates `dist/server.js`, which is the executable
file your MCP client will launch. Keep the checkout in place so its path remains
stable across upgrades.

Paths may contain spaces. Later, quote paths in shells and keep each path as its own
MCP argument; do not add quotes inside the argument string.

## Choose a team project folder

Create or choose an existing folder for team building, for example `my-team`. This
folder is the server's `POKE_LAB_ROOT`:

- It selects `challenge.md` for ruleset research and `status`; validation applies it
  only with explicit `scope.challenge: true`.
- Without `POKE_LAB_ROOT`, the server uses the package root (the checkout containing
  `dist/server.js`), not the client's working directory. Set the variable explicitly
  to use a separate team folder.
- The folder may be empty. An invalid or malformed `challenge.md` is reported as
  unknown rather than silently using defaults.

Slot mutations and explicit verified promotion persist under `.poke-lab/` in this
folder. Reads and scratch comparisons create no state. The offline index builder
writes a separate knowledge database; the server opens that index read-only.
Challenge approval remains a separate CLI step described in the
[challenge guide](challenge.md).

## Record absolute paths

Find the three values your client needs:

| Value | macOS / Linux | Windows PowerShell |
| --- | --- | --- |
| Node executable | `command -v node` (for example `/usr/local/bin/node` or `/opt/homebrew/bin/node`) | `(Get-Command node).Source` (for example `C:\Program Files\nodejs\node.exe`) |
| Server entry | `node -p "require('node:path').resolve('dist/server.js')"` run in the checkout | same command in the checkout |
| Team root | absolute path to your team folder | absolute path to your team folder |

Example values for the rest of the guides:

- `/abs/node` — absolute Node executable
- `/abs/poke-lab-brain/dist/server.js` — absolute server entry
- `/abs/team` — existing team folder

On Windows use the real paths, for example `C:/tools/poke-lab-brain/dist/server.js`
or `C:\\tools\\poke-lab-brain\\dist\\server.js` inside JSON. Forward slashes are
accepted by Node and avoid JSON escaping mistakes.

## Verify before connecting a client

From the checkout:

```sh
node --test test/lookup.test.mjs
npm run verify
```

These checks are deterministic and need no live network. `npm run smoke` additionally checks
live sources over HTTPS; run it only when you have network access.

`npm run verify` includes the offline benchmark. To rerun only PokeBench, use
`npm run benchmark`; it runs PB01–PB12 twice and writes ignored `reports/pokebench.json`.
A zero exit status establishes deterministic regressions, not release certification.
Inspect `releaseReady` and `blockers`; an unrecorded A/B replay or live routing run
cannot be inferred from a passing offline run.

### Reproduce the local v1/v2 replay

`benchmarks/replay.json` lists the six exact input byte hashes and attribution. Keep
the raw files and `metadata.json` under ignored `.local/replay/`; a clean checkout
deliberately does not redistribute them. Missing or changed inputs stop the replay.
Use an authorized local copy; a mutable paste URL alone cannot replace a missing pin.

Export the pinned v1 commit into a **new isolated temporary directory**, never over
your checkout. Use `git -c core.autocrlf=false archive --format=tar` with commit
`f33ebfda1f4a8aa331da4471c9d517ff5ddcd80a` and paths `src`, `package.json`,
`package-lock.json`, `tsconfig.json`; extract that archive there. Disabling archive
line-ending conversion preserves the byte-for-byte Git pin on Windows.

Install the isolated archive's dependencies with `npm ci` before the offline run,
or explicitly link the already installed matching `node_modules` directory. From
the v2 checkout, after `npm run build`, run:

```sh
node scripts/pokebench-cli.mjs --replay --v1-root /abs/isolated-v1
```

The runner checks archived source bytes and every installed lockfile package version,
compiles **only the isolated v1 directory**, and connects real stdio MCP clients to both
versions twice with networking denied and fresh empty workspaces. It records runtime
file hashes, calls, and canonical lookup/structural comparisons. Raw results go to
`.local/replay/results.json`; the summary goes to ignored `reports/v1-v2.json`.
The command also exits nonzero if the pinned manifest, v1 source/runtime, v2 runtime,
harness, offline guard, dependency lock, installed dependency-version digest, node
version or evidence hash differs from the recorded baseline in `benchmarks/v1-v2.json`.
Commit and dirty-file provenance are recorded in the report but not compared. The
pinned baseline records a clean-tree rerun with an empty tracked-change list.
Repinning requires independent review.
Named validation results are observations, not certified legality: partial source
sets and event/GO diagnostics need independent review. Apart from the explicitly
recorded Level 100 PokePaste assumption, no source defaults or production threat index
are installed by this replay.

### Install the approved local threat profiles

[The profile pin](../../benchmarks/default-profiles.json) identifies the authorized
local `.local/replay/default-profiles.json` manifest, not redistributed source data.
For this checkout as `POKE_LAB_ROOT`, run:

```sh
node dist/knowledge.js --input .local/replay/default-profiles.json
```

For another workspace, copy the manifest inside it and set `POKE_LAB_ROOT` before
building; `--input` is relative to that root. A successful build replaces its knowledge
index, so preserve existing source records before rebuilding. Team state is separate.
Missing indexes still report unavailable. The user approved Level 100 only where a
pokepast.es member omits level; those 36 assumptions are recorded, explicit levels are
preserved, and other omitted fields stay missing in the original index. All 560 original
scenarios remain incomplete. Request a summary for both formats or select one format
for full detail under the 2 MB response limit.

### Reproduce the derived V4 corpus

[ADR 0003](../adr/0003-derive-a-separate-competitive-corpus.md) authorizes a separate
corpus with omitted EV entries expanded to 0 and omitted IV entries to 31. Explicit
values, including nonstandard IVs, stay unchanged. Each expansion names its source
member, field and approval basis. No other missing set data or battle history is filled.
The original manifest and six importables remain unchanged and are checked again after
the paired attempts.

With those authorized local inputs and the pinned baseline Git objects available,
run the existing `npm run verify` (or `npm run benchmark` for PokeBench alone). The
benchmark automatically materializes the separately pinned corpus under ignored
`.local/replay/v4-corpus/`. `benchmarks/derived-corpus.json` pins its identity and the
274 OU / 286 National Dex scenarios paired with all three same-format player rosters:
822 OU / 858 National Dex matchups, including their source team.

The existing runner copies pre-V4 revision `882705307c3600ba8ccdb8d3c65a21cda8bed069`
and the current source into separate content-addressed runtime directories. It checks
installed lockfile dependency versions and numeric-engine runtime pins, builds each
snapshot, and attempts the identical corpus twice per runtime with networking denied
and separate empty workspaces. Raw inputs and attempts stay local; the counts, runtime
identities, exact gain fractions and limitations appear in ignored
`reports/v4-corpus.json` and `reports/pokebench.json`.

The original scenarios still lack battle history. [ADR 0004](../adr/0004-author-controlled-corpus-benchmarks.md)
adds separate authored controlled definitions using calculator defaults and independent
`@smogon/calc` built-in Gen 9 expectations. `benchmarks/controlled-corpus.json` pins
those definitions, oracle version/commit, installed bytes and expected outcomes.
Normal verification checks that pin before executing damage through each runtime's
existing MCP tool. To deliberately regenerate the authored pin after reviewing a
policy or oracle change, run `node scripts/pokebench-cli.mjs --author-controlled`.

Each local worker retains full compressed tool evidence, including partial exact
prefixes, and an identity manifest. PokeBench reports passed, failed and unresolved
matchups separately. Unsupported transitions and exhausted budgets stay unresolved;
oracle mismatches fail their matchups. Positive controlled gains must also pass
the scoped release and immutable snapshot admission gate in [ADR 0005](../adr/0005-admit-verified-release-snapshots.md).

After an adapter change, build and run `node --import ./test/offline.mjs
scripts/refresh-event-evidence.mjs --write` to recheck the existing independent literal
mechanics cases before refreshing their evidence hashes. Then run `npm run verify`
to validate public tools, gateway parity and PokeBench. This command does not author
new expected results or certify additional corpus states.

The first real MCP check happens after connecting your client: see
[connect a client](connect.md) and ask for `search_knowledge` with
`{"kind":"pokemon","query":"Pikachu"}`.

### Run a verified release snapshot

`npm run verify` writes `reports/release.json` with per-format readiness, certified
scopes, partial coverage, unresolved reasons, source denominators and evidence pins.
It admits a snapshot only after the independent review, compatibility checks and
differential comparison with the prior verified snapshot pass. The original 560
incomplete scenarios remain incomplete even when verified Gen 9 scopes are ready.

Use `npm run start:verified` to start the latest admitted runtime. Use
`npm run start:verified -- <snapshot-id>` to select a specific prior admitted runtime.
The launcher checks archived bytes and denies network access. Configure the MCP
client to run this command in the checkout when it needs verified release selection.
`npm start` continues to run the current developer build. Its engine status describes
claim evidence and does not replace the scoped release receipt.

For the first release, preserve a completed paired mechanics report and its local
results, then run `node --import ./test/offline.mjs scripts/release-certification.mjs
--anchor <report.json> <paired-results.json>`. This checks the frozen corpus and raw
captures, reruns all Gen 9 literal cases and archives the prior runtime with its
dependencies. The anchor keeps `releaseReady: false`. Later candidate updates compare
against the latest admitted snapshot. Unverified candidates leave that runtime usable.

An independent reviewer records the exact reviewed input hashes and verdict in
`benchmarks/release-review.json`. Any change to those inputs closes the release gate
until the reviewer checks the new bytes. Detailed team data and raw captures remain
local under `.local/releases/`; keep that directory to reproduce old evaluations.

## Upgrade

```sh
git pull --ff-only
npm ci
npm run build
```

Then restart your MCP client (or reload its MCP servers). Your `POKE_LAB_ROOT` folder
and its private `challenge.md` are untouched. If the client cached old tool
definitions, fully quit and reopen it.

Back up `.poke-lab/` before upgrading a future state-schema version. No legacy team
data is migrated automatically. A missing knowledge index or reviewed threat profile
is reported as unavailable, not replaced with a different format.

## Layout on the client machine

Only `dist/server.js` is launched, but it imports the compiled files in `dist/` and
the pinned package installed by `npm ci`. Do not copy `dist/server.js` alone to another
folder. Keep `node_modules/` and `dist/` in the checkout. Local `challenge.md`,
archives, transcripts, and editor configuration are ignored by Git; see
[.gitignore](../../.gitignore).
