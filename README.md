<div align="center">

# poke-lab-brain

**The zero-hallucination Pokémon teambuilding brain for AI agents.**

![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933?style=flat-square&logo=node.js&logoColor=white)
![MCP Compatible](https://img.shields.io/badge/MCP-Compatible-6E56CF?style=flat-square)
![Deterministic Tools](https://img.shields.io/badge/Tools-14%20Deterministic-0EA5E9?style=flat-square)
![Built-in Skills](https://img.shields.io/badge/Skills-8%20Competitive-F59E0B?style=flat-square)
![Gen 9 Math](https://img.shields.io/badge/Gen%209-Exact%20Math-EF4444?style=flat-square)

[What It Looks Like](#what-it-looks-like-in-practice) |
[Why Use This](#why-use-this-over-showdown--calc-alone) |
[Quick Start](#quick-start) |
[What's Inside](#whats-inside) |
[Docs & Internals](#docs--internals)

</div>

Most "AI teambuilders" guess EV spreads, invent illegal movesets, and pretend a matchup is winning with zero math behind it. `poke-lab-brain` gives your AI agent **14 deterministic tools** (exact Gen 9 damage math, Speed tiers, EV benchmarks, legality checks, and controlled slot swaps) plus **8 competitive teambuilding skills**—so when it says a move OHKOs or a swap fixes a weakness, it actually proves it.

---

## What It Looks Like in Practice

> **You:** *"Keep my favorite Pokémon on this Balance team, find the weakest link, and tell me if swapping it for a better Speed-control slot actually helps."*

**Your AI Agent (powered by `poke-lab-brain`):**
1. Runs `validate_team` to verify legality under your ruleset (e.g., Gen 9 OU or custom format rules).
2. Calls `ablate` to isolate which slot contributes the least across the threatlist—without modifying your saved team.
3. Checks exact Speed tiers and survival thresholds with `speed`, `damage`, and `ev_benchmark`.
4. Tests one controlled replacement using `what_if` and `verify`, returning the **exact before/after math**—and marking anything unverified as `unknown` instead of making it up.

```text
Your Prompt
   │
   ▼
[1] validate_team                 ── Verify ruleset legality
   │
   ▼
[2] ablate                        ── Isolate weakest link safely
   │
   ▼
[3] speed / damage / ev_benchmark ── Check Speed tiers & thresholds
   │
   ▼
[4] what_if & verify              ── Test 1 controlled swap
   │
   ├── Verified ──► Exact before/after math
   └── Missing  ──► Marked as unknown
```

---

## Why Use This Over Showdown / Calc Alone?

Showdown's teambuilder and Damage Calculator are awesome when *you* are clicking dropdowns. `poke-lab-brain` is built for the gap those tools don't cover: **keeping an AI agent honest inside your chat workflow.**

- **Exact math, zero guesswork:** Damage rolls, Speed order, and minimum EV benchmarks are computed deterministically—never hallucinated in prose.
- **Safe "one swap at a time" lab:** `slots`, `ablate`, `what_if`, and `verify` let an agent test changes against a pinned baseline and roll back cleanly.
- **Works beyond standard OU:** Built to handle custom formats, level caps, and unique bans where copied Smogon spreads break.
- **Honest by default:** If a ruleset, matchup, or availability snapshot isn't covered, it tells you `unknown` instead of bluffing.

---

## Quick Start

### Requirements
- Node.js 24+
- Any MCP-compatible client (OpenCode, Claude Desktop, etc.)

### Install & Build
```bash
git clone <your-repo-url>
cd poke-lab-brain
npm ci
npm run build
```

### Connect to Your MCP Client
Add `poke-lab-brain` to your MCP config:
```json
{
  "mcpServers": {
    "poke-lab-brain": {
      "command": "node",
      "args": ["/absolute/path/to/poke-lab-brain/dist/index.js"]
    }
  }
}
```
Restart your client, then ask your agent to run `status` to confirm the connection.

> [!TIP]
> See the [install guide](docs/guides/install.md#install-the-approved-local-threat-profiles) to build the local knowledge index from the pinned threat profiles.

---

## What's Inside

### 14 Deterministic MCP Tools

| Category | Tools |
| :--- | :--- |
| **Status & Research** | `status`, `search_knowledge`, `search_teams`, `poke_module` |
| **Checks & Audits** | `validate_team`, `audit_team` |
| **Exact Math** | `damage`, `speed`, `ev_benchmark` |
| **Safe Team Lab** | `slots`, `ablate`, `what_if`, `optimize`, `verify` |

### 8 Built-In Teambuilding Skills

Served both from `.agents/skills/*.md` and over MCP as `skill://<name>` resources and prompts:

- `philosophy` — Win conditions, progress, and controlled iteration
- `archetype` — Classify pace and diagnose conflicting roles
- `synergy-and-cores` — Partner selection, entry/exit routes, role compression
- `set-optimization` — Moves, items, abilities, and support costs
- `stat-benchmarks` — EV/IV/nature spreads for exact Speed, KO, and survival targets
- `hazard-planning` — Hazards, Boots removal, clearing, and entry budgets
- `threatlist-and-matchup-audit` — Auto-losses, Speed gaps, missing setup answers
- `gameplan-and-sequencing` — Leads, mid-game positioning, and closing a win condition

---

## Docs & Internals

Looking for the strict engineering contracts, state hashes, security limits, or V3 design notes? They live where they belong—out of the front page:

- **Architecture & Contracts:** `docs/architecture.md`
- **Research & Source Handling:** `docs/guides/research.md`
- [Local knowledge index and snapshots](docs/guides/install.md#install-the-approved-local-threat-profiles)
