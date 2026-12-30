---
name: long-run-campaign-brief-template
description: "English copy-paste long-run campaign brief template with placeholders, a placeholder guide, and a closure checklist."
whenToUse: "Drafting a new long-run campaign brief from a copy-paste template."
trigger: "Drafting a new long-run brief and needing a full English copy-paste template with placeholders."
scope: "Generic brief template, placeholder guide, and closure checklist aligned with the long-run-campaign schemaVersion 3 controller contract."
source: "Generic rewrite of the long-run-campaign-brief template; aligned with the long-run-campaign controller contract for v0.1.0."
lastVerified: 2026-12-30
supersedes: "none"
owner: "long-run-campaign-brief"
metadata:
  lifecycle: strengthen
  layer: reference
---

# Brief template

Use this template after filling the adapter table in `references/domain-adapters.md`. Replace every `<placeholder>`; keep the setup, ideation, freshness, critic, and autonomy sections unless the task gives a written reason.

## Copy-paste brief

```text
[long-run:<campaignId>] Run a long-run campaign.

Read first:
- <task rules, scope, known-issues list, prior reports, approach ledger>
- the `long-run-campaign` skill and its references
- the `long-run-campaign-brief` skill and `references/method-first-search.md` when the frontier stalls

## Objective
Primary outcome: <one concrete, verified result that clears the admission bar>.
Honest fallback: <bounded result, accepted only after the depth floor is met and the frontier is closed>, with residuals and reopen conditions.
Admission bar: <what makes a result admissible for this task>.
Actor/eligibility gate (when relevant): <who may do what; status admitted | provisional | material-hold | rejected>.

## Task adapter
Adapter: <research/investigation | implementation/migration | benchmark/portfolio | analysis/decision>
Acceptance bar: <adapter-specific criteria>
Evidence standard: <executable | reproducible | source-level>
Deliverables: <exact files and required fields>
Freshness: <window + target delta>
Safety and human approval: <external actions, publication, spending, rule or scope changes>

## Setup turn (setup only)
- Load the governing `long-run-campaign` skill and applicable domain skills.
- Create the goal with the exact `[long-run:<campaignId>]` marker in the objective.
- Initialize RUNSTATE: schemaVersion 3, contractVersion 1, fresh cycleId, status ACTIVE, round 1,
  goalRoundWatermark 1, goalRoundOffset 0, roundLogBaselineRound 1, bound to the returned goalId.
- Populate domainAdapter (impactClasses, surfaceTaxonomy, proofRequirements, escalationMatrix,
  knownDuplicateGate, successCriteria) and strategyReview (objectiveGap, currentEvidence,
  untestedSurfaces, highestLeverageTest, expectedDecisionValue, killCriteria, nextApproachSeed).
- Seed skillCalls and skillCallBindings from skills actually loaded in setup
  (persistent: true only for long-run-campaign); record the goalId/round clock and bindings.
- Validate the live state against the live goal with preCompletionAuditProblems; only closure
  gaps may remain.
- End the setup turn. Do not run Round 1 research, admit approaches, spawn subagents, or test.

## Depth floor (defaults, not quotas)
- Map surfaces and boundaries before the first test; each hypothesis names a new source surface,
  input path, or component combination.
- Soft default: ~8 distinct primary root-cause families for a broad problem, fewer for a narrow one.
  Exceed or reduce with a written reason; do not pad.
- Repeat expansion passes until a full pass yields no new admissible family or lead (default 2;
  extend while yield is positive). Re-labelling an old family does not count.
- Each family's kill decision rests on a new executable test or decisive probe; deepen the
  highest-value or most uncertain families with the cheapest decisive probe. A source-only kill
  states why execution adds no information and names the test that would change the assumption.
  Existing regression tests are not new idea evidence.
- No hard minimum round count. Do not accept a bounded result while an admissible untested family
  or unresolved expansion lead remains; if stopping early, show the closed frontier, kill evidence,
  and residual list.

## Ideation loop
- Diverge by lens: <correctness/invariants, state/timing, external inputs, authority/roles,
  incentives, cross-component composition, setup/upgrade/configuration, unusual actor behavior>.
- Falsify each idea with three verification questions before a full test.
- Test the cheapest decisive branch; mutate and recombine near-misses and junctions.
- Keep a residual ledger for parked ideas with the missing test and reopen condition.
- Separate proposing from verifying: research reviewers are not the closure critic.
- Record expansion passes in ideaExpansion.passes with phases residual-mining, external-research,
  red-team.

## External research and freshness
- Each family starts with at least one external source; record URL, retrieval date, pattern,
  hypothesis mapping, applicability, and known-issue or prior-work overlap.
- Run a freshness radar before the first portfolio and each expansion pass; record dated sources,
  target delta since the prior pin, and per-family novelty delta.
- Prior campaigns are a negative map only; reopen a residual only with new evidence and a new
  mechanism. Record knownIssueOverlap and killReason for stale families.
- Refresh official policy, scope, known issues, and changelog at the pinned revision.
- methodFreshness.round must be current at completion.

## Method-first switch
If all primary families are negative, expansion yields no new admissible family, and there is no
target delta, do not add another similar family. Run a method-first pass from
`references/method-first-search.md`: differential/property-based testing, formal/static analysis,
coverage/mutation, simulation, cross-implementation diff, runtime-vs-source diff, or target-delta
watch. Each pass yields a counterexample, failed proof, uncovered branch or surviving mutant,
runtime mismatch, or an explicit method-bounded negative.

## Critic protocol
- The independent critic is a closure gate, not a progress reporter. Call it at closure only.
- If the verdict is continue, park, or pivot, remediate every finding, then call a fresh
  independent critic once. Re-calling after remediation is expected and is not an external blocker.
- Never rewrite a critic verdict. Verdict words: continue | park | pivot | complete, plus ready on
  the candidate path only. Do not invent not_ready, PASS, or approved.
- Candidate path (DONE_READY) needs fresh independent ready or complete, current round, with
  content-bound, hash-verified provenance. Zero-candidate exhaustion (EXHAUSTED_READY) needs
  complete only.
- Finalize RUNSTATE, metrics, closure text, timestamps, and source hashes before calling the critic.
- A prompt-imposed critic cap is not external authorization; internal park/pivot advice is a
  finding, not a stop signal.

## Autonomy and blocked policy
- Never ask the human to choose internal novelty, pivot, or methodology. Auto-pivot.
- blocked is only for a concrete external dependency with rootCause, evidence, waitingOn, and
  resolutionTest. A critic cap, fatigue, weak progress, or "no result yet" is not a blocker.
- External publication, disclosure, contact, rule or scope changes, spending, and irreversible
  production actions require explicit human approval.
- Do not use the GUI or restart DSH; use plugin_manager for bundle reload.
- A controller-suggested skill is not proof it is available: if the skill call returns
  "unknown or no longer available", do not retry, block, or claim it loaded; record the actual
  skillsUsed and continue.

## Deliverables
- RUNSTATE (schemaVersion 3), roundLog, researchLog, methodFreshness, metrics artifact.
- <primary result artifact: report, change, ranking, or decision>
- <bounded-negative report if no admissible result>
- IDEA-GENERATION-METRICS.md with funnel and per-family yield.
- Fresh independent critic verdict artifact with provenance.
- Residual ledger and reopen conditions.
```

## Placeholder guide

| Placeholder | Fill with |
|---|---|
| `<campaignId>` | Lowercase letters, digits, hyphens; the same id in the goal marker, RUNSTATE, and artifacts. |
| `<primary outcome>` | One concrete, verified result that clears the admission bar. |
| `<honest fallback>` | The bounded result allowed only after the frontier is closed. |
| `<adapter>` | One of the four adapters in `references/domain-adapters.md`. |
| `<acceptance bar>` | Task-specific criteria a result must meet to count. |
| `<evidence standard>` | What must be executable or reproducible, versus source-level. |
| `<freshness>` | Source window and target delta that matter for this task. |
| `<deliverables>` | Exact file names and required fields. |
| `<safety>` | External actions that need explicit human approval. |

## Closure checklist

- [ ] Objective, honest fallback, and admission bar are explicit.
- [ ] Domain adapter and `domainAdapter` fields are populated.
- [ ] `strategyReview` is current; `nextApproachSeed` is empty at exhaustion.
- [ ] Expansion passes are complete and yield no new admissible family or lead.
- [ ] Every family has a kill decision, new evidence, or a recorded residual.
- [ ] Freshness radar, target delta, and per-family novelty delta are recorded.
- [ ] `methodFreshness.round` equals the current round.
- [ ] `ideaExpansion.passes` has the required phases for every pass.
- [ ] Actor/eligibility gate is resolved for every promoted result.
- [ ] RUNSTATE, roundLog, metrics, closure text, timestamps, and source hashes are final.
- [ ] Fresh independent critic verdict matches the closure path: `ready`/`complete` for a candidate, `complete` for exhaustion.
- [ ] No open blockers or unresolved leads remain; residuals have reopen conditions.
- [ ] External actions were not taken without explicit human approval.

## Setup-turn quick check

The setup turn is complete only when: the goal objective contains the exact `[long-run:<campaignId>]` marker; RUNSTATE is schemaVersion 3 with contractVersion 1 and a fresh `cycleId`; the returned `goalId` and round clock are bound; `skillCalls` and `skillCallBindings` reflect skills actually loaded; `domainAdapter` and `strategyReview` are valid; `preCompletionAuditProblems` shows only closure gaps; and no research, approach admission, subagents, or tests ran in setup.
