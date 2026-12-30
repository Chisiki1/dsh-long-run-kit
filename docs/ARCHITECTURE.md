# Architecture

The kit has three layers: **bundles** (runtime code inside DSH), **skills** (agent-facing contracts and procedures), and **tools** (offline checks and ledger adoption). Each concern has exactly one owner.

## Component map

```text
                 ┌──────────────────────────────┐
                 │        DSH profile           │
                 │  plugin_manager, goals,      │
                 │  skills, subagents, tools    │
                 └───────────┬──────────────────┘
                             │ install_bundle
        ┌────────────────────┼─────────────────────┐
        ▼                    ▼                     ▼
┌────────────────┐  ┌──────────────────┐  ┌─────────────────────────┐
│ dsh-long-run-  │  │ dsh-knowledge-   │  │ dsh-goal-max-tokens-    │
│ campaign       │  │ distiller        │  │ recovery                │
│                │  │                  │  │                         │
│ RUNSTATE v3    │  │ knowledge tool   │  │ one bounded re-arm      │
│ evaluator      │  │ inbox + ledger   │  │ after max-tokens        │
│ preflight      │  │ 6-verb lifecycle │  │                         │
│ closure gates  │  │ routing guard    │  │                         │
└───────┬────────┘  └────────┬─────────┘  └─────────────────────────┘
        │ skill              │ skills
        ▼                    ▼
┌──────────────────────────────────────────────────────────────────┐
│ User skills in $DSH_HOME/skills                                   │
│ long-run-campaign-brief · long-run-goal-marker-binding           │
│ subagent-delegation-policy · knowledge-curation-integrity        │
└──────────────────────────────────────────────────────────────────┘
        │ ledger.json / inbox.jsonl
        ▼
┌──────────────────────────────────────────────────────────────────┐
│ Offline tools: adopt-skills · check-skill-catalog ·               │
│ check-knowledge-health · check-repo-hygiene · run-tests          │
└──────────────────────────────────────────────────────────────────┘
```

## Ownership

| Concern | Owner | Notes |
| --- | --- | --- |
| Campaign state, round clock, next action, closure/completion gates | `dsh-long-run-campaign` | Single evaluator `evaluateCampaign`. No other component writes RUNSTATE. |
| Goal binding | `create_goal` objective marker `[long-run:<campaignId>]` | The controller resolves the campaign from the marker; `long-run-goal-marker-binding` explains the procedure. |
| Knowledge capture, distillation, curation, ledger | `dsh-knowledge-distiller` | The `knowledge` tool is the only writer of the ledger. |
| Skill layer contract and audit | `docs/SKILL-LAYERS.md` + `tools/check-skill-catalog.mjs` | The distiller enforces the routing guard at write time. |
| Brief authoring | `long-run-campaign-brief` skill | How to write the request; not the execution contract. |
| Delegation and critic provenance | `subagent-delegation-policy` skill | Rules for `subagent`, `wait_agent`, artifacts and hashes. |
| Recovery after max-tokens | `dsh-goal-max-tokens-recovery` | Optional but recommended; at most one re-arm per goal. |

## Campaign lifecycle

```text
user brief
   │
   ▼
setup turn ──► create_goal(objective contains [long-run:<campaignId>])
   │            write .dsh/longrun/<campaignId>.json  (schemaVersion 3)
   │            seed skillCalls / skillCallBindings, end turn
   ▼
goal round ──► controller preflight → NEXT_ACTION
   │            agent does real work (tools, subagents, tests)
   │            append roundLog: evidence, reflection, knowledgeAction
   │            update approaches / criteriaEvidence / researchLog
   ▼
closure ──► independent critic artifact (content-bound, SHA-256)
   │         criteriaEvidence met, completionEvidence, freshness current
   ▼
update_goal complete ──► canonical evaluator returns DONE_READY
   │
   ▼
RUNSTATE.status = DONE  (or EXHAUSTED after a complete verdict)
```

Key invariants:

- **SchemaVersion 3 only.** Legacy states are rejected with `LEGACY_SCHEMA`; there is no fallback path.
- **One evaluator.** Preflight, auto-completion, exhaustion pause and the `update_goal complete` guard all call `evaluateCampaign`.
- **One round clock.** `state.round` is durable; `goalId`, `goalRoundWatermark` and `goalRoundOffset` bind it to the current DSH goal.
- **Evidence is structured.** `criteriaEvidence`, closure records, critic artifacts and `completionEvidence` are validated as objects, not prose.
- **Fail closed.** Corrupt ledgers, legacy schemas and hash mismatches are rejected.

## Knowledge lifecycle

1. Hooks auto-capture tool failures and likely user corrections into `inbox.jsonl`.
2. `knowledge capture` records a reusable insight.
3. `knowledge distill` writes a narrow skill into `$DSH_SKILLS_ROOT/<name>/SKILL.md` and a ledger entry with version, hash and history.
4. `knowledge curate` applies one of six verbs: `keep-using`, `improve`, `strengthen`, `consolidate`, `organize`, `retire`.
5. `improve` / `strengthen` must change the file; the ledger stores before/after SHA-256.
6. `retire` needs an evidence-based `reasonCode` and evidence; `consolidate` needs `supersededBy`.
7. The routing guard rejects operational prose or oversized appends to `metadata.layer: main` skills (`ROUTE_TO_REFERENCE`).

## Two-layer skill model

A main skill is a control plane: stable trigger, invariants, decision rules, short checklists, links. References hold operational detail, examples and research and are loaded on demand. The contract, metadata schema, budgets and audit tools are in [SKILL-LAYERS.md](SKILL-LAYERS.md).

## Design boundaries

- **No domain content in the core.** Domain-specific semantics belong in a campaign's `domainAdapter` and in user skills. The repository intentionally ships none.
- **No personal data.** The repository contains no ledger, inbox, campaign state, session ids or local paths; `tools/check-repo-hygiene.mjs` enforces this.
- **No hidden state outside the contract.** The controller stores state under `<workspace>/.dsh/longrun/`; the distiller stores `ledger.json` and `inbox.jsonl` under `$DSH_KNOWLEDGE_ROOT`.
- **No automatic external actions.** External submission, disclosure, scope changes or state-changing transactions always require explicit user approval.

## Repository layout and files

See the tree in the [README](../README.md#repository-layout). Bundle details:

- [`bundles/dsh-long-run-campaign/docs/DETAIL.md`](../bundles/dsh-long-run-campaign/docs/DETAIL.md) — evaluator, gates, closure and ledger details.
- [`bundles/dsh-knowledge-distiller/README.md`](../bundles/dsh-knowledge-distiller/README.md) — tool actions, ledger fields, guards.
- [`bundles/dsh-goal-max-tokens-recovery/README.md`](../bundles/dsh-goal-max-tokens-recovery/README.md) — recovery behavior.
