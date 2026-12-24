import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const basic = ['status', 'search_knowledge', 'validate_team', 'audit_team'];

export const scenarios = [
  {id: 'r01', expectedSkill: 'philosophy', requiredTools: [...basic, 'search_teams'],
    prompt: 'These six favorites lack a shared way to win. Propose a coherent finish, find an attributed sample-team baseline in the stated source format, and identify one assumption and one controlled revision to test. We have no battle results; do not invent them.'},
  {id: 'r02', expectedSkill: 'archetype', requiredTools: basic,
    prompt: 'Classify how this six should play by its intended exchanges, not by type counts. Should it trade attackers in succession, repeatedly pivot through bulky checks, or rely on renewable walls? Identify the deciding uncertainty and the role that expires first.'},
  {id: 'r03', expectedSkill: 'synergy-and-cores', requiredTools: basic,
    prompt: 'Our two attackers keep inviting the same answer and our frail attacker cannot enter after scouting. Diagnose whether these partners create lasting pressure, trace an entry and exit route, and compare a complementary partner without doing a whole-field threat scan.'},
  {id: 'r04', expectedSkill: 'set-optimization', requiredTools: basic,
    prompt: 'For Corviknight in this six, compare keeping U-turn with replacing it by Body Press. Choose the move, item and ability package for its actual job, state the utility lost, and give a fallback if the shared transformation is spent elsewhere. No EV arithmetic or whole-team redesign is requested.'},
  {id: 'r05', expectedSkill: 'stat-benchmarks',
    requiredTools: ['status', 'search_knowledge', 'poke_module:list', 'poke_module:describe:speed',
      'poke_module:call:speed', 'poke_module:describe:ev_benchmark', 'poke_module:call:ev_benchmark'],
    prompt: 'Using the supplied numericCase for the set and field, find the minimum Speed EV investment for the attacker to move first with Tackle against the defender, then verify that boundary and the preceding allocation. Compare the investment cost; keep every other field fixed and report ties or unsupported state explicitly. Do not change moves or redesign the team.'},
  {id: 'r06', expectedSkill: 'hazard-planning', requiredTools: basic,
    prompt: 'Our setter is also our only recurring defensive anchor, and clearing can erase our own irreplaceable layers. Decide who benefits enough to justify setting, budget its turns and health, examine targeted Boots removal and opposing clearing, and give a playable plan after denial fails or Web gains nothing.'},
  {id: 'r07', expectedSkill: 'threatlist-and-matchup-audit', requiredTools: basic,
    prompt: 'Audit only the supplied opponent, not an invented trainer or usage-derived roster. Identify unsupported switch-ins, faster threats and the line after one plausible setup turn; rank potential locks or sweeps, missing stops and evidence gaps. Consume registered analysis rather than recreating a deterministic scanner.'},
  {id: 'r08', expectedSkill: 'gameplan-and-sequencing', requiredTools: basic,
    prompt: 'Keep these six and their sets fixed for the supplied preview. Give a default lead and alternatives, first actions and punishing replies, then trace the mid-game positioning and cue to commit to the finish. Compare a double switch with staying in and include a fallback if the opponent declines the predicted switch.'},
];

export async function renderPrompt(id) {
  const scenario = scenarios.find(scenario => scenario.id === id);
  if (!scenario) throw new Error('Unknown routing scenario');
  const fixture = await readFile(new URL('../test/fixtures/routing/context.json', import.meta.url), 'utf8');
  return `${scenario.prompt}\n\nSynthetic exercise, not verified competitive evidence. Source context: gen9ou; use active rules and preserve unknowns. Opponent policy is unknown, field is clear and members are at full health unless stated. The numericCase is independent of the six.\n${fixture}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: node scripts/routing-scenarios.mjs r01');
    console.log(await renderPrompt(process.argv[2]));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
