---
name: stat-benchmarks
description: Verify a named Speed, survival, KO or repeat-entry target; compare EV, IV and nature allocations and the opportunity cost of a copied spread. Not for moves, items or team redesign.
---

# Stat benchmarks

## Pin the outcome

Before any calculator call, call `status` and read `search_knowledge` (`kind: "ruleset"`), even when the prompt supplies the set and field. Require the actual
level, concrete sets, all EVs/IVs, nature, ability, item, health, status, gender,
relevant boosts and field. Verify identities with `kind: "pokemon"`; a set source
needs its format, date and snapshot. A historical spread is a hypothesis, not a
current target. Ask only for outcome-relevant missing state or compare labeled cases.

State **target → required frequency → baseline → smallest useful alternative**:

- **Speed:** Name the opponent, move order needed, boosts, priority and tie tolerance.
  A slow pivot may need to move last; a recovery user may need to move first.
- **Survival:** Name the incoming move, prior chip and required number of hits or
  entries. Include the follow-up priority hit when that is the actual job.
- **KO:** Name the defender, starting health, move and required hits. Separate
  achievable support chip from an assumed free layer; damage on hit is not accuracy.
- **Repeated use:** Keep a breakpoint only if it buys a useful action after the
  specified entries, recoil and recovery. Avoid blanket odd-HP or boosted-stat rules.

## Delegate the calculation

Use `poke_module` with `action: "list"`, then `action: "describe"` for the exact
registered `name`, then `action: "call"` with complete `args`:

- `speed` for final Speed, priority and supported move order.
- `damage` for rolls, supported entry costs and conditional KO fractions.
- `ev_benchmark` for minimum investment in one stat for the named target.

Read engine snapshots, exclusions, `calc_breakdown.unresolved` and limitations.
Use registered `what_if` comparisons for complete alternative allocations when
available; its metrics cover only its declared scope. Keep unsupported stages,
activation order and rounding unresolved; formulas belong to the engine, not this
skill. An external verification needs a compatible version, source and full inputs.

Compare complete allocations rather than maximizing an item-boosted stat. Recheck
linked targets after changing a nature, item or shared mechanic. Report what power,
bulk, Speed or team duty is sacrificed. Numeric precision earns its cost only when
the difference changes a relevant outcome.

Return **met / missed / unverified** per target with reproducible inputs and result
references. Use `validate_team` on a revised six; preserve unknowns and never fill
missing IVs to force a pass. Hand move/item decisions to
[set optimization](../../.agents/skills/set-optimization.md), entry support to
[hazard planning](../../.agents/skills/hazard-planning.md), and commit timing to
[gameplan and sequencing](../../.agents/skills/gameplan-and-sequencing.md).

Lesson basis (historical ASR; exact mechanics and visuals unverified):
[2](../../docs/lessons/01-09.md), [24](../../docs/lessons/19-27.md),
[36](../../docs/lessons/28-36.md), [44](../../docs/lessons/37-45.md).
