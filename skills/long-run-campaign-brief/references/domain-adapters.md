---
name: long-run-campaign-brief-domain-adapters
description: "Generic task adapters, eligibility and lead-ledger gates, and the generic brief skeleton for long-run campaign briefs."
whenToUse: "Choosing or adapting a task adapter and its acceptance bar for a long-run campaign brief."
trigger: "Adapting a long-run-campaign-brief to a task that is not a direct fit for the generic template, or defining its acceptance bar."
scope: "Generic task adapters for long-run-campaign-brief: research/investigation, implementation/migration, benchmark/portfolio, and analysis/decision."
source: "Framework-only generalization of the brief skill's domain adapters; rewritten for v0.1.0."
lastVerified: 2026-12-30
supersedes: "none"
owner: "long-run-campaign-brief"
metadata:
  lifecycle: strengthen
  layer: reference
---

# Domain adapters

The core contract is domain-neutral: outcome plus honest fallback, adaptive frontier, population-based ideation, freshness, independent verification, and closure discipline. Only the **acceptance bar**, **evidence standard**, **deliverables**, and **safety gates** change.

Fill this adapter table before writing the brief:

| Field | Question to answer |
|---|---|
| Primary outcome | What concrete artifact or decision proves success? |
| Honest fallback | What bounded result is acceptable only after the frontier is closed? |
| Acceptance bar | What makes a result admissible (scope, evidence, novelty, impact, feasibility)? |
| Evidence standard | What must be executable or reproducible, versus source-level? |
| Freshness window | How recent must external sources be? What target delta matters? |
| Deliverables | Exact file names and required fields. |
| Stop conditions | Outcome met, frontier exhausted, or genuine external blocker. |
| Safety / human approval | External actions, publication, spending, rule or scope changes. |

## Research / investigation

- **Primary** — an answered question or a decision with a reproducible evidence chain.
- **Fallback** — an explicit "unknown / insufficient evidence" report with the search frontier, queries, negative evidence, and reopen conditions.
- **Acceptance** — claims are supported by sources or experiments; contradictions are addressed; confidence is calibrated; citations are dated.
- **Evidence** — raw queries and sources, extracted facts, competing hypotheses, falsification attempts, reproducible calculations.
- **Freshness** — recent sources plus foundational sources; distinguish new data from old background.
- **Deliverables** — `RESEARCH-REPORT.md`, `EVIDENCE.md`, and a decision log.
- **Stop** — the question is answered, or frontier and expansion yield no new admissible lead, or a genuine external blocker exists.

## Implementation / migration

- **Primary** — a working change that satisfies explicit acceptance tests and compatibility requirements.
- **Fallback** — a partial change with a precise remaining-work list; never claim completion on a green subset.
- **Acceptance** — tests, type and lint checks, backward compatibility, a migration and rollback path, and a performance or cost budget where relevant.
- **Evidence** — the diff, test exit codes, a real-state smoke test, a rollback rehearsal, and updated docs.
- **Freshness** — current dependency and API versions, and upstream changelogs.
- **Deliverables** — diff, test log, migration notes, rollback notes.
- **Stop** — acceptance checks pass or a genuine external blocker exists; do not loop on unrelated refactors.

## Benchmark / portfolio

- **Primary** — a ranked decision with measured evidence.
- **Fallback** — a bounded comparison with explicit uncertainty.
- **Acceptance** — the same measurement protocol for every option, cost, latency, and reliability included, no cherry-picked samples.
- **Evidence** — raw measurements, environment, variance, excluded outliers with reasons.
- **Freshness** — current versions, prices, and availability.
- **Deliverables** — comparison table, methodology, recommendation, confidence.
- **Stop** — the decision margin is clear, or the frontier yields no new useful option.

## Analysis / decision

- **Primary** — a decision or recommendation grounded in an explicit model, stated assumptions, and sensitivity analysis.
- **Fallback** — a conditional recommendation with named unknowns, decision thresholds, and reopen triggers.
- **Acceptance** — criteria and weights are stated before scoring; alternatives include "do nothing" or the status quo; assumptions are tested; uncertainty and dissent are recorded.
- **Evidence** — criteria matrix, source data, calculations, sensitivity ranges, rejected options and why.
- **Freshness** — current inputs, prices, and rules; date every input.
- **Deliverables** — `DECISION-MEMO.md`, criteria matrix, sensitivity analysis, decision log.
- **Stop** — the decision margin is clear, or further analysis has no expected decision value, or an external blocker exists.

## Gates common to every adapter

**Admission bar.** Define it explicitly. A weak result does not count as a result, and "the process ran" does not count as an outcome.

**Actor/eligibility gate.** When a result depends on who may do what, record for each candidate:

- `actorModel` — the actor whose action produces the result;
- `requiredRole` — the role or authority that actor already holds;
- `policyQuote` or rule basis — the governing rule, with the counterargument;
- `normalFlowEvidence` — for actor-dependent results, evidence that a non-adversarial actor or ordinary automation can produce the same sequence;
- `missingEvidence` and `eligibilityStatus` — `admitted`, `provisional`, `material-hold`, or `rejected`.

Rules:

1. Do not stop on a technical result alone. If eligibility is unresolved, mark it provisional and continue the frontier or expansion. A favorable critic review validates evidence, not domain eligibility.
2. A privileged role is not automatically an eligible actor. If the governing rule excludes that actor, quote the clause and record the gap; do not promote the result.
3. Look for the normal-flow bridge before claiming an actor-dependent path: search historical records, automation, and ordinary operation for the exact composition. If it exists, the actor is a carrier, not the adversary. If not, keep it on material hold.
4. Do not confuse a rule question with a technical result. A result can be real and still ineligible; record the strongest honest impact and the eligibility gap separately.

**One-to-one lead ledger.** Keep a durable `LEAD-LEDGER.md` or equivalent from the first reviewer pass: one row per lead with ID, source/lens, one-line hypothesis, nearest prior family or known issue, actor model, status, kill reason, evidence path, and reopen condition. Terse summaries such as "25 leads screened" are not a substitute. If the original identities are lost, record the provenance gap, do not reconstruct them later, compensate only with fresh independent work, and state the limitation in the final report.

## Generic brief skeleton

```text
[long-run:<campaignId>] Run a long-run campaign.

Primary outcome: <one concrete, verified result>.
Honest fallback: <bounded result, acceptable only after the depth floor is met and the frontier is closed>.
Task adapter: <research/investigation | implementation/migration | benchmark/portfolio | analysis/decision>
Acceptance bar: <adapter-specific admission criteria>
Evidence standard: <executable / reproducible / source-level>
Freshness: <window + target delta>
Deliverables: <exact files>
Stop: <outcome met / frontier exhausted / concrete external blocker>
Safety and human approval: <gates>
Then follow long-run-campaign-brief: adaptive depth floor, population-based ideation,
freshness radar, method-first switch, critic protocol, setup turn, autonomy.
```

Use `references/brief-template.md` for the full template and `references/ideation-research.md` for the ideation and freshness contract.
