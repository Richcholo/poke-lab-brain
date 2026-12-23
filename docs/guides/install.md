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
