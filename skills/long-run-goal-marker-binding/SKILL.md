---
name: long-run-goal-marker-binding
description: "Bind a DSH long-run goal to its controller campaign by including the exact [long-run:campaign-id] marker in the objective at creation and verifying preflight attachment."
whenToUse: "Creating or validating a new schemaVersion 3 long-run campaign goal/RUNSTATE, especially when a prior campaign omitted the controller marker or a setup-only turn is required."
metadata:
  lifecycle: strengthen
  layer: main
---

# Long-run goal marker binding

## Rule

The `create_goal` objective must contain the literal marker
`[long-run:<campaignId>]` on the first call. `<campaignId>` is lowercase
letters, digits and hyphens, up to 41 characters. The controller resolves the
campaign from this marker, not from RUNSTATE alone.

## Procedure

1. Choose the campaign id and the RUNSTATE filename before creating anything.
2. Start the objective with `[long-run:<campaignId>]` and keep that marker in
   the exact objective passed to `create_goal`.
3. Create the goal, then initialize RUNSTATE with the returned goal id and the
   setup round clock.
4. Before ending setup, assert that:
   - the live goal objective contains the exact marker;
   - the campaign id resolves to the intended RUNSTATE;
   - the next goal round produces controller preflight or the intended
     preflight metrics instead of staying at `preflightCount=0`.
5. If the marker is missing, repair it before the automatic goal round starts.
   Do not assume `update_goal edit` is available later.

## Pitfall and diagnosis

If RUNSTATE exists but preflight notices and guards never attach, inspect the
live goal objective for `[long-run:<campaignId>]` before debugging RUNSTATE.
Inside an automatic goal round, `update_goal` action `edit` is rejected with
`this goal operation requires a direct human turn on a top-level agent`.
A missing marker cannot be repaired mid-round; record the manual
reconciliation if work must continue.

## Setup validation after creating the goal and state

After `create_goal` returns, initialize the new state with that exact `goalId`,
`round: 1`, `goalRoundWatermark: 1`, `goalRoundOffset: 0` and
`roundLogBaselineRound: 1`. Seed the actual setup `skillCalls` and
`skillCallBindings` (`persistent: true` only for `long-run-campaign`). Validate
the new state against the live goal shape with `get_goal` and the controller's
exported `preCompletionAuditProblems`: in a correct setup-only state the only
remaining problems should be closure gaps (fresh ready critic,
`criteriaEvidence`, `completionEvidence`). A schema, clock, binding, order,
coverage or domain-adapter problem is not an acceptable closure gap.
Controller-maintained counters such as `metrics.toolCalls` may change the live
RUNSTATE hash after initialization, so label any initialization hash as a
timestamped snapshot rather than an invariant.

## Setup-only multi-lane portfolio check

When setup initializes several untested lane approaches, validate the
portfolio against the live goal before ending setup:

- Create the goal with the exact marker first, then write RUNSTATE with the
  returned `goalId` and clock (`round: 1`, `goalRoundWatermark: 1`,
  `goalRoundOffset: 0`, `roundLogBaselineRound: 1`).
- Seed only skills actually loaded in setup; `persistent: true` belongs only
  to `long-run-campaign`.
- Initialize lanes as `untested` scopes, not admitted leads or evidence claims.
- Run the controller's `preCompletionAuditProblems(state, goal)`: a correct
  setup-only state shows only closure gaps (fresh independent ready critic,
  `criteriaEvidence`, `completionEvidence`), and `completionAuditProblems`
  should be empty.
- Controller-maintained counters such as `metrics.toolCalls` can change the
  live RUNSTATE hash after initialization; record a timestamped hash snapshot,
  not an invariant.
