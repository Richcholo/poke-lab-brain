---
name: archetype
description: Classify an existing human 6v6 singles team’s playstyle, or diagnose roles that conflict with its pace and win condition. Not for initial team building or battle sequencing.
---

# Archetype

Call `status` and read `search_knowledge` (`kind: "ruleset"`). Require actual sets,
entry/recovery evidence and the intended exchanges; follow the
[research workflow](../../docs/guides/research.md) for provenance and tool discovery.

Describe how the six create an opening, make progress that survives the opponent’s response, and close. Judge the intended exchanges of the actual sets. A forced sacrifice in one battle or a support choice like weather, screens or Webs cannot settle the label.

## Classify by the default plan

**Lesson basis:** [27](../../docs/lessons/19-27.md) groups teams into endurance, a broad middle and sequential trades. [1](../../docs/lessons/01-09.md), [12](../../docs/lessons/10-18.md), [28–29](../../docs/lessons/28-36.md) and [38](../../docs/lessons/37-45.md) connect entry needs, support lifespan and hazard investment to pace.

**Working synthesis:** Use the first matching branch below. The six boundaries and typical win condition counts are planning heuristics. Count distinct ways to close; several attackers feeding the same cleaner can support one route. Roles can share a slot.

1. **Does the team plan to spend successive attackers to open the next attempt?** Yes → Hyper Offense.
2. **Can the defensive core repeatedly recover and reset against the intended threats throughout a long game?** If no, ask how attackers get back in. Planned cycles through complementary bulky checks → Bulky Offense. Brief emergency switches while attacks force the next opening → Offense.
3. **With a renewable core, when does the team need proactive attacks?** Repeated breaking throughout the game → Balance. Only a protected closer after prolonged attrition → Semi-Stall. Attrition itself finishes the game → Stall.

If evidence is missing, name the deciding uncertainty. For a requested style, flag missing functions as gaps even if another label fits the current six.

## Check the role budget

| Style | Required roles, backbone and pace | Typical win conditions | Hazard plan and removal priority | Common failure |
| --- | --- | --- | --- | --- |
| Hyper Offense | An opener enables successive threats; boosts or priority supply speed control. Trades replace defensive cycling. | Several potential sweepers; each attempt spends an opposing answer. | Front-load useful hazards and punish clearing. Removal is low priority unless entry damage ruins setup. | A free recovery turn erases a sacrifice. |
| Offense | An immediate breaker forces switches for a fast cleaner. A temporary check buys a turn; a revenge killer restores pressure. | One or two fast finishes after early damage. | Set chip that puts targets in range. Clear only when it buys a needed re-entry. | The opponent survives the first push and the emergency check is spent. |
| Bulky Offense | Bulky checks pivot a breaker in several times; preserve speed control for cleanup. Finish before those checks wear down. | One or two finishes built on repeated attacks. | Force chip on shared answers. Prioritize removal when switching costs a planned attack. | The setter also takes every hit and expires before the last pivot. |
| Balance | Recovering walls and a pivot repeatedly deliver a breaker; retain speed control to interrupt sweeps. Alternate pressure and recovery. | A repeatable breaking route plus a fallback through chip or cleanup. | Reset hazards and maintain repeatable removal or equivalent entry protection. | The core survives but gives every opposing wall free recovery. |
| Semi-Stall | Recovering walls and setup denial contain threats until a reserved closer can commit. | One dedicated finish after attrition removes its checks. | Sustain chip and prioritize reliable clearing to preserve both walls and closer. | The closer must absorb hits early and loses its winning window. |
| Stall | Renewable physical and special answers, status management and setup denial outlast opposing resources. | Attrition via residual damage or resource exhaustion; zero required offensive closers. | Protect repeated entries first, including after item loss; rebuild chip when safe. | One overloaded wall runs out of recovery or invites unchecked setup. |

Return the label, decisive exchange, six role assignments, win condition, speed control (or how faster threats are contained), and hazard plan. If removal is omitted, name the compensation and what breaks it. Test the plan against a human who declines the expected trade or clears hazards; identify the first role that fails.

Run `validate_team` and `audit_team` on a concrete six; keep chart evidence distinct
from demonstrated renewable defense. Hand missing partners to
[synergy and cores](../../.agents/skills/synergy-and-cores.md), field budgets to
[hazard planning](../../.agents/skills/hazard-planning.md), and test goals to
[philosophy](../../.agents/skills/philosophy.md).
