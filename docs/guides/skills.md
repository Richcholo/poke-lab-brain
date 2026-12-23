# Load the skills

The workflow instructions are Markdown skills, separate from the MCP server. Load
[team research](../../skills/team-research/SKILL.md) when composing or reviewing a
team, and [challenge management](../../skills/challenge-management/SKILL.md) when
editing restrictions. Team research routes to six focused building skills.

## Simplest method: point the agent at the checkout

Any agent that can read files can use the skills without client-specific setup. In
your team project instructions (or your first prompt), include the absolute path:

```text
Before building or reviewing a team, read
/abs/poke-lab-brain/skills/team-research/SKILL.md
and follow its links. Before changing restrictions, read
/abs/poke-lab-brain/skills/challenge-management/SKILL.md.
```

Keep the whole checkout in place: the files cite sibling `skills/`, `docs/lessons/`,
`docs/playlist-coverage.md`, and `examples/challenge.example.md` with relative paths.
This method also stays up to date after `git pull`.

## Client-discovered skills

Clients that automatically discover skills expect a `skills/<name>/SKILL.md` folder.
Because the skills link to `../../docs/` and `../../examples/`, copy the three sibling
trees so those relative links still resolve:

```sh
# Run from the poke-lab-brain checkout. Copy into a team project.
mkdir -p /abs/team/.agents
cp -R skills docs examples /abs/team/.agents/
```

PowerShell equivalent:

```powershell
New-Item -ItemType Directory -Force C:\teams\my-team\.agents
Copy-Item -Recurse skills,docs,examples C:\teams\my-team\.agents
```

That puts files at `.agents/skills/<name>/SKILL.md`, `.agents/docs/...`, and
`.agents/examples/...`; `../../docs/` from a skill resolves to `.agents/docs/`. For
machine-wide installation, use `~/.agents` instead of `/abs/team/.agents`.

Each client has its own skills parent folder. Put `skills/`, `docs/`, and `examples/`
inside that parent folder:

| Client | Project parent | User parent |
| --- | --- | --- |
| Codex, Gemini CLI, Copilot, Antigravity, Grok, OpenCode (`.agents` compatibility) | `.agents` | `~/.agents` |
| Claude Code | `.claude` | `~/.claude` |
| OpenCode | `.opencode` | `~/.config/opencode` |
| Copilot CLI personal skills | n/a | `~/.copilot` (or shared `~/.agents`) |
| Antigravity global skills | n/a | `~/.gemini/config` |
| Factory Droid | `.factory` | n/a |

Claude Code also accepts `.claude/skills`, Copilot accepts `.github/skills` or
`.claude/skills`, and Grok also reads `.cursor/skills`; use the same sibling-copy rule
for whichever parent you choose. Restart or start a new session after copying so the
client discovers the skills.

Do not copy only `SKILL.md` files. Their citations to `docs/` and `examples/` would
break, and updates would need a manual re-copy. After `git pull`, re-copy if you use
this method. If a client cannot discover `.agents` skills, use the explicit-path
method above.

## Skill names and use

| Skill | Use for |
| --- | --- |
| [Team research](../../skills/team-research/SKILL.md) | Entry workflow for composing or reviewing a team |
| [Challenge management](../../skills/challenge-management/SKILL.md) | Editing challenge rules; requires approval of the exact proposal |
| [Philosophy](../../skills/philosophy/SKILL.md) | Win condition, consistency, testing and revision |
| [Archetype](../../skills/archetype/SKILL.md) | Pace, defensive backbone and role mix |
| [Synergy and cores](../../skills/synergy-and-cores/SKILL.md) | Partners, pivot routes, role compression and hazard plan |
| [Set optimization](../../skills/set-optimization/SKILL.md) | Role-specific sets, shared mechanics and stat benchmarks |
| [Threatlist and matchup audit](../../skills/threatlist-and-matchup-audit/SKILL.md) | Metagame or supplied opponents, speed control and setup gaps |
| [Gameplan and sequencing](../../skills/gameplan-and-sequencing/SKILL.md) | Singles leads, switches, risk and endgame |

The server exposes no write tools. Saving a challenge still follows the human-approval
step in the [README](../../README.md#challenge-approval); installing skills does not
grant permission to save one.
