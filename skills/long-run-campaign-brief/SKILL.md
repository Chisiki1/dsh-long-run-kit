---
name: long-run-campaign-brief
description: "Author high-signal long-run campaign briefs with adaptive depth, population-based ideation, freshness, and a closure-gate critic."
whenToUse: "Authoring or revising a long-run campaign brief for the long-run-campaign controller, including domain adaptation and setup-turn rules."
metadata:
  lifecycle: strengthen
  layer: main
---

# Long-run campaign brief

This skill is for **authoring the request**, not running the controller; the execution contract lives in `long-run-campaign`.

Two failures to prevent:

1. **Shallow early stop** — no depth floor, so the agent closes after a few families.
2. **Bookkeeping deadlock** — capped critic calls or a verdict word the controller rejects, so a healthy campaign ends `BLOCKED` over stale RUNSTATE text.

## 1. Make the objective outcome-shaped

State one primary outcome and one honest fallback:

- **Primary** — a concrete, verified result that clears the admission bar: an answer, a working change, a measured ranking, or a decision.
- **Fallback** — an honest bounded result, accepted **only after** the depth floor is met, with residuals and reopen conditions. "Complete the process" or "produce a report" is not an outcome; a weak result is not a result.

Fit the admission bar to the task (reproducible answer; passing acceptance tests; measured decision margin; model-grounded recommendation) and take the matching adapter from `references/domain-adapters.md`.

When a result depends on who may do what, apply the **actor/eligibility gate** in `references/domain-adapters.md`; a technically real result is not admissible while eligibility is unresolved.

## 2. Define an adaptive depth floor (defaults, not quotas)

Fixed family and round counts are easy to game and do not fit every scope. Require a **search frontier** and evidence-based stopping instead:

- Map surfaces and boundaries before the first test, and list hypotheses covering them. Each must name a new source surface, input path, or component combination, not a residual variant.
- Treat ~8 primary root-cause families (broad problems) or fewer (narrow ones) as soft defaults, not gates; exceed or reduce them with a written reason.
- Repeat expansion passes **until a full pass produces no new admissible family or lead** (default 2; extend while yield is positive). Re-labelling an old family does not count.
- Back each family's kill decision with a new executable test or decisive probe (formal, coverage, mutation, simulation, runtime/source diff, measurement); deepen the highest-value or most uncertain families with the cheapest decisive probe. A source-only kill must say why execution adds no information and name the test that would change the assumption. Existing regression tests are not new idea evidence.
- Set no hard minimum round count. Do not accept a bounded result while an admissible untested family or unresolved lead remains; if stopping early, show the closed frontier, kill evidence, and residuals.

An admissible result ends the search at once; the floor guards against premature closure, not a quota.

## 2b. Use a population-based ideation loop

Diverge by **lens** — correctness/invariants, state/timing, external inputs, authority/roles, incentives, cross-component composition, setup/upgrade/configuration, unusual actor behavior — cluster by root-cause family, falsify each idea with three verification questions, test the cheapest decisive branch, then mutate and recombine. Keep a residual ledger for parked ideas.

Separate proposing from verifying: source/mechanism, prior-work/scope, and feasibility skeptics are **research reviewers**, not the closure critic.

Record expansion passes in `ideaExpansion.passes` with the controller's phases: `residual-mining`, `external-research`, `red-team`. Full loop: `references/ideation-research.md`.

## 2c. Freshness and anti-staleness

Run a freshness radar before the first portfolio and each expansion pass: recent dated external sources, the target delta since the prior pin, and a per-family novelty delta. Old sources are background only; prior reports are a negative map, not a seed portfolio. If a full pass yields no admissible lead, stop honestly. Details: `references/ideation-research.md`.

## 2d. When hypothesis-first stalls, switch search mode

If all primary families are negative, expansion yields no new admissible family, and there is no target delta, do not add another similar family. Switch to **method-first search**: differential/property-based testing, formal or static analysis, coverage/mutation, simulation, cross-implementation diff, runtime-vs-source diff, or target-delta watch. Each pass must yield a counterexample, a failed proof, an uncovered branch or surviving mutant, a runtime mismatch, or an explicit method-bounded negative. See `references/method-first-search.md`.

## 2e. Do not stop on a technical result alone

A runnable artifact or favorable critic review does not end a campaign; stop only when the **admission bar, including domain admissibility and actor/role eligibility**, is met. If eligibility is unresolved, record `actorModel`, required role, rule quote, counterargument, and missing evidence, mark the result **provisional / material hold**, and continue the frontier; a critic review validates evidence, not domain eligibility.

For actor-dependent results, test the **normal-flow composition** first: can a non-adversarial actor or ordinary automation produce the same sequence? If no such path exists, do not promote it. See `references/domain-adapters.md`.

## 3. Separate process evidence from idea evidence

Require a metrics artifact with a funnel and per-family yield:

```text
hypothesesGenerated, distinctPrimaryRootCauseFamilies, residualVerificationFamilies
ideationLenses, newSourceSurfaces, newMechanismPaths, admissibleApproaches
noveltyVsKnownIssues, nearestKnownIssue, sourcePublishedAt, nearestPriorFamily
noveltyDelta, whyNotStale, existingTestsExecuted, newTestsExecuted
anomaliesObserved, admissibleResults, killReasons, knownIssueOverlap, pivotReason
```

Track originality, feasibility, fluency, flexibility, and clarity as signals, not a substitute for executable evidence. Freshness is not novelty: a recent source does not prove a new mechanism, and a high existing-test count is not idea generation. Keep process evidence (snapshots, builds, bookkeeping) separate from idea evidence (new hypotheses, new tests, anomalies, admissible results).

`roundLog` entries must be current-round with `reflection`, `knowledgeAction`, `progressEvidence`, and `newEvidence`; repeated evidence fingerprints are not progress. Use the controller's six-verb actions — `capture`, `distill`, `improve`, `strengthen`, `consolidate`, `organize`, `retire` — and an evidence-based reason code to retire.

## 4. Require external research per family, used for hypothesis generation

Each family starts with at least one external source. Record its URL and retrieval date, the external pattern, how it maps to a new hypothesis, and applicability plus known-issue or prior-work overlap. If a source yields no new hypothesis or kill decision, say so: research is not only a duplicate filter.

Use external patterns as mutation and crossover seeds: translate a mechanism from an adjacent system into a new hypothesis, then verify applicability and overlap; do not stop at "this pattern exists elsewhere".

Refresh the target's official policy, scope, known-issues list, and changelog at the pinned revision before admitting results; the rule in force at report time controls.

## 5. Fix the critic protocol

Critics are **closure gates, not progress reporters**.

Use wording like:

> Do not call the independent critic for progress checks. Call it at closure. If the verdict is `continue`, `park`, or `pivot`, remediate every finding, then call a fresh independent critic once. Re-calling after remediation is expected and is not an external blocker. Never rewrite a critic verdict.

Verdict words are the controller's: `continue`, `park`, `pivot`, `complete`, plus `ready` on the candidate path only. Do not invent `not_ready`, `PASS`, or `approved`.

- **Candidate path (`DONE_READY`)** needs a fresh independent verdict `ready` or `complete`; **zero-candidate exhaustion (`EXHAUSTED_READY`)** needs `complete` only. Both must come from the current round with content-bound, hash-verified provenance.
- After `continue`, `park`, or `pivot`, fix every finding and obtain a fresh verdict. A prompt-imposed critic cap is not external authorization; internal `park`/`pivot` advice is a finding, not a stop signal. Only a concrete external blocker pauses the campaign.

Before calling the critic, finalize RUNSTATE, metrics, closure text, timestamps, and source hashes. A one-shot critic should review a clean package, not discover stale text.

## 6. Control setup-turn vs goal-round behavior

The controller starts goal rounds only after the current human/setup turn ends. A long setup turn bypasses preflight, round budgets, and `roundLog` discipline.

Tell the executor:

> Create the goal and initialize RUNSTATE first, then end the setup turn. Do not run Round 1 research, spawn subagents, or execute test campaigns in the setup turn. The first goal round begins with preflight; record Round 1 work after that.

Setup may only load skills, read the brief and policy files, create the goal with the `[long-run:<campaignId>]` marker, initialize the RUNSTATE, seed skill bindings, and end.

## 7. Keep autonomy and blocked policy honest

- Never ask the human to choose internal novelty, pivot, or methodology. Auto-pivot.
- `blocked` is only for a concrete external dependency with `rootCause`, `evidence`, `waitingOn`, and `resolutionTest`.
- A prompt-imposed critic cap, fatigue, weak progress, or "no result yet" is not an external blocker.
- External publication, disclosure, contact, rule or scope changes, spending, and irreversible production actions require explicit human approval.
- Do not use the GUI or restart DSH; use `plugin_manager` for bundle reload.

## 8. Brief template

Use `references/brief-template.md` for the copy-paste template and placeholder guide. Take the acceptance bar, evidence standard, and deliverables from the matching adapter in `references/domain-adapters.md`; keep the setup, ideation, freshness, critic, and autonomy sections.

## 9. Anti-patterns to reject in a brief

- "After three families, a bounded negative is fine."
- "Filling 8 families / 10 rounds is the goal" — invites padding and recycled known issues.
- "Call the critic only once at the end", with no remediation re-call rule.
- Requiring `ready` when the exhaustion gate requires `complete`.
- "Zero results means done", with no depth floor.
- "We ran many tests", where almost all are existing tests.
- Calling the critic before bookkeeping is finalized.
- "The critic cannot be re-called, so the campaign is blocked."
- Doing all of Round 1 in the setup turn.
- Using external research only as a known-issue filter.
- One brainstorm for all ideas, or all ideas from one lens.

## 10. References

- [domain-adapters](references/domain-adapters.md) — adapters, eligibility and lead-ledger gates, generic skeleton; [ideation-research](references/ideation-research.md) — ideation loop, research basis, freshness contract.
- [brief-template](references/brief-template.md) — copy-paste template, placeholder guide, closure checklist; [method-first-search](references/method-first-search.md) — method cards for a method-first switch.

## 11. Setup-turn execution checklist (schemaVersion 3)

Load the governing `long-run-campaign` skill and applicable domain skills before mutating state. Call `create_goal` with the exact `[long-run:<campaignId>]` marker before writing RUNSTATE, then bind the new cycle to the returned `goalId` with `round: 1`, `goalRoundWatermark: 1`, `goalRoundOffset: 0`, `roundLogBaselineRound: 1`, `status: ACTIVE`, `schemaVersion: 3`, `contractVersion: 1`, and a fresh `cycleId`.

Seed `skillCalls` and `skillCallBindings` from skills actually loaded in setup (`persistent: true` only for `long-run-campaign`); record the goalId/round clock and bindings in the setup artifact. Populate `domainAdapter` and `strategyReview` with the required non-empty fields (see `references/brief-template.md`).

Validate the live state against the live goal with the controller's `preCompletionAuditProblems`; only closure gaps may remain, never a schema, clock, binding, or domain-adapter gap. End setup without a freshness radar, approach admission, subagents, or tests.

## 12. Suggested-skill catalog check

A controller suggestion is not proof that a skill is available. If the skill call returns "unknown or no longer available", do not retry, block, or claim it loaded; load only available applicable skills, record the actual `skillsUsed`, and continue. Use the live available-skills catalog as the source of truth and record `skillOutcome` in the round log.
