# dsh-long-run-campaign

Durable, autonomous long-run campaign controller for DeepSeek Harness (DSH).

It owns one `schemaVersion: 3` RUNSTATE per campaign, evaluates the next action through one evaluator, and enforces evidence, closure, order-coverage, budget and knowledge-lifecycle contracts. The companion `long-run-campaign` skill is the agent-facing contract; this README is the operator-facing summary.

## Contract version

- `schemaVersion: 3` and `contractVersion: 1` are required. Older or unversioned states are rejected (`LEGACY_SCHEMA` / `CONTRACT_VERSION_REQUIRED`); there is no runtime fallback.
- Migrated states carry `migrationRequiresReview: true` and fail closed until revalidated.
- The 37 order invariants live in [skills/long-run-campaign.md](skills/long-run-campaign.md). Every campaign requires all 37 rows in `orderMatrix` and `coverageMatrix`; duplicate or missing rows are rejected.

## One evaluator, one round clock

`evaluateCampaign` is the single source of next-action decisions. Preflight, auto-completion, exhaustion pause and `update_goal complete` all use it. `update_goal complete` accepts only `DONE_READY`.

`state.round` is the durable campaign round. A new DSH continuation goal resets `goal.roundsStarted`, so the controller binds the campaign round to the current goal with `goalId`, `goalRoundWatermark` and `goalRoundOffset`. Historical `roundLog` entries are preserved; the controller never resets the campaign to goal-local round 1 or silently rewrites history. `roundLogBaselineRound` must be a finite positive integer, and values above 1 require provenance.

## Evidence and closure

- `criteriaEvidence[id]` must be `{status: met|satisfied|verified, evidence: [...]}`; arrays, strings and partial statuses do not count.
- Every roundLog entry needs `progressEvidence`, `newEvidence`, `reflection` and a valid `knowledgeAction`. The latest round must link `knowledgeTarget` and `knowledgeEvidence`.
- Negative/closed approaches need `closureKind`, `closureEvidence`, `closureWhySufficient`, `closureClaim`, `closureAssertion`, `closureBound`, `closureDepth`, `killedLeads`, `residualLeads`, `testedInvariants` and `untestedPaths`. Environment-blocked approaches cannot be closed as negative.
- Residual items must map through structured `residualRefs: [{approachId,item}]` to open `unresolvedLeads`. Legacy `description`/`approachIds` leads are rejected.
- Independent critic reviews require a matching verified `subagentResults` row whose `sourceArtifact` JSON content and `artifactSha256` match exactly. A closing harvest summary is not a verdict.
- `completionEvidence` entries are objects with `id`, `cycleId`, `artifact` and `summary`; `completionEvidenceCycleId` must equal `cycleId`. `completionAuditProblems` is post-completion; `preCompletionAuditProblems` is non-vacuous before completion.

## Verdict vocabulary and autonomy

- Internal critic `park`/`pivot` reviews are advisory. They auto-pivot with `AUTO_PIVOT_SEED` and never pause the campaign or ask the user to choose internal novelty policy.
- An approach-scoped park removes only that family. Only a campaign-wide external blocker (`scope: 'external'` or `externalBlocker: true`) may pause the goal.
- Duplicate-evidence streaks auto-park the repeated approach and continue with a pivot instead of pausing. Reasoning-budget expiry cancels the current reasoning line and auto-pivots while the goal stays ACTIVE.
- Legacy internal pauses (`duplicate-evidence`, `critic-park`, `critic-pivot`, `reasoning-stalled`) are auto-resumed by the controller. Human resume is required only for external blockers or exhaustion.
- `budget.autoContinue: true` with `maxContinuations` performs bounded controller-owned budget extension and records `autoContinueHistory`.

## Gate policy

- The controller does not add a new gate before checking existing predicates. The terminal path is canonical.
- `update_goal blocked` is allowed only when the canonical evaluator returns `UNBLOCK_REQUIRED` and the blocker has concrete root cause, evidence, whyUnresolvable, waitingOn and resolutionTest. Broad blocked allowlists are removed.
- External freshness/research sources must be http(s), arxiv or doi; local notes alone do not clear freshness or blocker research.

## Knowledge growth

- The main skill is a control plane. Operational incident detail belongs in `skills/references/*.md` with trigger/scope/source/lastVerified/supersedes/owner/layer metadata.
- The `dsh-knowledge-distiller` bundle enforces write-time main/reference routing: main-layer skills reject operational incident prose and oversized appends with `ROUTE_TO_REFERENCE`.
- Keep the main skill under the 15k-character soft budget and below the 20k-character emergency ceiling; move detail to a reference instead of growing the main skill.

## Operational notes

- Tests: `node bundles/dsh-long-run-campaign/test.mjs` (run from the repository root).
- Reload the bundle with `plugin_manager` (`set_plugin` on the exact include entry); do not restart DSH.
- Full implementation detail: [docs/DETAIL.md](docs/DETAIL.md). The companion knowledge bundle lives in `bundles/dsh-knowledge-distiller`.
