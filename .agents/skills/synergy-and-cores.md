---
name: synergy-and-cores
description: Choose singles partners, repair overloaded cores, trace a member's entry and exit route, or judge type overlap and role compression. Not for one member's moves, item or ability choice.
---

# Synergy and cores

Call `status`; follow the [research workflow](../../docs/guides/research.md) for tool discovery and provenance.
Read `search_knowledge` with `kind: "ruleset"`. Start with the win condition and how many entries it needs. Use
[archetype](../../.agents/skills/archetype.md) if the pace is unclear. Check
forms with `search_knowledge` (`kind: "pokemon"`) and find candidate sets with `kind: "sets"` in the stated source
format. Keep historical examples distinct from current opponents and rules.

## Build from a pair

- **Offensive pair:** Name what switches into A. B must exploit that answer or help
  A wear it down faster than it recovers. Show how B gets in and what lasting gain
  survives a switch, recovery or revenge kill. Alternatively, use varied threats that
  demand different answers and show which trade opens a finish. If both invite free healing, change one.
- **Defensive pair:** Test both directions. Which attacks aimed at A can B take,
  and vice versa? Check likely coverage, status, chip and recovery over the required
  entries. Name who punishes the setup or healing each defender invites. A wall can
  support a breaker simply by taking the retaliation that forces it out.
- **Pivot chain:** Trace threat → pivot → likely opposing response → attacker → safe
  exit. A slow pivot must survive the hit; a fast pivot needs a receiver that can
  take it if the opponent stays in. Give frail or Choice-locked attackers a route
  back after scouting or a forced exit. Label any handoff that depends on prediction.
- **Type overlap:** Compare actual targets, secondary types and duties. Keep overlap
  that strains a shared check or backs up a vulnerable answer. Name the shared
  weakness or missing coverage the other slots must absorb for the team's lifetime.

For weather, terrain or screens, weigh beneficiaries and usable turns against setter,
item and slot costs, disruption and opposing benefits. Compare a smaller core and a
version without field support. Compare a niche partner to the
standard option in the same job. If no matchup gain justifies the extra support,
label the preference and its cost.

Discover `ablate` through `poke_module` (`list`, `describe`, `call`) for bounded
individual/pair contribution evidence, or `what_if` for explicit partner edits.
Interpret these against the intended route; diagnostic removals are not finished teams.

## Hand off field investment

Use [hazard planning](../../.agents/skills/hazard-planning.md) for the payoff, setter
action budget, targeted item loss, preservation and both-side entry costs. Pass the
core's required entries and overloaded duties rather than repeating that audit here.

## Finish the six

Return one line per slot: **primary job → support received → teammate enabled →
failure condition**. Count only duties the chosen set can afford in moves, item,
health and turns. Flag mutually exclusive jobs. If slot six cannot cover the gaps,
reopen the earlier pair. Summarize the win condition, speed control and hazard plan,
including compensation for omissions and any unverified interactions.

Run `validate_team` and `audit_team` with the revised `roster` and agreed scope. Add `scope.opponent` to `audit_team`
when an opposing roster is known. Keep unknown checks explicit; chart results cannot
prove safe entries or denial. Use [set optimization](../../.agents/skills/set-optimization.md)
for concrete choices and [stat benchmarks](../../.agents/skills/stat-benchmarks.md) for numerical targets.

Lesson notes (historical Pinkacross transcript reviews): [5, 9](../../docs/lessons/01-09.md),
[10–11](../../docs/lessons/10-18.md), [26](../../docs/lessons/19-27.md),
[28–29, 33](../../docs/lessons/28-36.md), [38, 42, 45](../../docs/lessons/37-45.md).
