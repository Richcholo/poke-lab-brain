# Source verification and attribution

Verified during implementation on 2026-12-23 (local date; acquisition timestamps use UTC).
These checks establish endpoint suitability, not an official Smogon API or blanket
permission to republish copyrighted content.

| Source | Verified coverage / suitability | Terms and attribution |
| --- | --- | --- |
| [`@pkmn/dex`](https://www.npmjs.com/package/@pkmn/dex/v/0.11.3) | Pinned species/forms, stats, abilities, items, moves, type chart, and asynchronous learnsets; no full legality validator | MIT package; derives from Pokémon Showdown, MIT; see notices below |
| [`@smogon/calc`](https://www.npmjs.com/package/@smogon/calc/v/0.12.0) | Pinned Gen 9 damage and Speed calculations with exact rolls, KO chances, field/status/item/ability modifiers; not a simulator or legality validator | MIT package from Smogon damage-calc contributors; see notices below |
| [`@pkmn/data`](https://www.npmjs.com/package/@pkmn/data/v/0.11.3) | Pinned adapter exposing pkmn species/move data to the calculator; paired with `@pkmn/dex` | MIT package from pkmn contributors; see notices below |
| [`@pkmn/sim`](https://www.npmjs.com/package/@pkmn/sim/v/0.11.3) | Pinned Showdown-derived format definitions and team validator; no live tier refresh | MIT extraction of Showdown simulator/validator code from pkmn contributors; see notices below |
| [`/sets/FORMAT.json`](https://data.pkmn.cc/sets/gen9nationaldex.json) | Named source templates; alternatives can be arrays even for EVs/items/moves. Values may be elided. No guarantee all slash combinations are valid | Sets/analyses are © Smogon and contributors; fetched on demand with attribution, not bundled or licensed as our code |
| [`/teams/FORMAT.json`](https://data.pkmn.cc/teams/gen9nationaldex.json) | Curated sample-team data; six-member source rosters; names/authors can be inaccurate, defaults elided. References identify this source/index, not original posts | Smogon/contributor source material via pkmn; preserve source fields, including happiness/Hidden Power type, rather than inventing defaults |
| [Smogon monthly stats](https://www.smogon.com/stats/) | Monthly `FORMAT-RATING.txt` tables; rank, species, usage percent, raw count. Live 2026-11 National Dex table verified | Aggregate statistics described as public domain by pkmn; attribute Smogon statistics project |
| [Pinkacross: Teambuilding Guides](https://www.youtube.com/playlist?list=PL57P8Xu1wTD2I15pQyEEuHNNejvuRAex-) | Reviewed all 45 local machine transcripts and removed them after approval. The [coverage ledger](playlist-coverage.md) retains timestamped lessons, citations, exclusions and uncertainties. | Creator attribution and links with original lesson summaries only; raw transcripts/audio are not redistributed. No access-control circumvention |

Replay-source feasibility was checked separately on 2027-01-02.
[FullLifeGames ReplayScouter](https://fulllifegames.com/Tools/ReplayScouter/#/replayScouter?format=gen9ou)
returned public game links for `gen9ou` and `gen9nationaldex`. A bounded, unweighted
sample of 37 public replay JSON files was captured locally, 10 OU and 27 National Dex.
The ignored `.local/replay/replay-scouter/selection.json` records the exact selection.
Its `manifest.json` records each URL, acquisition time, byte count, SHA-256 identity,
and unresolved status. Raw logs and extracted observations remain local.

These logs provide observed event histories, not complete calculation inputs.
Every captured log uses HP Percentage Mod and omits the original complete sets.
ReplayScouter combines observations across games; its team export can list more than
four moves for one member. Neither that export nor absent replay fields establish
the source sets, hidden state, pinned runtime, or independent literal expectations.
The approved sparse-stat interpretations in ADR 0003 do not establish hidden replay
spreads. No captured replay has an established correspondence to a frozen corpus
matchup. The original 560 scenarios and derived 1,680 matchups retain their identities
and unresolved results. Replays can guide additional fixtures after explicit inputs,
bounded histories, and independent expectations are established. Replay agreement
alone cannot satisfy ADR 0002 or ADR 0003.

[ADR 0004](adr/0004-author-controlled-corpus-benchmarks.md) defines a separate authored
controlled benchmark. Its oracle uses `smogon/damage-calc` 0.12.0, commit
`d7a69cf40616057ef40faf7623df7a628e58b535`, with its built-in Gen 9 data. The pin
includes archive integrity, installed bytes and oracle implementation identity.
Expected outcomes are generated without candidate or simulator imports or outputs.
Calculator arithmetic lineage is shared. Unsupported state transitions remain unknown.
This controlled evidence does not recover source histories or alter replay conclusions.

Playlist review uses locally generated `Systran/faster-whisper-small.en` ASR,
`faster-whisper` 1.2.1, CPU int8. Machine text is fallible: review does not establish
visual coverage, exact names, or independent mechanics verification. Timestamp ranges
are approximate. The playlist is historical competitive advice, not a source for current
format legality or proof that a team wins. Verify concrete mechanics using the pinned
tools and retain format/date context for competitive recommendations.

Primary documentation:

- [pkmn source/API disclaimer and data rights](https://github.com/pkmn/smogon/blob/main/README.md)
- [Canonical API](https://github.com/pkmn/smogon/blob/main/API.md)
- [Set representation and combination limitations](https://github.com/pkmn/smogon/blob/main/data/sets/index.md)
- [Team schema, field elision, and attribution limitations](https://github.com/pkmn/smogon/blob/main/data/teams/index.md)
- [Smogon credits and copyright notice](https://www.smogon.com/credits)
- [Showdown license](https://github.com/smogon/pokemon-showdown/blob/master/LICENSE)
- [pkmn/smogon code license](https://github.com/pkmn/smogon/blob/main/LICENSE) — code MIT does **not** license Smogon set/analysis content.

No general forum crawler, unsupported Smogon API promise, or bundled copyrighted set corpus
is introduced. Local on-demand use with attribution is the intended scope; redistribution
of source content requires the relevant rights-holder's permission. These sources can
change or disappear, in which case the server reports an availability gap.

The canonical pkmn domain currently returns 301 redirects to
`https://pkmn.github.io/smogon/data/sets/FORMAT.json` and the corresponding teams path.
Live verification established those exact targets. The server always requests canonical
URLs first, permits only their matching mirror path, records canonical provenance, and
refuses any second/other redirect. Do not replace this with unrestricted redirect following.

## MIT notices for mechanics and calculation dependencies

Copyright (c) 2020-2026 pkmn contributors — [pkmn/ps license](https://github.com/pkmn/ps/blob/main/LICENSE).
Copyright (c) 2011-2026 Guangcong Luo and other contributors, http://pokemonshowdown.com/
@smogon/calc contributors — [smogon/damage-calc license](https://github.com/smogon/damage-calc/blob/master/LICENSE).

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
