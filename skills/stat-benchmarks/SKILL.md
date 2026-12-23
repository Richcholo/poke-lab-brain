---
name: stat-benchmarks
description: Justify or revise singles EVs, natures, Speed targets, survival thresholds, or claimed damage-modifier combinations using explicit benchmark assumptions.
---

# Stat benchmarks

Own **set-level numerical requirements**, not team viability or invented calculations.
[Roles and synergy](../roles-synergy/SKILL.md) supplies the assigned job;
[reliable planning](../reliable-planning/SKILL.md) owns risk, testing, and which declared
gimmick users deserve priority. This MCP server is not a stat/damage/speed calculator.

## Freeze the question

1. Read `get_ruleset`; obtain the concrete candidate and relevant opponent set through
   [team research](../team-research/SKILL.md). Retain format, source, period, and snapshot.
   A copied historical spread without its purpose is a starting hypothesis only.
2. State the job and important outcome: act before/after a target, survive an attack or
   sequence, obtain useful damage, or retain enough health for another entry.
3. Record the actual level, form, nature, EVs, IVs, ability, item, moves, relevant boosts,
   health, field/status conditions, and declared transformations for both sides as needed.
   Distinguish explicit values from missing ones; do not silently assume level 100 or
   full health/IVs. Ask only for unknowns the claim depends on, or present labeled cases.

Complete this stage with a named target, intended outcome, assumptions, and reason the
interaction matters. Without an important target, prefer role-focused investment or
an attributed compatible baseline over unexplained precision.

## Choose the right check

| Benchmark | Required check | Reject this shortcut |
| --- | --- | --- |
| Speed | Compare resulting invested stats under relevant modifiers, boosts and action-order conditions; include whether moving later is desirable for a transition. | Base Speed alone, or an unboosted comparison for a post-setup job. |
| Survival | Specify incoming moves, opposing investment, health/chip sequence and desired reliability; use exact compatible calculations when available. | HP or one defense in isolation; a rough bulk product presented as a damage formula. |
| Repeated entries | Evaluate actual final HP against the intended hazard, recoil, recovery or activation sequence and rounding rules. | A blanket odd-HP/divisor rule without testing the sequence. |
| Offensive output | Compare the outcome against the relevant defender, including useful chip/roll assumptions and the cost of a miss. | Super-effective typing, power times accuracy, or a dramatic constructed maximum as a knockout guarantee. |
| Nature/EV allocation | Compare fully specified alternatives for the same target, then inspect the resources lost in other relevant jobs. | Automatically maximizing an item-boosted stat, or polishing unlikely cases at the expense of the main role. |

Bulk depends on HP and the relevant defense; HP can serve both sides, while unusually
uneven stats can favor defense investment. Additive investment and percentage effects
are different questions. Neither observation chooses the best spread without the job.

## Verify the calculation

Use a separately verified reference/calculator that supports the target rules and
mechanics. Record its URL/version, input sets, conditions, and result so another reviewer
can reproduce the claim. If unavailable or incompatible, return **unverified** with the
missing check; legal EV totals alone do not verify a benchmark.

For a modifier interaction, work through this checklist before claiming it stacks:

- Identify the affected quantity: base stat, invested stat, stat stage, move power,
  or another calculation stage. Similar-looking percentages need not act on the same one.
- Verify prerequisites, exclusions, duration and order, including floors/rounding.
  An earlier boost can be replaced by a later floor rather than compound with it.
- Compare the ordinary case, a qualifying case, and a relevant excluded/edge case.
  Exact Tera/item/ability factors require verification; ASR descriptions are not formulas.
- Check that the intended transformation is declared, available, and compatible with
  the user's role. Shared-resource allocation stays with reliable planning.

Keep calculator assumptions distinct from observed opposing sets. When spreads or health
are uncertain, retain the uncertainty or compare labeled cases; do not infer a universal
answer from the most favorable input. Bot/opponent decisions are not random damage rolls.

## Compare and return

Compare the baseline with the smallest purposeful change. Record both the benchmark
gained and the relevant power, speed, bulk, moveslot, item, or role cost. Recheck earlier
benchmarks after any linked nature/item/form change, not just the target that motivated it.

Return one row per important claim:

| Target and outcome | Candidate/assumptions | Verification reference/result | Cost elsewhere | Status |
| --- | --- | --- | --- | --- |
| Named interaction, not “optimized EVs” | Concrete values or explicitly unknown inputs | Reproducible result, or missing check | Specific displaced resource/job | Verified under stated assumptions / unverified / not met |

Run `validate_team` on the resulting roster through team research; a limited validation
pass is not proof of damage/speed, official legality, or competitive superiority.
Hand uncertain frequency/importance or proposed play tests to reliable planning. With
no numerical support, finish with a benchmark request/test plan rather than made-up EVs.

## Lesson basis

Pinkacross, historical advice distilled from retained ASR reviews:
[investment, bulk and thresholds, 00:00–19:34](https://www.youtube.com/watch?v=reJIwtQ_WX8&t=0s),
[purposeful precision, 00:27–13:21](https://www.youtube.com/watch?v=e--xQTnlYlY&t=27s),
[modifier quantities and bulk approximation, 00:00–13:21](https://www.youtube.com/watch?v=64HFTXd1Cac&t=0s),
[exclusions and calculation order, 02:48–09:19](https://www.youtube.com/watch?v=RdGvqIqjfCA&t=168s).
The [ledger](../../docs/playlist-coverage.md) preserves ASR, name, timing, visual and
mechanics gaps. No displayed spread, exact modifier factor, calculator demonstration,
current format recommendation, or audiovisual verification is supplied here.
