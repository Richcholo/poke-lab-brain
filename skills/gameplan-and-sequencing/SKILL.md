---
name: gameplan-and-sequencing
description: Pilot a finished team in human 6v6 singles. Use for lead selection, mid-game positioning, switching decisions, or sequencing a win condition.
---

# Gameplan and sequencing

Keep the six and their sets fixed. Use `search_knowledge` (`kind: "ruleset"`) and `validate_team` (`roster`);
flag failures and unresolved checks. With both rosters, use `audit_team`
(`roster`, `opponent`); otherwise supply only `roster` and label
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
state the entire event sequence and retries. Multiply independent chances or use
conditional probabilities, add disjoint paths and use the complement for at least
one success. Keep human reads separate from random events and team win rates.

Source: Pinkacross [entry routes, lesson 9](../../docs/lessons/01-09.md),
[setup responses, 23](../../docs/lessons/19-27.md) and [probability, 37](../../docs/lessons/37-45.md).
