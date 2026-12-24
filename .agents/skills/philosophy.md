---
name: philosophy
description: Build or revise a human 6v6 singles team from favorites: establish a shared win condition, choose an attributed baseline and test one controlled revision without inventing results.
---

# Teambuilding philosophy

Call `status`; follow the [research workflow](../../docs/guides/research.md) for tool discovery and source handling.
Read `search_knowledge` with `kind: "ruleset"`. Separate hard constraints from preferences. Ask to resolve conflicting requirements before building. Establish whether the goal is learning, competitive performance or supporting a favorite.

1. **State the win condition.** Complete this sentence: “We force ___ to respond, make lasting progress by ___, then win through ___.” Name what stops that finish and how the team weakens it, exhausts its resources, or wins another way. Attrition can be the finish.
2. **Build around progress.** Choose partners that create entries or punish the opponent's best replies. Compare how many attempts the plan needs with how many the support can provide. Reconsider a defensive slot if it lets the opponent heal off damage a teammate traded its life to inflict.
3. **Check the structure.** Against fast offense, identify speed control and a response to setup. Against durable teams, explain what sticks after recovery. Give a hazard plan for both sides: what opposing switches cost and how key members keep entering. If a conventional role is absent, name the substitute and its cost. Revisit earlier picks when the sixth slot cannot cover the remaining jobs.
4. **Prefer consistency.** Assume the opponent knows the trick, switches differently, or lacks the target. Compare what the slot still accomplishes with a reliable alternative. A situational sweeper can still provide dependable utility; a sole defensive answer that routinely fails needs backup. Keep unusual choices when their recurring value justifies the cost.

## Test and revise

For a concrete six, run `validate_team` and use `audit_team` with `roster` to flag structural gaps for review. Neither establishes safe switches or a winning matchup. Return the win condition, fallback, and the weakest assumption to test against human opponents.

In a new metagame, label hypotheses and credit a comparable baseline with its source format and date. Reassess utility as threats emerge. Compare games against varied opponents, including wins: separate structural gaps, failed support, piloting errors and uncertain outcomes. Count contributions beyond KOs. Preserve the baseline and test one change with a predicted benefit, cost and observable success criterion. Without games, return the test plan only.

Use `search_teams` in the agreed format for an attributed baseline. Discover `ablate`
for contribution diagnosis and `verify` for a proposed change through `poke_module` (`list`, `describe`, `call`) when
available; its measured scope is not a battle win rate. Finish a construction or
iteration request with the plan and test criterion; keep identified gaps as open
questions. For a separate pace classification, hand off to
[archetype](../../.agents/skills/archetype.md); for a dedicated matchup review or
final-team approval, hand the gaps to
[threatlist and matchup audit](../../.agents/skills/threatlist-and-matchup-audit.md).

Source: Pinkacross, historical singles transcript reviews, lessons [3](../../docs/lessons/01-09.md), [11](../../docs/lessons/10-18.md), [25](../../docs/lessons/19-27.md), [30](../../docs/lessons/28-36.md), and [39](../../docs/lessons/37-45.md).
