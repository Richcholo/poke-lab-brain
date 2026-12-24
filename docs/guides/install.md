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
- Without `POKE_LAB_ROOT`, the server uses the client process's working directory,
  which is often the client's install folder. Set the variable explicitly.
- The folder may be empty. An invalid or malformed `challenge.md` is reported as
  unknown rather than silently using defaults.

Slot mutations and explicit verified promotion persist under `.poke-lab/` in this
folder. Reads and scratch comparisons create no state. The offline index builder
writes a separate knowledge database; the server opens that index read-only.
Challenge approval remains a separate CLI step described in the
[README](../../README.md#challenge-approval).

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
node scripts/pokebench.mjs --replay --v1-root /abs/isolated-v1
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
current baseline is an interim partial record produced from a dirty tree (recorded in
`benchmarks/v1-v2.json`); a clean-tree final rerun is still a release blocker.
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
preserved, and other omitted fields stay missing. All 560 scenarios remain unknown rather
than acquiring further defaults. Request a summary for both formats or select one format
for full detail under the 2 MB response limit.

The first real MCP check happens after connecting your client: see
[connect a client](connect.md) and ask for `search_knowledge` with
`{"kind":"pokemon","query":"Pikachu"}`.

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
