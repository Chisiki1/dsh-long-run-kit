---
name: long-run-campaign-brief-method-first-search
description: "Generic method cards for switching from hypothesis-first to method-first search when a long-run campaign frontier stalls."
whenToUse: "Hypothesis-first search is exhausted and the brief needs a method-first switch pass."
trigger: "Hypothesis-first search is exhausted, all primary families are negative, or a brief needs a method-first switch pass."
scope: "Generic method cards for long-run-campaign-brief: differential and property-based testing, formal and static analysis, coverage and mutation, simulation, cross-implementation diff, runtime-vs-source diff, target-delta watch."
source: "Generic method cards generalized from the long-run-campaign-brief method-switch notes; framework-only rewrite for v0.1.0."
lastVerified: 2026-12-30
supersedes: "none"
owner: "long-run-campaign-brief"
metadata:
  lifecycle: strengthen
  layer: reference
---

# Method-first search

Use this when a campaign has tested its primary families and expansion produces no new admissible lead. Adding another near-identical family has low expected value. Switch the **search mode** instead.

The goal is not "more tests". Each method must be able to produce a different kind of evidence:

- a minimized counterexample to an invariant;
- a failed proof or a symbolic counterexample;
- an uncovered branch or a surviving mutant;
- a mismatch between the running system and its source or specification;
- a simulated scenario that preserves local invariants but breaks the outcome.

## Method cards

### M-01 Differential and property-based testing

**What it can find:** multi-actor, multi-step, boundary, and ordering defects that deterministic single-path tests miss.

**Harness shape:**

- actors: ordinary actors, administrators, automated agents, external callers (include privileged actors only when the admission bar allows them);
- actions: the real operations and their orderings, repeated and interleaved;
- state dimensions: at least two components or accounts, multiple actors, boundary values (zero, one, maximum), timing and order permutations;
- properties: conservation (nothing is created or lost), caps, no duplicate claim, preview equals actual, entitlement isolation, role boundaries, monotonicity, round-trip consistency;
- differential model: an independent reference implementation or specification; feed both the same sequence and compare observable state after each step.

**Output:** `INVARIANTS.md`, harness, seed corpus, minimized counterexample, run logs, and the sequences covered. A counterexample is a lead until it is minimized and admitted.

**Honesty limits:** record the action space, sequence length, seeds, and any excluded operations. A deterministic model does not replace a run against the real implementation.

### M-02 Formal and static analysis

**What it can find:** edge cases that sampling misses; failed proofs are counterexample generators.

**Procedure:**

- state properties and assumptions explicitly: scope, trusted external systems, bounds, preconditions;
- target the highest-value paths first — state transitions, accounting, caps, lifecycle rules, access boundaries;
- choose a solver or analyzer that runs locally and record its version and command;
- treat "unknown", "timeout", and "incomplete" as unresolved, not as a pass;
- replay every counterexample; a pass is bounded by the recorded assumptions.

**Output:** property list, assumptions, tool version and command, pass/fail/unknown per property, counterexample trace or the bounded proof scope.

### M-03 Coverage and mutation

**What it can find:** "all tests pass but nobody tested this branch" gaps.

**Procedure:**

- measure line, branch, and function coverage on the current suite; list untested branches in core paths;
- mutate conditions, arithmetic, and guards one at a time, then rerun the tests;
- surviving mutants are blind spots: inspect them for real behavior differences, not merely add a test;
- report per-file and per-function coverage plus the mutant kill rate; do not treat a high test count as coverage.

**Output:** coverage report, mutation report, blind-spot list, and follow-up probes. Coverage is not proof: use it to choose the next probes.

### M-04 Simulation

**What it can find:** outcomes that break when many actors, incentives, timing, or random inputs interact.

**Procedure:**

- define the actor types, objectives, information, and allowed actions;
- model the environment and its parameters explicitly, including noise, latency, cost, and failure modes;
- run a baseline and scenarios that vary one assumption at a time; report variance and sensitivity;
- include adversarial and non-adversarial actors, and ordinary automation;
- tie every claimed outcome to a realistic actor, budget, and time window.

**Output:** model description, actor utilities, scenario grid, raw results, sensitivity ranges, and the strongest supported conclusion. A simulation is evidence about the model, not about the system unless the model is validated.

### M-05 Cross-implementation diff

**What it can find:** a defect that already exists in an ancestor, a fork, a sibling implementation, or a competing approach.

**Procedure:**

- find at least two independent implementations, versions, or specifications of the same behavior;
- compare behavior on the same inputs and the same environment; record exact versions and configuration;
- compare structure, not names: map the external root cause to a current path;
- distinguish "the same pattern exists" from "the same root cause is reachable here";
- record source URL, date, and the mapping to the current target.

**Output:** comparison matrix, diverging inputs, mapped path, and applicability plus prior-work gate. External patterns are mutation seeds, not findings.

### M-06 Runtime-vs-source diff

**What it can find:** differences between what runs and what the repository, specification, or documentation says.

**Procedure:**

- pin the running version or artifact and hash it; record the environment and configuration;
- compare the running artifact, generated outputs, and effective parameters against the pinned source and declared configuration;
- check for drift in versions, dependencies, feature flags, defaults, and data migrations;
- reproduce on a pinned copy when possible; treat every mismatch as a first-class lead;
- never use a mock of a live call as final evidence; a mock may only generate a lead for a real-source check.

**Output:** version and hash record, environment, call or execution traces, mismatch list, and reproduction steps.

### M-07 Target-delta watch

If the target, release, dependency, configuration, or current state is unchanged and all methods above are negative, the rational move may be to pause and monitor. Reopen on a new revision, release, deployment, rule or configuration change, value-bearing state change, or new external pattern. Do not keep spending rounds to appear productive.

## Method-switch prompt skeleton

```text
The hypothesis-first frontier is exhausted: <families> are negative, expansion pass <n> yielded
<0> new admissible families, target delta is <none>, and current state is <unchanged>.
Do not add another near-identical family. Run a method-first pass:

1. Build INVARIANTS.md and a differential/property-based harness (actors, actions, state, properties).
2. Run coverage and mutation on the core paths; list blind spots.
3. Attempt a focused formal or static analysis on the top 2-3 properties; record assumptions and unknowns.
4. Run one simulation and one cross-implementation diff.
5. Compare the pinned runtime or artifact against its source and configuration.
6. If nothing yields, record a target-delta watch with explicit reopen triggers.

Each method must produce a counterexample, a failed proof, an uncovered branch or surviving mutant,
a runtime mismatch, or an explicit method-bounded negative. Minimize any counterexample, check it
against known issues and the admission bar, and turn it into a reproducible artifact before it
counts as a result. Stop when a result clears the bar or all methods have bounded negatives and
the frontier is closed.
```

## Metrics to add for a method-switch campaign

```text
methodsRun
invariantsDefined, invariantsTested, invariantViolations
sequencesExecuted, counterexamplesFound, counterexamplesMinimized
coverageLines, coverageBranches, uncoveredBranches
mutantsGenerated, mutantsKilled, survivingMutants
proofsAttempted, proofsPassed, proofCounterexamples, proofsUnknown
runtimeChecks, runtimeMismatches
simulationScenariosRun, simulationLeads
crossImplementationMappings
methodBoundedNegatives
```

## Method-bounded negative rule

A method-bounded negative is honest only if the method, coverage, assumptions, and residuals are recorded. Do not call a partial run or a mock-only test "the whole system is safe". If a method could not run because a tool or input was unavailable, record the limitation, the substitute attempted, and the reopen condition.

## Choosing the next method

When several methods are available, pick the one with the highest expected decision value per unit of cost:

1. Coverage and mutation first if the suite's blind spots are unknown.
2. Differential or property-based testing when state and ordering interactions dominate.
3. Formal or static analysis when a small number of high-value properties can be stated precisely.
4. Simulation when incentives, many actors, or timing matter.
5. Cross-implementation and runtime-vs-source diff when the target is a variation, port, or running deployment of known code.
6. Target-delta watch when no new evidence source exists.
