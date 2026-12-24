---
name: threatlist-and-matchup-audit
description: Audit a human 6v6 singles team against a supplied opponent roster for potential auto-losses, Speed gaps and missing setup answers. Not for lead choice or battle sequencing.
---

# Threatlist and matchup audit

Call `status`; follow the [research workflow](../../docs/guides/research.md) for
capability, scope and source handling. Consume the registered audit engine's rows and
evidence rather than recreating its scanner. This skill judges the implications and
support costs; supplemental chart data is not a realistic threat audit by itself.

## Fix the scope

1. Read `search_knowledge` with `kind: "ruleset"`. Record the six sets, archetype,
   win condition, speed control and hazard plan. Run `validate_team` with `roster`
   and the agreed `scope`. Keep errors and unknowns; a source format is not legality.
2. **Default profiles:** run `audit_team` with `detail: "full"` and inspect all
   returned rows, not only the ranked summary. Without an explicit scope, retain
   separate OU and National Dex profiles. An unavailable profile or unsupported
   scenario is unknown, not exposed or covered. Record context and snapshot identities.
3. Use `search_knowledge` for attributed profile, set or usage context when needed;
   preserve source format, period/rating and missing fields. Research is not an
   evaluation input unless the pinned local profile actually contains it. An empty
   sample is no evidence of coverage; request the missing profile rather than
   rebuilding a threat scanner in prose.
4. **Supplied matchup:** use `scope.opponent` or a verified `scope.trainer` to replace
   default profiles. Keep partial rosters and unknown sets partial. Never assemble
   an opponent from usage ranks or infer bot policy. If both default and custom
   scopes are requested, run and report them separately.

## Interpret every returned row

Record **threat/set → entry opportunity → primary response → cost and failure case →
fallback → verdict**, linked to engine evidence. Explain which of these dependencies
is decisive; ask the engine for supported checks and leave other claims unknown:

1. **Entry:** Which teammate or move gives it a turn? Test the switch against coverage, then after hazards, status or item loss. Distinguish repeated entry from a one-time trade or revenge kill.
2. **Speed:** Compare invested Speed before and after relevant boosts, items and field effects. Check priority separately for activation, blocking, opposing priority and required chip. Flag a **Speed gap** where the plan needs to move first and cannot reliably do so.
3. **Setup:** Name the denial play, then grant one realistic setup turn. Who survives, disrupts, forces out or finishes the boosted threat? Explain the follow-up. Flag **missing setup answers** if no credible stop remains.
4. **Progress:** Against recovery and repeated switches, show how the hazard plan or breaker creates lasting progress toward the win condition. Retest with the busiest check weakened or a shared transformation spent. Flag a **potential auto-loss** if a plausible sweep or defensive lock leaves no playable line.

Use **covered** for a supported line at the required frequency, **conditional** for a specific dependency, **exposed** for no line, **unknown** for missing evidence. Chart tools establish neither safe switches nor outcomes. Use `speed`, `damage` and `ev_benchmark` via `poke_module` (`list`, `describe`, `call`) with complete cited inputs for supported exact Speed, damage and survival checks; leave unsupported benchmarks unknown. Discover `what_if` for explicit fixes and `verify` for full-evidence regression review, including rows outside the summary. Their metrics are not battle simulation or win rates.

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

Lead with potential auto-losses, Speed gaps and missing setup answers, in that order. For each report affected rows or “none found in scope,” listing unknowns separately. Propose the smallest fix, name its cost across other matchups and rerun validation and affected rows. Keep unresolved risks visible. Revisit [cores](../../.agents/skills/synergy-and-cores.md) for overloaded partners or [stat benchmarks](../../.agents/skills/stat-benchmarks.md) for numerical targets.

Lesson basis: Pinkacross [10–11](../../docs/lessons/10-18.md) (late audit and pacing), [23](../../docs/lessons/19-27.md) (post-boost answers), [34](../../docs/lessons/28-36.md) (defensive matchups and tradeoffs). Historical examples guide the checks, not current rankings.
