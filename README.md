# poke-lab-brain

**The zero-hallucination Pokémon teambuilding brain for AI agents.**

Most "AI teambuilders" guess EV spreads, invent illegal movesets, and pretend a matchup is winning with zero math behind it. `poke-lab-brain` gives your AI agent **14 deterministic tools** (exact Gen 9 damage math, Speed tiers, EV benchmarks, legality checks, and controlled slot swaps) plus **8 competitive teambuilding skills**—so when it says a move OHKOs or a swap fixes a weakness, it actually proves it.

---

## What It Looks Like in Practice

**You:** *"Keep my favorite Pokémon on this Balance team, find the weakest link, and tell me if swapping it for a better Speed-control slot actually helps."*

**Your AI Agent (powered by `poke-lab-brain`):**
1. Runs `validate_team` to verify legality under your ruleset (e.g., Gen 9 OU, or custom Level 44 Cobbleverse rules).
2. Calls `ablate` to isolate which slot contributes the least across the threatlist—without modifying your saved team.
3. Checks exact Speed tiers and survival thresholds with `speed`, `damage`, and `ev_benchmark`.
4. Tests one controlled replacement using `what_if` and `verify`, returning the **exact before/after math**—and marking anything unverified as `unknown` instead of making it up.

---

## Why Use This Over Showdown / Calc Alone?

Showdown's teambuilder and Damage Calculator are awesome when *you* are clicking dropdowns. `poke-lab-brain` is built for the gap those tools don't cover: **keeping an AI agent honest inside your chat workflow.**

* **Exact math, zero guesswork:** Damage rolls, Speed order, and minimum EV benchmarks are computed deterministically—never hallucinated in prose.
* **Safe "one swap at a time" lab:** `slots`, `ablate`, `what_if`, and `verify` let an agent test changes against a pinned baseline and roll back cleanly.
* **Works beyond Level 100 OU:** Built to handle custom formats, level caps (like Cobbleverse Level 44), and unique bans where copied Smogon spreads break.
* **Honest by default:** If a ruleset, matchup, or availability snapshot isn't covered, it tells you `unknown` instead of bluffing.

---

## Quick Start

### Requirements
* Node.js 24+
* Any MCP-compatible client (OpenCode, Claude Desktop, etc.)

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

*(Want offline Smogon sets/usage lookup? Build the local knowledge index once with `node dist/knowledge.js --input ...` — see [docs/guides/setup.md](docs/guides/setup.md).)*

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

* `philosophy` — Win conditions, progress, and controlled iteration
* `archetype` — Classify pace and diagnose conflicting roles
* `synergy-and-cores` — Partner selection, entry/exit routes, role compression
* `set-optimization` — Moves, items, abilities, and support costs
* `stat-benchmarks` — EV/IV/nature spreads for exact Speed, KO, and survival targets
* `hazard-planning` — Hazards, Boots removal, clearing, and entry budgets
* `threatlist-and-matchup-audit` — Auto-losses, Speed gaps, missing setup answers
* `gameplan-and-sequencing` — Leads, mid-game positioning, and closing a win condition

---

## Docs & Internals
Looking for the strict engineering contracts, state hashes, security limits, or V3 design notes? They live where they belong—out of the front page:
* **Architecture & Contracts:** `docs/architecture.md`
* **Research & Source Handling:** `docs/guides/research.md`
* **Local Knowledge Index & Snapshots:** `docs/guides/setup.md`
