# Load the eight skills

The MCP server owns calculation, validation and scanning. These version-controlled
skills own strategic judgment. [Team research](research.md) and
[challenge approval](challenge.md) are shared workflows, not additional skills.

## OpenCode V2 discovery

Open the checkout as the working directory. The canonical skill bodies live in
`.agents/skills/<id>.md`, a project compatibility source supported by
[OpenCode V2](https://opencode.ai/docs/skills). Flat Markdown files at that source's
root are directly discoverable; the filename determines the ID. There are no copies,
symlinks, generated catalogs or repository-local OpenCode configuration to maintain.
OpenCode reloads skills on save; `/reload` forces discovery if needed.

Keep the checkout intact: links from `.agents/skills/` reach `../../docs/` and the
other skill files. Do not copy isolated skill files into a different directory.
For another working directory, add the checkout's absolute `.agents/skills` path to
the documented `skills` array in your own OpenCode config. Keep machine-specific
paths and credentials outside version control. Agents without skill discovery can
read the linked file directly.

| Skill ID | Decision |
| --- | --- |
| [philosophy](../../.agents/skills/philosophy.md) | Build/revise from favorites: win condition, consistency and one-change testing |
| [archetype](../../.agents/skills/archetype.md) | Classify an existing team: pace, renewable defense and role budget |
| [synergy-and-cores](../../.agents/skills/synergy-and-cores.md) | Partners, pivots and role compression |
| [set-optimization](../../.agents/skills/set-optimization.md) | One member's moves, ability, item and shared-resource tradeoffs |
| [stat-benchmarks](../../.agents/skills/stat-benchmarks.md) | Named numerical outcomes and allocation costs |
| [hazard-planning](../../.agents/skills/hazard-planning.md) | Field investment, preservation and entry budgets |
| [threatlist-and-matchup-audit](../../.agents/skills/threatlist-and-matchup-audit.md) | Supplied-roster audit: responses, bottlenecks and scope |
| [gameplan-and-sequencing](../../.agents/skills/gameplan-and-sequencing.md) | Finished-team piloting: leads, positioning, risk and commit timing |

Descriptions make all eight model-invokable. Load only the skill needed for the
current decision; a handoff is not an instruction to preload all eight. Discovery
does not grant write approval or make tool limitations disappear.

## Checks and live evidence

Run `node --test test/skills.test.mjs test/routing.test.mjs` for artifact/link checks
and deterministic routing-grader fixtures. These are offline checks, not observed
model routing. The [routing protocol](../skill-scenarios.md#isolated-live-routing)
defines eight unnamed prompts, required observations and the separate **8/8 live
target**. No live result is claimed until fresh sessions run under an explicitly
pinned model and recorded core-profile configuration.
