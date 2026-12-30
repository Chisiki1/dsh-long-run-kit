# Long-run campaign — implementation detail

This document describes the current contractVersion 1 implementation. Older v2/legacy notes are superseded.

## State and round clock

A RUNSTATE is schemaVersion 3, contractVersion 1, with a durable `cycleId`. `state.round` is the campaign round. DSH continuation goals restart `goal.roundsStarted` at 0; the controller therefore records `goalId`, `goalRoundWatermark` and `goalRoundOffset`. On a new goal it resumes from the next campaign round after the logged round instead of resetting history. `stateConsistencyProblems` and `preCompletionAuditProblems` validate the same round clock.

`roundLogIntegrityProblems` rejects duplicate `(round, approach)` keys, missing current rounds, non-monotonic order, non-integer baseline values, leading gaps and intermediate gaps. A baseline above 1 requires `roundLogBaselineProvenance`.

## Evaluator and transitions

`evaluateCampaign(state, goal)` is the only next-action evaluator. The pre-step, exhaustion pause, auto-completion and `update_goal complete` guard call it. `preCompletionAuditProblems` runs before completion; `completionAuditProblems` is the post-completion audit and is not used to skip pre-transition checks. `update_goal complete` returns `DONE_READY` only or `CAMPAIGN_NOT_COMPLETE` with the canonical code and reason.

`goal/changed` updates terminal RUNSTATE status after the tool guard has allowed the transition. `update_goal blocked` requires canonical `UNBLOCK_REQUIRED`, current external research/freshness, and concrete `rootCause`/`evidence`/`whyUnresolvable`/`waitingOn`/`resolutionTest`. No broad blocked allowlist exists.

## Critic and pause semantics

Critic scope is derived from the review: `scope: 'approach'` (or `campaignWide: false`) affects one family; `scope: 'external'` or `externalBlocker: true` is a campaign-wide external pause; everything else is internal advice.

- Internal park/pivot never pauses. Preflight emits `CRITIC_ADVISORY` and `AUTO_PIVOT_SEED`; internal novelty/pivot decisions are not escalated to the user.
- Approach-scoped park only removes that family.
- External campaign-wide park pauses the goal with `pauseReason: external-park|external-pivot` unless newer complete research clears it.
- Duplicate-evidence streaks are resolved by an auto-pivot record and auto-parking the repeated approach, not by pausing.
- Reasoning-budget expiry records a stall, cancels the current reasoning run and auto-pivots; the goal remains ACTIVE.
- `maybeRearm` auto-resumes legacy internal pauses. External pauses and exhaustion remain human-gated.
- `budget.autoContinue` extends token/tool budgets at most `maxContinuations` times and records `autoContinueHistory`.

## Evidence, provenance and closure

- Criteria evidence is structured only: status in `met|satisfied|verified`, with non-empty evidence.
- Negative/closed approaches require closure kind, evidence, whySufficient, claim, assertion, bound, depth and the four residual/invariant arrays.
- `residualRefs` entries are `{approachId,item}` objects; open unresolvedLeads without matching residual items fail.
- Independent critic reviews need a matching verified `subagentResults` row, artifact content equality and an exact `artifactSha256`. Closing-message prose is never parsed as a verdict.
- `completionEvidence` entries require `id`, `cycleId`, `artifact`, `summary`; `completionEvidenceCycleId` must equal `cycleId`.
- `orderMatrix` and `coverageMatrix` must contain exactly 37 unique rows/cells with non-empty evidence; generic duplicated N/A evidence fails. `coverageMechanisms` defines the required cells.
- `subagentCalls` cannot exceed `subagentResults`; verified results require findings, actions, a readable artifact and matching hash.

## Knowledge and shared ledger

- Both bundles resolve the ledger through `DSH_KNOWLEDGE_ROOT` (default `DSH_HOME/knowledge`).
- Outcome aggregation checks skill-use verification first, deduplicates skills within an entry, records an idempotent `outcomeLedger` key in the ledger, and only marks `outcomeRecorded` after ledger success.
- Failed tool calls and subagent calls count toward budgets. Token usage is cumulative; the first oversized preflight is checked using a projection.
- `failureHarvestProblems` validates every knowledgeAction verb and requires the latest round to link `knowledgeTarget` and `knowledgeEvidence`.
- Distiller ledger mutations are serialized with an in-process queue plus `ledger.lock`; writes use temp+rename; corrupt or future-version ledgers fail closed. Curate/distill roll back files on ledger failure.
- Distiller curation validates YAML quoting, metadata siblings/inline metadata, CRLF, no-op retire/organize/keep-using, reactivation, consolidation targets/merge/evidence and write-time main/reference routing.
- Knowledge health is measured by the optional `tools/check-knowledge-health.mjs`: soft main-token alarms, emergency ceiling only, reference metadata/reachability, hit/miss rate, duplicate/stale rates and tokens loaded per decision.

## Verification

- Tests ship with each bundle: `bundles/dsh-long-run-campaign/test.mjs`, `bundles/dsh-knowledge-distiller/test.mjs` and `bundles/dsh-goal-max-tokens-recovery/test.mjs`.
- Reload the bundles with `plugin_manager`; never restart DSH just to apply a change.
