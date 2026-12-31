# Connect an MCP client

Any MCP stdio client can launch `poke-lab-brain` directly. There is no HTTP listener,
OAuth, API key, or remote server to host. The client starts `node` as a child process
and speaks MCP over stdin/stdout; diagnostics go to stderr.

## Universal stdio settings

Every client ultimately needs these settings:

| Setting | Value |
| --- | --- |
| Executable | Absolute path to `node`, not `node` from a GUI PATH |
| Argument | Absolute path to `dist/server.js` inside your checkout |
| Environment | `POKE_LAB_ROOT` = absolute path to an existing team folder |
| Tool profile | Optional `POKE_LAB_TOOL_PROFILE=full`; default `core` advertises six tools and discovers deeper tools through `poke_module` |
| Working directory | Ignored for workspace resolution; when `POKE_LAB_ROOT` is unset the package root is used |

Launch `node` directly. Do not use `npm start`, `npx`, or a shell wrapper that prints a
banner to stdout: stdout must carry MCP messages only. Paths with spaces are fine when
they are separate arguments (no extra quotes inside the string).

This JSON is the standard shape used by most clients (with the placeholders replaced):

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

To generate the same JSON with your real Node path and server path, run this from the
checkout and then replace `POKE_LAB_ROOT` with your team folder:

```sh
node -p "JSON.stringify({mcpServers:{'poke-lab-brain':{command:process.execPath,args:[require('node:path').resolve('dist/server.js')],env:{POKE_LAB_ROOT:process.cwd()}}}},null,2)"
```

A Windows result looks like this (the JSON escaping is done for you):

```json
{
  "mcpServers": {
    "poke-lab-brain": {
      "command": "C:\\Program Files\\nodejs\\node.exe",
      "args": ["C:\\tools\\poke-lab-brain\\dist\\server.js"],
      "env": {
        "POKE_LAB_ROOT": "C:\\teams\\my-team"
      }
    }
  }
}
```

If a client asks for a transport, choose **stdio** (not SSE or HTTP). If a client only
offers GUI fields, fill executable, arguments, and environment variables from the table
above; that is equivalent to the JSON. Some clients also accept `"type": "stdio"` in
the server object when their schema requires it.

## JSON clients using `mcpServers`

Use the standard JSON block above (add `"type": "stdio"` if the client requires it):

| Client | Where to put it |
| --- | --- |
| Claude Desktop | `%APPDATA%\Claude\claude_desktop_config.json` (Windows), `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS), `~/.config/Claude/claude_desktop_config.json` (Linux). Quit and reopen Claude after editing |
| Claude Code | `claude mcp add --transport stdio --scope user --env POKE_LAB_ROOT=/abs/team poke-lab-brain -- /abs/node /abs/poke-lab-brain/dist/server.js`. Project file is `.mcp.json`; check with `claude mcp list` |
| Cursor desktop | `~/.cursor/mcp.json` (user) or `.cursor/mcp.json` (project) |
| Cline | `~/.cline/data/settings/cline_mcp_settings.json` (or the path in `CLINE_MCP_SETTINGS_PATH`), or **Configure MCP Servers** in the extension |
| Kiro | `~/.kiro/settings/mcp.json` (user) or `.kiro/settings/mcp.json` (workspace) |
| Antigravity | `~/.gemini/config/mcp_config.json`, or `agy mcp add -t stdio -e POKE_LAB_ROOT=/abs/team poke-lab-brain -- /abs/node /abs/poke-lab-brain/dist/server.js` |
| Windsurf / Devin | Use **Open MCP config file** in Cascade. Cortex-managed file is `~/.config/devin/mcp_config.json` on Linux and `%APPDATA%\devin\mcp_config.json` on Windows; older stable Windsurf uses `~/.codeium/windsurf/mcp_config.json`. Devin Local also reads project `.devin/mcp_config.json` (local override `.devin/mcp_config.local.json`) |
| Roo Code | `.roo/mcp.json` in the project; global servers are configured through the Roo UI |
| Pi | `pi mcp add poke-lab-brain --env POKE_LAB_ROOT=/abs/team -- /abs/node /abs/poke-lab-brain/dist/server.js`; user file `~/.pi/agent/mcp.json`, project file `.pi/mcp.json`; check with `pi mcp list` |
| AnythingLLM | **MCP Servers** settings UI, or `anythingllm_mcp_servers.json` in the storage `plugins` directory |
| Jan | **Settings → MCP Servers**: server name, command, arguments, environment variables |
| Warp | **Settings → Agents → MCP servers → + Add**, which accepts the standard JSON. Warp also reads `~/.warp/.mcp.json` or `.warp/.mcp.json` |
| LM Studio / Augment | GUI “Add MCP server” forms or “Import from JSON” accept the standard JSON; these clients expose manual/import fields rather than a documented shared file |
| LibreChat | Server-side `librechat.yaml` under `mcpServers` with a stdio entry; see [LibreChat MCP server config](https://www.librechat.ai/docs/configuration/librechat_yaml/object_structure/mcp_servers) for the full schema |

Claude Code also supports project scope: run the command without `--scope user` inside
the project, or place the standard JSON in `.mcp.json`. In every case restart or reload
the client after changing a config file.

## GitHub Copilot and VS Code

VS Code has two different MCP config formats depending on which harness reads the file.

The editor-managed local harness reads `.vscode/mcp.json` with top-level `servers`
(this format is deprecated for removal in February 2027):

```json
{
  "servers": {
    "poke-lab-brain": {
      "type": "stdio",
      "command": "/abs/node",
      "args": ["/abs/poke-lab-brain/dist/server.js"],
      "env": {
        "POKE_LAB_ROOT": "/abs/team"
      }
    }
  }
}
```

The newer native GitHub Copilot harness uses top-level `mcpServers` with
`"type": "stdio"` in `$COPILOT_HOME/mcp-config.json` (usually
`~/.copilot/mcp-config.json`) or in a workspace `.mcp.json`:

```json
{
  "mcpServers": {
    "poke-lab-brain": {
      "type": "stdio",
      "command": "/abs/node",
      "args": ["/abs/poke-lab-brain/dist/server.js"],
      "env": {
        "POKE_LAB_ROOT": "/abs/team"
      }
    }
  }
}
```

Copilot CLI manages its own server list and is the shortest setup:

```sh
copilot mcp add poke-lab-brain --env POKE_LAB_ROOT=/abs/team -- /abs/node /abs/poke-lab-brain/dist/server.js
copilot mcp list
```

Its config lives at `~/.copilot/mcp-config.json` and uses `"type": "local"` entries.
Start a new Copilot session after adding a server.

## OpenCode

OpenCode uses its own V2 schema: `mcp.servers.<name>` with `command` as an **array**
and environment under `environment`. Put it in `opencode.json` at the project root or
in the global OpenCode config:

```json
{
  "mcp": {
    "servers": {
      "poke-lab-brain": {
        "type": "local",
        "command": ["/abs/node", "/abs/poke-lab-brain/dist/server.js"],
        "environment": {
          "POKE_LAB_ROOT": "/abs/team"
        }
      }
    }
  }
}
```

The CLI writes that schema for you:

```sh
opencode mcp add poke-lab-brain --env POKE_LAB_ROOT=/abs/team -- /abs/node /abs/poke-lab-brain/dist/server.js
opencode mcp list
```

Run `opencode mcp list` inside the trusted project directory that owns a local
`opencode.json`; an untrusted directory can hide project-local MCP configuration. The
server should report `connected`.

## Codex (CLI, desktop app, and IDE extension)

Codex reads `~/.codex/config.toml`. Use TOML, not JSON:

```toml
[mcp_servers.poke-lab-brain]
command = "/abs/node"
args = ["/abs/poke-lab-brain/dist/server.js"]

[mcp_servers.poke-lab-brain.env]
POKE_LAB_ROOT = "/abs/team"
```

Or use the CLI:

```sh
codex mcp add poke-lab-brain --env POKE_LAB_ROOT=/abs/team -- /abs/node /abs/poke-lab-brain/dist/server.js
codex mcp list
```

On Windows, TOML single-quoted literal strings (`command = 'C:\Program Files\nodejs\node.exe'`)
avoid doubling backslashes.

## Gemini CLI

Gemini CLI reads `~/.gemini/settings.json` (user) or `.gemini/settings.json` (project)
with the standard `mcpServers` JSON. It also has a CLI:

```sh
gemini mcp add -s user -e POKE_LAB_ROOT=/abs/team poke-lab-brain /abs/node /abs/poke-lab-brain/dist/server.js
```

Without `-s user`, the command writes project scope. Use `/mcp` in a session to inspect
server status.

## JetBrains AI Assistant

Open **Settings | Tools | AI Assistant | MCP**, choose **Add**, and paste the standard
`mcpServers` JSON from above. If the dialog has no environment-variable field, the server
uses the package root containing `dist/server.js`; configure `POKE_LAB_ROOT` in a client
that supports environment variables to select a separate team folder.
Choose project or global scope as appropriate.

## Factory Droid

Droid reads `~/.factory/mcp.json` (user) or `.factory/mcp.json` (project). Its schema
uses `mcpServers` with `"type": "stdio"`:

```json
{
  "mcpServers": {
    "poke-lab-brain": {
      "type": "stdio",
      "command": "/abs/node",
      "args": ["/abs/poke-lab-brain/dist/server.js"],
      "env": {
        "POKE_LAB_ROOT": "/abs/team"
      }
    }
  }
}
```

Or add it from the CLI:

```sh
droid mcp add poke-lab-brain "/abs/node /abs/poke-lab-brain/dist/server.js" --env POKE_LAB_ROOT=/abs/team
droid mcp list
```

## Amp

Amp uses a namespaced key in `~/.config/amp/settings.json` or `.amp/settings.json`:

```json
{
  "amp.mcpServers": {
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

## Kilo

Kilo reads `~/.config/kilo/kilo.json`, `./kilo.json`, or `.kilo/kilo.json`. Its `mcp`
map uses local entries with a command array and `environment` map:

```json
{
  "mcp": {
    "poke-lab-brain": {
      "type": "local",
      "command": ["/abs/node", "/abs/poke-lab-brain/dist/server.js"],
      "environment": {
        "POKE_LAB_ROOT": "/abs/team"
      }
    }
  }
}
```

Check with `kilo mcp list`.

## Grok

Grok's terminal UI uses `~/.grok/config.toml`:

```toml
[mcp_servers.poke-lab-brain]
command = "/abs/node"
args = ["/abs/poke-lab-brain/dist/server.js"]
env = { POKE_LAB_ROOT = "/abs/team" }
```

Or add it with `grok mcp add poke-lab-brain -- /abs/node /abs/poke-lab-brain/dist/server.js`
and use `.cursor/mcp.json` or `~/.cursor/mcp.json` with the standard JSON for the Grok
desktop app.

## Mistral Vibe

Vibe uses `~/.vibe/config.toml` or `.vibe/config.toml`:

```toml
[[mcp_servers]]
name = "poke-lab-brain"
transport = "stdio"
command = "/abs/node"
args = ["/abs/poke-lab-brain/dist/server.js"]
env = { POKE_LAB_ROOT = "/abs/team" }
```

Or use the CLI:

```sh
vibe mcp add poke-lab-brain --transport stdio --command /abs/node --arg /abs/poke-lab-brain/dist/server.js --env POKE_LAB_ROOT=/abs/team
```

Inspect connected servers with `/mcp` inside a session.

## Continue

Continue reads YAML drop-ins from `.continue/mcpServers/` (JSON drop-ins are also
accepted). Save this as `.continue/mcpServers/poke-lab-brain.yaml`:

```yaml
name: poke-lab-brain
version: 0.0.1
schema: v1
mcpServers:
  - name: poke-lab-brain
    type: stdio
    command: /abs/node
    args:
      - /abs/poke-lab-brain/dist/server.js
    env:
      POKE_LAB_ROOT: /abs/team
```

## Hermes

Hermes reads `~/.hermes/config.yaml`:

```yaml
mcp_servers:
  poke-lab-brain:
    command: /abs/node
    args:
      - /abs/poke-lab-brain/dist/server.js
    env:
      POKE_LAB_ROOT: /abs/team
```

Or add and test it from the CLI:

```sh
hermes mcp add poke-lab-brain --command /abs/node --args /abs/poke-lab-brain/dist/server.js --env POKE_LAB_ROOT=/abs/team
hermes mcp test poke-lab-brain
```

## Crush

Use the CLI (note that `--env` takes two tokens):

```sh
crush mcp add poke-lab-brain --type stdio --command /abs/node --args /abs/poke-lab-brain/dist/server.js --env POKE_LAB_ROOT /abs/team
```

Crush can also read a legacy JSON config with a top-level `mcp` entry using `command`,
`args`, and `env`; newer releases prefer `crushrc`. Add the server from the CLI if you
are unsure which format your installed version uses.

## OpenClaw

```sh
openclaw mcp add poke-lab-brain --command /abs/node --arg /abs/poke-lab-brain/dist/server.js --env POKE_LAB_ROOT=/abs/team
openclaw mcp probe poke-lab-brain
```

## Goose

In `goose configure`, choose **Add Extension → Command-line Extension**. Use
`poke-lab-brain` as the name, `/abs/node /abs/poke-lab-brain/dist/server.js` as the
full command, and set the environment variable `POKE_LAB_ROOT=/abs/team`.

## Clients that only support HTTP

Open WebUI accepts Streamable HTTP MCP servers only; it cannot launch this stdio
server directly. You would need a separate stdio-to-Streamable-HTTP gateway such as
`mcpo` in front of it. For local use, prefer a client that natively launches stdio
servers. Clients without documented MCP support can still use the skills by pointing
the agent at the Markdown files, as described in [load the skills](skills.md).

## First tool call and troubleshooting

After connecting, the client's MCP/tool list should show the six
[core tools](../../README.md#14-deterministic-mcp-tools). Call `status` with `{}` for capabilities, then
invoke `search_knowledge` with:

```json
{"kind": "pokemon", "query": "Pikachu"}
```

It reads the pinned local dex and does not need the network. Next call
`search_knowledge` with `{"kind":"ruleset"}` to inspect the active challenge/profile.
For live usage research, use `{"kind":"usage","format":"gen9ou"}`, or follow
[team research](research.md).
Set `POKE_LAB_TOOL_PROFILE` in the server environment to `core` (default) or `full`.
Core advertises six tools and calls registered deeper tools through `poke_module`.
Full also advertises `damage`, `speed`, `ev_benchmark`, `slots`, `ablate`, `what_if`,
`optimize`, and `verify` directly, with identical contracts and behavior. Use
`poke_module` to list, describe, and call registered tools; old tool names are errors.

Common problems:

- **Server fails to start / `ENOENT`**: use the absolute Node executable. GUI clients
  often do not inherit your shell PATH. Confirm `dist/server.js` exists by running
  `npm run build` in the checkout.
- **Server starts but tools are missing**: restart the client or reload MCP servers.
  For project-scoped configs (OpenCode, VS Code workspaces, Pi project files), open
  the trusted project folder that contains the config.
- **Challenge not found or wrong profile**: set `POKE_LAB_ROOT` to the existing team
  folder, not the checkout or `dist/`. A malformed `challenge.md` returns `unknown`,
  never the default pass.
- **Paths with spaces or Windows backslashes**: keep each path as one array element;
  in JSON use `C:/...` or doubled `C:\\...`. In TOML use single-quoted literal strings.
- **Research returns `unavailable`**: check outbound HTTPS. If your network requires
  an HTTP proxy or custom trusted CA, explicitly forward your organization's Node
  proxy/CA variables in the client's `env` map; never disable certificate
  verification.
- **Client never sees a response**: do not launch through `npm start`, a shell that
  prints a banner, or logging that writes to stdout. Stdout is reserved for MCP.
