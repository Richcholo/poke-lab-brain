---
name: threatlist-and-matchup-audit
description: Audit human 6v6 singles matchups before finalizing a team or against a supplied roster. Flag potential auto-losses, Speed gaps and missing setup answers.
---

# Threatlist and matchup audit

## Fix the scope

1. Read `search_knowledge` with `kind: "ruleset"`. Record the six sets, archetype, win condition, speed control and hazard plan. Run `validate_team` and `audit_team` with `roster`. Preserve errors and unknowns. Source formats do not enforce legality. For a supplied opponent alone, skip to step 4.
2. **Default: standard metagame threats.** Ask for the source format if unspecified. Never silently substitute OU for unrestricted play or missing data. Use an explicitly supplied format-specific threatlist in source order, otherwise call `search_knowledge` with `kind: "usage"`, `format`, `limit: 20` (maximum), and requested month/rating (defaults: previous UTC month, 0). Audit every returned rank. Record format, effective period/rating, URL, retrieval time, snapshot and cache warnings. Report unavailable evidence and ask for a source instead of treating an empty result as coverage.
3. Use `search_knowledge` with `kind: "sets"`, `species` and the same `format`. Keep distinct sets and slash alternatives separate. Check the sample for fast attackers, physical and special breakers, setup sweepers, hazard pressure and defensive cores. Add the first documented example per missing category from the agreed source or mark the category untested. Usage is a sample, not a complete threatlist.
4. **Custom matchup only when explicitly supplied:** audit the given opponent or trainer roster (including RCT) in slot order with `audit_team` using `roster` and `opponent` (up to six each). Keep missing slots and sets unknown. Never assemble an opponent from usage ranks or assume bot behavior. Report this matchup separately if both scopes were requested.

## Run every row

Record **threat/set → entry opportunity → primary response → cost and failure case → fallback → verdict**. Test in this order:

1. **Entry:** Which teammate or move gives it a turn? Test the switch against coverage, then after hazards, status or item loss. Distinguish repeated entry from a one-time trade or revenge kill.
2. **Speed:** Compare invested Speed before and after relevant boosts, items and field effects. Check priority separately for activation, blocking, opposing priority and required chip. Flag a **Speed gap** where the plan needs to move first and cannot reliably do so.
3. **Setup:** Name the denial play, then grant one realistic setup turn. Who survives, disrupts, forces out or finishes the boosted threat? Explain the follow-up. Flag **missing setup answers** if no credible stop remains.
4. **Progress:** Against recovery and repeated switches, show how the hazard plan or breaker creates lasting progress toward the win condition. Retest with the busiest check weakened or a shared transformation spent. Flag a **potential auto-loss** if a plausible sweep or defensive lock leaves no playable line.

Use **covered** for a supported line at the required frequency, **conditional** for a specific dependency, **exposed** for no line, **unknown** for missing evidence. Chart tools establish neither safe switches nor outcomes. Use `speed`, `damage` and `ev_benchmark` via `poke_module` (or directly in the full profile) with complete cited inputs for supported exact Speed, damage and survival checks; leave unsupported benchmarks unknown. MCP supplies no battle simulation or win rates.

## Utility audit

Apply the same verdicts to each function below. Name the responsible set or the
compensating line and its cost. These historical prompts impose no type quotas.

- Speed control; priority (including ties and order within a bracket).
- Hazard setting; own-side control; Toxic Spikes handling; other status handling.
  Poison resistance alone does not establish status protection.
- Relevant resistances; Steel utility; Ground immunity; Electric immunity. Verify
  actual attacks and pivot denial separately from chart results and temporary effects.
- Common offensive and defensive threats; pivot access; useful item removal;
  item-loss tolerance; contact punishment.
- Immediate power; supported breaking core; physical and special options. Check
  whether concentrated pressure can overload a shared answer instead.

## Before finalizing

Against unusual strategies, identify the shared setup requirement and prefer disruption
that breaks several such plans while remaining useful in common matchups.

Lead with potential auto-losses, Speed gaps and missing setup answers, in that order. For each report affected rows or “none found in scope,” listing unknowns separately. Propose the smallest fix, name its cost across other matchups and rerun validation and affected rows. Keep unresolved risks visible. Revisit [cores](../synergy-and-cores/SKILL.md) for overloaded partners or [sets](../set-optimization/SKILL.md) for benchmarks.

Lesson basis: Pinkacross [10–11](../../docs/lessons/10-18.md) (late audit and pacing), [23](../../docs/lessons/19-27.md) (post-boost answers), [34](../../docs/lessons/28-36.md) (defensive matchups and tradeoffs). Historical examples guide the checks, not current rankings.
