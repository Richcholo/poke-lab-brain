---
name: set-optimization
description: Build or revise a human 6v6 singles set, including EVs, IVs, nature, item, ability, moves, Tera, Speed tiers, survival and KO benchmarks.
---

# Set optimization

## Define the job

Read `search_knowledge` with `kind: "ruleset"` for active restrictions, preferences and unresolved mechanics.
Identify the win condition, pace, partners and opposing sets that matter. State how the
member fits the speed control and hazard plan, how often it must enter, and what it
must accomplish on those turns.

Check form, base stats, abilities and learnset evidence with `search_knowledge` (`kind: "pokemon"`). For a
baseline, obtain an explicit source format before `search_knowledge` (`kind: "sets"`). Keep slash options
separate, retain source URL, format, retrieval time, snapshot and fallback warnings.
`search_knowledge` (`kind: "usage"`) can contextualize species frequency by format, month and rating; it does
not establish an opponent's spread. Treat historical sets as hypotheses.

## Choose one playable set

- Give each move a job against a likely human response. Explain which switch-in a
  coverage move punishes and what utility, recovery or setup it displaces. Compare
  repeatability, accuracy and the cost of a miss over the turns the set needs.
  Check output against the main attack; super-effective coverage alone proves no gain.
- Choose the ability and item together. Identify the activation, benefit, disruption
  and support cost. For a Choice lock, name a safe first click, how the opponent can
  scout it, who takes the reply and how the user re-enters. If repeated scouting
  neutralizes the breaker, give another route to progress. For a field or consumable
  item, show who creates the window and what the user achieves before it closes.
- Where allowed, settle essential Tera or other shared mechanics before emergency
  options. Compare the set before and after activation: which move or matchup improves,
  which defensive duty is lost, and who needs the same resource? Give a fallback if
  a teammate spends it. Flag incompatible demands and uncertain activation rules.

## Spend stats on named outcomes

Start with simple investment in the main stats. Depart from it for common interactions
or a decisive matchup. Compare nature, EV and IV alternatives at the actual level;
explain deliberate low IVs and check the cost to other moves or turn order. Preserve
missing inputs, including IVs and health, as unknowns or compare labeled cases.

| Goal | Compare the baseline with the smallest useful change |
| --- | --- |
| Speed tiers | Compare final Speed against the named target before and after relevant boosts, items and field effects. Check priority and ties. A slow pivot may need to move last; a defensive user may need to recover first. |
| Survival | Specify the incoming move, investment, prior chip and required turns, including priority after setup. HP helps both defenses; uneven stats can favor one defense. HP × defense is a rough comparison only. |
| Repeated use | Test final HP through actual hazard entries, recoil, Substitute, recovery and berry triggers with rounding. Keep a breakpoint if it buys a useful action; avoid blanket odd-HP rules. |
| KO | Name the defender, spread, starting health, move and required hits. Compare rolls with and without achievable chip. Separate damage on hit from the chance of landing the sequence. |

Fixed stat gains and percentage boosts reward different allocations. Compare complete
spreads before maximizing a boosted stat. For stacking claims, identify what changes
(stat, stage, move power or damage), prerequisites, exclusions, duration, order and
rounding. Check ordinary, qualifying and excluded cases. Recheck earlier benchmarks
after any linked change; state which power, bulk, Speed or team duty the gain costs.

## Verify and return

Use `speed` for final Speed and move order, `damage` for exact single-hit rolls and
conditional KO fractions, and `ev_benchmark` for minimum investment in one stat within
252/510 budgets. They are registered in `poke_module` (`describe`, then `call`) and
advertised directly in the `full` profile. Supply complete sets, level, health, status,
gender, field (`{}` for clear), and all EVs/IVs; results include inputs, modifiers and
engine snapshots. Check `calc_breakdown.unresolved` and limitations: only certified
stable-state move/ability/item subsets are exact, and unsupported or missing state
returns `unresolved` without numeric claims. For unsupported cases use a compatible
external calculator or verified reference and record URL/version and the inputs needed
to reproduce it. Mark each target **met**, **missed** or **unverified** with the result
or missing check. If evidence is missing, keep a supported baseline and specify the test.
Never invent precise spreads.

Return one concrete set with known fields, its job, benchmark results and tradeoffs.
Run `validate_team` on the full six. Resolve `fail` findings and surface `unknown`
checks; partial EV/IV maps stay unresolved. A limited `pass` establishes neither
official legality nor mechanic compatibility. `audit_team` with `roster` and optional
supplied `opponent` shows structural chart relationships only.
For [battle sequencing](../gameplan-and-sequencing/SKILL.md), pass entry conditions,
required chip and activation timing.

Lesson basis (historical ASR, exact mechanics unverified): [2, 7](../../docs/lessons/01-09.md),
[22, 24](../../docs/lessons/19-27.md), [36](../../docs/lessons/28-36.md),
[37, 44–45](../../docs/lessons/37-45.md).
