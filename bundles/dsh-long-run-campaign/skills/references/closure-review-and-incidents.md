---
trigger: reviewing closure evidence, provenance, exhaustion, or park/resume
scope: long-run-campaign verification and closure
source: field lessons from long-run campaign reviews
lastVerified: 2026-12-29
supersedes: none
owner: long-run-campaign
metadata:
  lifecycle: strengthen
  layer: reference
---
# Closure review, provenance, and park/resume reference

Load on demand only; the main skill holds the core contract and 37 order invariants.

## Closure evidence cross-check

A proof manifest is not closure evidence. Each row needs the exact source assertion/test that semantically entails the order (not a related feature); canonical `orderMatrix`/`coverageMatrix` evidence must be populated; and any reuse audit must end in criterion-specific replacements or a justified grouping. Finding reuse is not remediation. A new filename is not new evidence: copies, renames or test-OK transcripts do not advance another criterion. Executable proof is not semantic proof: inspect the assertion body, not just text presence.

Reconcile `roundLog` positives and `promoted` statuses with `acceptanceCriteriaSatisfied`, `completionEvidence`, deliverables and applied reload; flag contradictions such as criteria evidence present while the satisfied count is zero. Self-reported "tests OK", paths or effort are not validation. Metrics-only or source-only `newEvidence` is inspection, not progress: do not reset stall counters; `acceptanceGateAdvanced` is bookkeeping unless `objectiveCriterionAdvanced` has independent backing.

## Stale proof artifacts and live-state checks

A green regression is not readiness evidence until each proof reads the current RUNSTATE and goal. Compare proof summary and per-order statuses with live `orderMatrix`/`coverageMatrix`; confirm equivalence scripts read live state, not archived close state; run preflight and the `update_goal complete` guard on a temp copy with current `criteriaEvidence`/`completionEvidence`. Re-run proofs and check exit code and mtime; never cite stale proof text or a status-equivalence script alone.

Structural validation is not DONE proof: call the real completion audit and recompute counters from raw state; a reviewed DONE copy can pass validation and tests yet fail `completionAuditProblems` (e.g. `completionEvidenceCycleId` mismatch or stale `completionEvidence`). A live RUNSTATE can change while a critic reads it: re-read and compare size/`roundLog` count before the verdict. A passing suite does not validate an omitted regression: confirm it exists in the test files. After provenance re-recording or a reconciliation-only advance, refresh all current-round summaries, not just `roundLog`/`methodFreshness`.

## Provenance and critic evidence

A critic review is required for terminal completion. The latest record needs `round`, `verdict` (`continue|park|pivot|complete`), `rationale`, `recommendedAction`, and non-empty `strategyFindings`. A same-session `complete` critic with `subagentCalls=0` cannot validate later fixes; require a fresh independent critic after remediation.

Critic evidence must be content-bound and verified. Each `criticReviews` entry with `independent:true` needs a `subagentResults` row with `verified:true`, the same critic/round/verdict, non-empty `findings` and `actions`, an absolute `sourceArtifact` path to the preserved verdict JSON, and `artifactSha256` equal to that file's SHA-256. Parsed JSON must exactly bind critic, round, verdict, findings and actions to the row. Never reconstruct `sourceArtifact` from review fields or set `verified:true` manually. With `requireResultVerification`, progress needs a verified result with non-empty findings/actions; a `not_ready` verdict is not integration proof.

## Derived-metric reconciliation

`metrics` are derived claims, not evidence. Recompute before accepting a round or verdict: `acceptanceCriteriaSatisfied` from `criteriaEvidence`; `newDeliverables` from `deliverables`; `activeApproachFamilies` from actual open approaches; no-progress counters from raw `roundLog` (consecutive non-advancing rounds), `roundsSinceObjectiveProgress` from the last objective-level advance, and `noProgressRounds` against `lastProgressRound`. Undercounting no-progress or overcounting active families is a state-integrity defect, not progress. A parked `closed` approach must have no pending verification/implementation debt; unresolved residual stays in `unresolvedLeads` or returns to active work.

## Stalled portfolio, park, and resume

When a round shows a stalled portfolio (all approaches parked/inactive, `nextAction` empty, no current-round `roundLog` entry, `acceptanceCriteriaSatisfied=0`, empty `criteriaEvidence`/`completionEvidence`/deliverables), do not accept "tests OK" or placeholders. If blockers and unresolved leads are empty and critic/freshness are stale, classify it as stalled (not blocked) and pivot to one narrow verification-first approach: fix the residual gap, independently rerun tests, then record the round and populate `criteriaEvidence`. After one such pivot with no independent artifact, park instead of repeating it. Reopen only after runnable artifact/deliverable, real-state and applied reload evidence, reconciled counters, fresh research, and a new critic review.

A critic `park`/`pivot` with no newer complete research is a hard stop: the controller pauses the goal before the next model call; do not write "park maintained" or a `Parked:` nextAction. While the latest verdict is `park` and reopening conditions are unmet, `RUNSTATE.status` stays `PAUSED` and `state.round` must not advance; a state-only increment without a current-round `roundLog` entry is a state-integrity defect.

A human-authorized resume acknowledges the latest park/pivot review for its round and critic (`criticResumeGrant.reviewRound`) and delivers preflight with `HUMAN_RESUME`. On `HUMAN_RESUME`, do not idle or park again: choose one open approach and produce concrete evidence that round. The grant covers only that review round and critic; a newer park/pivot re-arms the gate. Goal pause/resume/edit need a direct human top-level turn; in an automatic goal round do not call `update_goal pause` - if exhausted with no lead, leave the goal active and report the needed human pause decision. A paused goal cannot be model-resumed: ask the user to resume it in the goal UI; never set RUNSTATE ACTIVE at round+1.

## Exhaustion vs DONE

`DONE` means objective success criteria and completion evidence are met; `EXHAUSTED` means bounded exploration ended without a further valid lead. Never use `DONE` for a bounded negative or round exhaustion. `DONE` without `exhaustionReview` is exempt from idea-expansion and independent-exhaustion gates but still needs `criteriaEvidence` and `completionEvidence`.

`EXHAUSTED` requires a current-round independent exhaustion review (`independent:true`, `verdict:'complete'`, `round === state.round`, with content-bound `subagentResults`); `exhaustionReview` with `researchChecked`/`criticChecked`, `expansionAttempts >= budget.expansionAttempts`, `newApproachesFound === 0`, and `approachCount === approaches.length`; no open leads; `ideaExpansion.passes` covering `residual-mining`, `external-research` and `red-team`; `ideaExpansion.newApproachesFound === 0`; and `strategyReview.nextApproachSeed === null`.

On budget exhaustion with unresolved blockers, continue via a fresh continuation goal/RUNSTATE preserving blockers and evidence; record `budget.autoContinue=true`, `budget.maxContinuations`, and a larger `maxGoalRounds`.

## Round clock: setup vs goal round

On the human setup turn, create the goal and RUNSTATE with `state.round=1` while `goal.roundsStarted=0`; the objective carries `[long-run:<campaignId>]`; seed `state.skillCalls` with setup-turn skills; validate with `evaluateCampaign` on live goal facts; expect `CONTINUE`. Round 1 needs `domainAdapter`, `strategyReview`, a critic entry with `strategyFindings`, 37 `orderMatrix`/`coverageMatrix` rows, a current-round `roundLog` entry, `criteriaEvidence`, and `skillsUsed` within `state.skillCalls`.

A preflight can be computed before `goal.roundsStarted` increments, so its "Round N" text may lag `get_goal()`. At the start of every goal round call `get_goal()` and set `state.round = goal.roundsStarted + 1` before appending that round's `roundLog` entry; the evaluator compares to `roundsStarted+1`, not preflight wording. Continuation goals restart the goal clock at 0: bind via `goalRoundOffset`/`goalRoundWatermark` (`state.round = goalRound + offset`); never reset `roundLog`.

Before `update_goal complete`: align the round, clear `nextAction`, rerun `completionAuditProblems`. While `goal.phase` is active, `RUNSTATE.status` must stay `ACTIVE`; setting `DONE` early triggers state-consistency problems (`DONE != active`). First complete the goal with a consistent active state, then set `RUNSTATE.status='DONE'` as post-completion reconciliation and verify `completionAuditProblems` after both writes.

## Reopening blocked goals and recovery

If `create_goal` says a goal already exists in phase `blocked`, do not create a second goal id. On an explicit request for a new long-run campaign, reuse the existing goal id: `update_goal edit` with the new objective and round cap, then `resume`, and create a new schemaVersion 3 RUNSTATE file and cycle. Reopen a blocked goal only after its concrete external `waitingOn` condition is resolved and recorded as evidence; do not relabel blocked work as exhausted or DONE.

On goal blocked, set `RUNSTATE.status='BLOCKED'` and clear `nextAction`; route recovery is idempotent (reject when `recoveredFromCycleId`/`recoveryArchive` exists; record `recoveryAttempts`). To extend after `max_goal_rounds`, `update_goal edit` the existing goal or, if `get_goal` is null, reload this skill and create a continuation goal with a new objective suffix, reusing the RUNSTATE.
