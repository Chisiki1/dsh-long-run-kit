# dsh-long-run-kit

[![CI](https://github.com/Chisiki1/dsh-long-run-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/Chisiki1/dsh-long-run-kit/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/Chisiki1/dsh-long-run-kit)](LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-3c873a)](package.json)

**Framework-only kit for long, disciplined autonomous campaigns on [DeepSeek Harness](https://github.com/deepseek-ai) (DSH).**

Long runs fail in predictable ways: the agent declares success too early, forgets what it already tried, burns rounds on the same dead end, and leaves nothing reusable behind. This kit packages the machinery that makes long runs hold up:

- **A campaign controller** with one durable `RUNSTATE` per campaign, a single next-action evaluator, goal-round preflight, evidence and closure gates, critic verdicts, budget and round-clock accounting, and order/coverage invariants.
- **A self-improvement loop** that captures failures and corrections, distills reusable insights into on-demand skills, and curates them with a six-verb lifecycle.
- **Two-layer skill management** that keeps main skills small and routes operational detail into references that are loaded only when needed.
- **A brief-authoring skill** that turns a wish into a campaign contract with an adaptive depth floor, a population-based ideation loop, freshness rules and a closure critic.

It ships **no domain knowledge, no domain-specific skills, and no personal data**. Everything in the repository is generic machinery plus a small smoke example. Your knowledge stays in your own `~/.dsh/knowledge` ledger and your own skills directory.

> 日本語の概要は [README.ja.md](README.ja.md) を参照してください。

---

## What is in the box

| Component | Type | Purpose |
| --- | --- | --- |
| [`dsh-long-run-campaign`](bundles/dsh-long-run-campaign) | DSH bundle | Controller: RUNSTATE v3 contract, evaluator, preflight, closure/critic gates, budgets. |
| [`dsh-knowledge-distiller`](bundles/dsh-knowledge-distiller) | DSH bundle | `knowledge` tool, auto-capture inbox, six-verb lifecycle, ledger, `research-first`, Self-improve UI. |
| [`dsh-goal-max-tokens-recovery`](bundles/dsh-goal-max-tokens-recovery) | DSH bundle (recommended) | Re-arms an active goal once after a reasoning-only max-tokens turn. |
| [`long-run-campaign-brief`](skills/long-run-campaign-brief) | Skill | How to author a long-run brief: outcome, depth floor, ideation, freshness, critic, autonomy. |
| [`long-run-campaign`](bundles/dsh-long-run-campaign/skills/long-run-campaign.md) | Skill (bundle) | The agent-facing execution contract for a campaign. |
| [`long-run-goal-marker-binding`](skills/long-run-goal-marker-binding) | Skill | Bind `create_goal` to the campaign with the exact `[long-run:<campaignId>]` marker. |
| [`subagent-delegation-policy`](skills/subagent-delegation-policy) | Skill | When and how to delegate, provenance of critic artifacts, wait/parallel-plan rules. |
| [`knowledge-curation-integrity`](skills/knowledge-curation-integrity) | Skill | Six-verb curation integrity and two-layer catalog governance. |
| [`tools/`](tools) | Node scripts | Skill adoption, catalog audit, knowledge health, repository hygiene, test runner. |
| [`examples/`](examples) | Briefs | A smoke campaign and two generic starter briefs. |

## Requirements

- **DeepSeek Harness `^0.3.0-rc.4`** — each bundle declares `engines.dsh`. Other DSH versions may work but are not verified; see [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).
- **Node.js 20+** for the bundled tests and tools.
- A DSH profile that exposes `plugin_manager` (Standard, PTC and Creator presets do), or the **Plugins** page for local installation.
- Goal tools (`create_goal` / `update_goal`), the `skill` tool, and `subagent` are used by the campaign contract.

## Quick start

The kit is distributed from this repository only (no npm package). Clone it somewhere outside your DSH workspace, then install the bundles and skills.

```sh
git clone https://github.com/Chisiki1/dsh-long-run-kit.git
cd dsh-long-run-kit
```

### 1. Install the bundles

Ask your DSH agent (or use the Plugins page → **Add plugin** → local directory) to install each bundle directory with `plugin_manager`:

```text
plugin_manager  action: install_bundle  target: <absolute path to dsh-long-run-kit>/bundles/dsh-long-run-campaign
plugin_manager  action: install_bundle  target: <absolute path to dsh-long-run-kit>/bundles/dsh-knowledge-distiller
plugin_manager  action: install_bundle  target: <absolute path to dsh-long-run-kit>/bundles/dsh-goal-max-tokens-recovery
```

The first two are the core loop. The recovery bundle is recommended for long runs. Installation activates each bundle; changes affect every session in the profile.

### 2. Copy the skills into your DSH skills directory

```sh
mkdir -p ~/.dsh/skills
cp -R skills/long-run-campaign-brief skills/long-run-goal-marker-binding \
      skills/subagent-delegation-policy skills/knowledge-curation-integrity \
      ~/.dsh/skills/
```

On Windows PowerShell, use `Copy-Item -Recurse` with `$env:USERPROFILE\.dsh\skills`. On a non-default setup, use `$DSH_HOME/skills` (and `$DSH_SKILLS_ROOT` if you override it).

### 3. Adopt the skills into the ledger and audit

```sh
node tools/adopt-skills.mjs
node tools/check-skill-catalog.mjs --installed
```

`adopt-skills` registers the installed skills and the bundle's `long-run-campaign` skill in the knowledge-distiller ledger with a version, current SHA-256 and change history. `check-skill-catalog --installed` verifies the installed files against that ledger. Run both after copying or editing skills.

### 4. Run the smoke campaign

Open a **new DSH session** in the same workspace, make sure the skill catalog shows `long-run-campaign` and `long-run-campaign-brief`, then send the block below as the first message. Replace `<KIT>` with the absolute path of your checkout.

```text
[long-run:smoke-check-001] ロングランして。

Read examples/smoke/BRIEF.md under <KIT> and run it as a long-run campaign.
```

The smoke brief is a deliberately small task designed to exercise the whole loop once:

`setup → goal round preflight → NEXT_ACTION → roundLog → knowledge action → closure → independent critic → DONE_READY`.

If the controller rejects the state, the error code names the missing field. See [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

### 5. Run your own campaign: the three-step loop

This is the normal workflow for every campaign. The full walkthrough — with copy-paste prompts and a review checklist — is in **[docs/USAGE.md](docs/USAGE.md)** (日本語: [docs/ja/USAGE.md](docs/ja/USAGE.md)).

1. **Draft the brief with the brief-authoring skill.** In any DSH session, ask the agent to load `long-run-campaign-brief` and draft a brief for your goal (give the goal, deliverables and constraints; answer its clarifying questions). The result starts with `[long-run:<campaign-id>]` and contains an acceptance bar, an honest fallback, deliverables and the critic protocol.
2. **Open a new session** in the same workspace. This is recommended: it keeps the setup turn separate from the drafting conversation and makes preflight attach reliably.
3. **Paste the brief as the first message.** The agent runs the setup turn (goal + RUNSTATE), ends it, and DSH starts the goal rounds. Let it run, answer approval requests, and review the deliverables and the independent critic verdict at closure.

Never hand-edit a live RUNSTATE during a campaign except through the controller's documented transitions.

## How a campaign runs

1. **Brief** — the user writes an outcome-shaped request with an honest fallback, an adaptive depth floor, and an acceptance bar. `long-run-campaign-brief` is the authoring guide.
2. **Setup turn** — the agent loads `long-run-campaign`, creates the goal whose objective contains `[long-run:<campaignId>]`, writes a schemaVersion 3 RUNSTATE with the returned goal id and round clock, seeds skill bindings, and ends the turn. No research or tests happen in setup.
3. **Goal rounds** — DSH continues the goal. Each round begins with controller preflight (`NEXT_ACTION: …`), does real work, appends a `roundLog` entry with evidence, reflection and a knowledge action, and updates the RUNSTATE.
4. **Closure** — a candidate must clear the acceptance bar with evidence; a bounded negative is only acceptable after the frontier is closed. An independent critic reviews the current round's evidence and artifacts.
5. **Terminal state** — `update_goal complete` is accepted only when the canonical evaluator returns `DONE_READY`. Exhaustion requires an independent `complete` verdict and is recorded as `EXHAUSTED`, never as `DONE`.
6. **Learning** — reusable lessons are captured, distilled into skills, and curated. Main skills stay thin; detail goes to references.

The full contract is in [`bundles/dsh-long-run-campaign/skills/long-run-campaign.md`](bundles/dsh-long-run-campaign/skills/long-run-campaign.md) (37 order invariants included). Implementation notes are in [`bundles/dsh-long-run-campaign/docs/DETAIL.md`](bundles/dsh-long-run-campaign/docs/DETAIL.md).

## Repository layout

```text
dsh-long-run-kit/
├── bundles/                 DSH bundles (install with plugin_manager)
│   ├── dsh-long-run-campaign/
│   ├── dsh-knowledge-distiller/
│   └── dsh-goal-max-tokens-recovery/
├── skills/                  User skills (copy to ~/.dsh/skills)
│   ├── long-run-campaign-brief/
│   ├── long-run-goal-marker-binding/
│   ├── subagent-delegation-policy/
│   └── knowledge-curation-integrity/
├── tools/                   Node scripts: adopt, audit, health, hygiene, tests
├── examples/                Smoke campaign and starter briefs
├── docs/                    Usage, install, architecture, skill layers, compatibility, troubleshooting
│   └── ja/                  Japanese documentation
├── .github/                 CI, issue and PR templates
├── CHANGELOG.md
├── CONTRIBUTING.md
├── CODE_OF_CONDUCT.md
├── SECURITY.md
└── LICENSE
```

## Documentation

| Document | Contents |
| --- | --- |
| [docs/USAGE.md](docs/USAGE.md) | **Start here after installing:** the end-to-end campaign walkthrough — draft the brief, start in a new session, review the result. |
| [docs/INSTALL.md](docs/INSTALL.md) | Detailed installation, verification, upgrade and removal. |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Components, contracts, data flow and design boundaries. |
| [docs/SKILL-LAYERS.md](docs/SKILL-LAYERS.md) | The two-layer skill model, ledger contract and audit tools. |
| [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md) | Verified DSH versions, platform support and upgrade policy. |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Common failure codes and first checks. |
| [README.ja.md](README.ja.md) | 日本語の概要。 |
| [docs/ja/USAGE.md](docs/ja/USAGE.md) | 使い方ガイド（導入後の流れ：brief 作成 → 新セッションで開始 → 結果確認）。 |
| [docs/ja/](docs/ja) | 日本語ドキュメント（USAGE / INSTALL / ARCHITECTURE / SKILL-LAYERS / COMPATIBILITY / TROUBLESHOOTING）。 |

## Design principles

- **Framework only.** No bundled domain skills, no learned knowledge, no campaign data. Domain semantics live in each campaign's `domainAdapter` and in the user's own skills.
- **One evaluator, one state.** `evaluateCampaign` decides the next action; every gate reads the same state.
- **Evidence over assertion.** Progress, closure and completion are structured, content-bound and hash-checked.
- **Honest autonomy.** Internal novelty and pivot decisions are automatic; only genuine external blockers or exhaustion pause a goal.
- **Knowledge compounds, but stays small.** Six-verb curation plus main/reference routing keeps the catalog high-signal.
- **Fail closed.** Legacy schemas, corrupt ledgers and mismatched hashes are rejected rather than silently repaired.

## Testing and contributing

```sh
npm test                 # three bundle suites
node tools/check-skill-catalog.mjs
node tools/check-repo-hygiene.mjs
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the development workflow, and [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## License

[MIT](LICENSE) © dsh-long-run-kit contributors.
