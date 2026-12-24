---
name: set-optimization
description: Choose one member's moves, item, ability and shared transformation for its team role; compare the utility and support costs of alternative sets. Not for partner choice, EV math or battle sequencing.
---

# Set optimization

## Define the job

Call `status` for available engines and snapshots; follow the [research workflow](../../docs/guides/research.md) for evidence and tool discovery.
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

## Verify and return

For a coverage-versus-main-attack claim, discover `damage` through `poke_module`
(`list`, `describe`, `call`) and compare complete supported inputs. For spread, Speed,
survival, KO and modifier verification, hand the chosen job and alternatives to
[stat benchmarks](../../.agents/skills/stat-benchmarks.md). Keep unsupported interactions
unverified rather than supplying a formula. Discover `what_if` for explicit set
alternatives, `optimize` only for an agreed metric/candidate pool, and `verify` for
full-evidence review. Compare scoped results without applying changes.

Return one concrete set with known fields, its job, benchmark results and tradeoffs.
Run `validate_team` on the full six with the agreed scope. Resolve `fail` findings and surface `unknown`
checks; partial EV/IV maps stay unresolved. A limited `pass` establishes neither
legality outside its verified scope nor every mechanic interaction. Use `audit_team`
with the same scope to inspect changed scenario rows, preserving unsupported cases;
its supplemental chart data alone establishes no safe switch.
For [battle sequencing](../../.agents/skills/gameplan-and-sequencing.md), pass entry conditions,
required chip and activation timing.

Lesson basis (historical ASR, exact mechanics unverified): [2, 7](../../docs/lessons/01-09.md),
[22, 24](../../docs/lessons/19-27.md), [36](../../docs/lessons/28-36.md),
[37, 44–45](../../docs/lessons/37-45.md).
