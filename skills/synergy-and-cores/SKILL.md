---
name: synergy-and-cores
description: Build or repair human 6v6 singles cores, pivot chains, type overlap, hazard stacking, Sticky Web, removal denial, and own-side hazard control.
---

# Synergy and cores

Read `search_knowledge` with `kind: "ruleset"`. Start with the win condition and how many entries it needs. Use
[archetype](../archetype/SKILL.md) if the pace is unclear. Check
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

## Hazard plan

1. **Payoff:** Identify the beneficiary, relevant opposing entrants and the interaction
   that changes. Stack Stealth Rock and Spikes for useful chip; use Sticky Web for
   speed control against named targets. Show how the attacker enters and converts
   the gain before recovery or removal. Skip layers that buy less than attacking now.
2. **Setup:** Name the setter's entry, available turns and what can stop it. For a
   sustained stack, explain repeat access, recovery and pressure on removers. For a
   disposable lead, protect the investment or give a line after removal. Recheck
   whether the setter still has enough health and turns for later defensive duties.
3. **Preservation:** Test each relevant remover separately. For Rapid Spin, can the
   spinblocker enter, survive coverage and block the move? Ghost typing alone proves
   no Defog denial. Verify a separate way to stop Defog, or explain how a teammate
   pressures its user, punishes the clear or resets hazards. Distinguish deterrence
   from guaranteed denial. Count any shared resource spent and the partner's other job.
4. **Item loss:** Name whose Heavy-Duty Boots must go, who can absorb Knock Off
   instead, and which partner pressures that absorber. Another user drawing the same
   harmless sacrifice adds little. Check that your own absorber remains useful itemless.
5. **Own side:** Budget entries, recovery and item loss for every essential switch-in.
   Account for status hazards separately. Show how removal gets in and acts through
   denial, or which setup turns prevention denies. For clearing or swapping, verify
   what remains on both sides. If relying on tolerance or Boots, state the cost when
   hazards stick or protection is lost. Give a fallback if prevention fails.
6. **Web:** Cover bypasses and priority with backup speed control or defensive answers.
   Against slow teams or widespread bypass, attack or use utility when Web gains
   nothing. Against reflection or swapping, verify a contingency, save the setter
   for later or skip setup. Test what happens if the opponent chooses another line.

## Finish the six

Return one line per slot: **primary job → support received → teammate enabled →
failure condition**. Count only duties the chosen set can afford in moves, item,
health and turns. Flag mutually exclusive jobs. If slot six cannot cover the gaps,
reopen the earlier pair. Summarize the win condition, speed control and hazard plan,
including compensation for omissions and any unverified interactions.

Run `validate_team` and `audit_team` with the revised `roster`. Add `opponent` to `audit_team`
when an opposing roster is known. Keep unknown checks explicit; chart results cannot
prove safe entries or denial. Use [set optimization](../set-optimization/SKILL.md)
for exact sets and benchmarks.

Lesson notes (historical Pinkacross transcript reviews): [5, 9](../../docs/lessons/01-09.md),
[10–11](../../docs/lessons/10-18.md), [26](../../docs/lessons/19-27.md),
[28–29, 33](../../docs/lessons/28-36.md), [38, 42, 45](../../docs/lessons/37-45.md).
