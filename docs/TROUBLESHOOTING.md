# Troubleshooting

First checks, in order:

1. `dsh --version` matches `^0.3.0-rc.4`.
2. `plugin_manager list_plugins` shows `long-run-campaign`, `knowledge-distiller` and `goal-max-tokens-recovery` enabled.
3. The skill catalog lists `long-run-campaign`, `long-run-campaign-brief`, `long-run-goal-marker-binding`, `subagent-delegation-policy` and `knowledge-curation-integrity`.
4. `node tools/check-skill-catalog.mjs` and `node tools/check-repo-hygiene.mjs` exit `0`.
5. A fresh session was started after installation (or the bundle was reloaded with `plugin_manager set_plugin`).

## Installation

**`install_bundle` fails with a compatibility error.** The bundle's `engines.dsh` does not match your DSH version. Install the matching kit release or update DSH.

**`install_bundle` reports `already-installed`.** The package is already in this profile. Remove it first (`remove_bundle`), then install again.

**Installation reports `applied` but the tool or skill is missing.** Open a new session. For skills, confirm they were copied to `$DSH_HOME/skills` and not only into the repository.

**The Plugins page does not list the bundle.** Use **Plugins → Add plugin** and choose the bundle's own directory (`bundles/dsh-long-run-campaign`, etc.), not the repository root.

## Campaign setup

**`LONG_RUN_SKILL_NOT_LOADED`.** Load the `long-run-campaign` skill with the `skill` tool before creating the goal or writing RUNSTATE. A suggestion in the prompt is not proof that the skill was loaded.

**`RUNSTATE_MISSING`.** The controller looks for `<workspace>/.dsh/longrun/<campaignId>.json`. Create it in the setup turn after `create_goal`.

**Preflight never attaches (`preflightCount` stays 0).** The `create_goal` objective is missing the exact marker `[long-run:<campaignId>]`. See `long-run-goal-marker-binding`. A missing marker cannot be repaired with `update_goal edit` during an automatic goal round; end the round and reconcile with a fresh goal or follow the skill's procedure.

**`LEGACY_SCHEMA` or `CONTRACT_VERSION_REQUIRED`.** RUNSTATE must be `schemaVersion: 3` and `contractVersion: 1`. Older states are rejected; recreate the state or use the explicit migration path.

**`MIGRATION_REVIEW_REQUIRED`.** A migrated state must be reviewed and validated before use.

**`STATE_INCONSISTENT`.** Compare `state.round` with the live goal (`goal.roundsStarted`, `goalRoundWatermark`, `goalRoundOffset`) and with the latest `roundLog` entry. Do not hand-edit a round counter to silence the error.

**`ROUNDLOG_INTEGRITY_REQUIRED`.** Each `(round, approach)` pair must be unique, the latest `roundLog.round` must equal `state.round`, and there must be no gaps. A baseline above 1 needs `roundLogBaselineProvenance`.

## During a campaign

**`DUPLICATE_EVIDENCE`.** The same evidence fingerprint repeated. Record new evidence; a duplicate streak auto-parks the repeated approach and pivots.

**`CLAIM_EVIDENCE_REQUIRED` / `OBJECTIVE_EVIDENCE_REQUIRED`.** The round claims progress without structured evidence. Add `progressEvidence`, `newEvidence`, and `objectiveCriterionAdvanced` only when a criterion truly advanced.

**`FAILURE_HARVEST_REQUIRED`.** The latest round lacks a valid knowledge action or `knowledgeTarget` / `knowledgeEvidence`. Use one of the six verbs and link the target.

**`RESEARCH_REQUIRED` / `FRESHNESS_REQUIRED`.** External research is due or `methodFreshness.round` is stale. Use real http(s), arXiv or DOI sources; local notes alone do not satisfy this gate.

**`STRATEGY_REVIEW_REQUIRED` / `STRATEGY_CRITIC_REQUIRED`.** The `strategyReview` block is missing or incomplete. Fill `objectiveGap`, `currentEvidence`, `untestedSurfaces`, `highestLeverageTest`, `expectedDecisionValue`, `killCriteria` and `nextApproachSeed`.

**`DOMAIN_ADAPTER_INCOMPLETE`.** `domainAdapter` needs non-empty `impactClasses`, `surfaceTaxonomy`, `proofRequirements`, `escalationMatrix`, `knownDuplicateGate` and `successCriteria`. These are domain-neutral placeholders you fill for your task.

**`ORDER_AUDIT_INCOMPLETE` / `COVERAGE_AUDIT_INCOMPLETE`.** `orderMatrix` and `coverageMatrix` must contain exactly the 37 orders, with non-empty evidence. Generic duplicated N/A evidence is rejected.

**`PARENT_WORK_INVALID` / `PARALLEL_PLAN_STALE` / `PARALLEL_TASKS_MISSING`.** Align `parallelPlan` with the current round: `round` equals `state.round`; `tasks` lists active or untested approach ids; `parentWork` is `null` or an active approach that has a current-round `roundLog` entry.

**`WAIT_WITHOUT_ACTION` / `WAIT_TIMEOUT_TOO_LONG`.** Do not call `wait_agent` twice in a row; process the result or do another action first, and use at most `state.waitPolicy.maxWaitMs`.

**`CANONICAL_BLOCK_DENIED`.** `update_goal blocked` is accepted only when the canonical evaluator returns `UNBLOCK_REQUIRED` and the blocker has a concrete `rootCause`, `evidence`, `whyUnresolvable`, `waitingOn` and `resolutionTest`. Internal novelty or critic limits are not external blockers.

**`CAMPAIGN_NOT_COMPLETE`.** `update_goal complete` is allowed only on `DONE_READY`. Check the returned code and reason, fix the state or evidence, and retry.

**A critic is requested too early.** The critic is a closure gate, not a progress reporter. Finalize the round, RUNSTATE, metrics and artifact hashes before calling it. If the verdict is `continue`, remediate every finding and call a fresh critic once. Re-calling after remediation is expected and is not an external blocker.

**`ROUTE_TO_REFERENCE` from `knowledge curate`.** You tried to append operational detail (Evidence:/Incident:/Round N/test.mjs:12/validation/…) or more than 3,000 characters to a `metadata.layer: main` skill. Put the detail in `references/<topic>.md` and add a one-line pointer in main.

**`knowledge` tool missing.** The `dsh-knowledge-distiller` bundle is not enabled or the session predates installation. Check `plugin_manager list_plugins`, then open a new session.

## Knowledge ledger and audits

**`adopt-skills` says the ledger has an invalid shape.** Do not edit the ledger by hand. Inspect it, restore a backup if needed, and let the distiller recreate a valid one (a corrupt or future-version ledger is intentionally not treated as empty).

**`check-skill-catalog --installed` reports `ledger lastChangeHash does not match`.** The skill file changed outside the lifecycle (or after an edit). Run `node tools/adopt-skills.mjs` to adopt the new file state, or use the `knowledge curate` flow so the change is recorded with hashes.

**`check-skill-catalog` reports `main exceeds soft threshold 15000`.** Split operational detail into a reference, link it from the main skill, and keep the invariant in main.

**A skill does not appear in the catalog.** Check YAML frontmatter: values containing `: ` must be quoted, and duplicate keys (for example two `metadata.layer` entries) can invalidate the file. Re-run `node tools/check-skill-catalog.mjs`.

## Reloading

Use `plugin_manager` `set_plugin` for a reload; do not restart the shared DSH process from an agent turn. Disabling the knowledge bundle via `set_bundle enabled=false` can remove the active preset and its tools — do not use that as a reload shortcut.

## Still stuck?

Open an issue with: DSH version, OS, Node version, the exact error code, the relevant part of RUNSTATE (redact private data), and the output of `node tools/check-skill-catalog.mjs`.
