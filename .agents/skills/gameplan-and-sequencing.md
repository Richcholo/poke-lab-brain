---
name: gameplan-and-sequencing
description: Pilot a finished human 6v6 singles team in battle with fixed sets: lead selection, first actions, mid-game positioning, switching, or sequencing a win condition. Not for team building or threat audits.
---

# Gameplan and sequencing

Call `status`; follow the [research workflow](../../docs/guides/research.md) for
evidence handling. Require preview, revealed state, health, field and resources;
missing battle state remains a labeled branch rather than an invented reveal.

Keep the six and their sets fixed. Use `search_knowledge` (`kind: "ruleset"`) and `validate_team` (`roster`, agreed `scope`);
flag failures and unresolved checks. With both rosters, use `audit_team`
(`roster`, `scope` with supplied `opponent`); otherwise keep the agreed profile scope and label
opposing openings as scenarios. Type charts and fixed move types cannot establish
damage, turn order, safe switches, or wins. Separate reveals from reads.

Return three short sections using the team's actual members and moves:

1. **Lead matrix** — Give a default and one or two preview-based alternatives.

   | Opposing opening | Our lead and first action | What it gains | Punishing reply and fallback |
   |---|---|---|---|

2. **Win condition path** — Name the closer or attrition plan and its main blocker.
   Trace opening pressure → mid-game positioning to draw in and weaken the blocker
   → observable cue to commit. State when the hazard plan warrants setting or clearing
   over attacking, what speed control to preserve, and the backup if the blocker stays healthy.

3. **Switching plan** — For each pivotal threat, give the expected move → recipient
   → next action that regains pressure. Account for entry damage and repeated hits.
   Distinguish a direct switch from a pivot that absorbs the hit or entry after a KO.
   If a double switch would bring in the breaker, weigh that gain against the cost
   if the opponent stays in. Prefer the safer line when it still advances the win
   condition; name the reveal or dwindling opportunity that justifies taking the risk.

For another boost or layer, name the extra outcome it buys before support expires
and compare acting now against the strongest plausible reply. For numerical risk,
state the entire event sequence, retries and dependencies; delegate supported exact
checks to the registered calculators through `poke_module` (`list`, `describe`,
`call`). Keep unsupported probabilities unresolved, and human reads separate from
random events and team win rates. A sandbox compares declared states, not opponent
policy. Hand set changes to [set optimization](../../.agents/skills/set-optimization.md)
and missing response coverage to
[threatlist and matchup audit](../../.agents/skills/threatlist-and-matchup-audit.md).

Source: Pinkacross [entry routes, lesson 9](../../docs/lessons/01-09.md),
[setup responses, 23](../../docs/lessons/19-27.md) and [probability, 37](../../docs/lessons/37-45.md).
