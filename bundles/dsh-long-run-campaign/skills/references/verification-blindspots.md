---
trigger: claiming a gate is FIXED or a proof is green
scope: long-run-campaign verification and closure
source: field lessons from long-run campaign reviews
lastVerified: 2026-12-29
supersedes: none
owner: long-run-campaign
metadata:
  lifecycle: strengthen
  layer: reference
---
# Verification blind spots and anti-regression playbook

Load this when claiming a long-run or self-improvement gate is FIXED, when a proof/audit is green, or before writing a new regression suite.

## Why previous enbug/degradation checks missed defects

1. **Synthetic fixture bias.** Tests used `makeState()` assumptions and legacy-shaped fields; production RUNSTATE had different shape and legacy branches. Tests therefore pinned the bypasses.
2. **Gate-unit tests, not transition tests.** Tests checked one predicate's return value, but not pre-step auto-completion, update_goal guard, pause/exhausted, route recovery, and paused state together. Multiple evaluators diverged.
3. **Early-return masking.** `completionAuditProblems` returned `[]` unless goal was already complete; `paused` skipped preflight; a later gate masked an earlier one. A green path did not exercise the guard.
4. **Existence-only evidence.** Non-empty arrays/strings/booleans/generic evidence were accepted as proof. `criteriaEvidence` arrays, `orderMatrix` rows, `independent:true`, and sourceArtifact were self-attested.
5. **Stale proof artifacts.** A status-equivalence check re-read old proof text/state while the executable proof now exits 1. Exit code, proof mtime, and scenario results were not checked together.
6. **No mutation sensitivity.** Removing the fix often left tests green; failures sometimes came from syntax errors or unrelated content mismatches, not the target guard.
7. **Auxiliary path omission.** Watchdogs, dispose, `subagent_fork`, arbitrary approach IDs, old parallelPlan.round, freshness horizon defaults, token budget accumulation, and tool-failure accounting had no tests.
8. **Concurrency and fault injection absent.** Ledger read-modify-write races, writeLedger failure after file write, corrupt ledger reset, and retry after inbox append failure were untested.
9. **Curation correctness untested.** YAML injection, metadata block deletion, CRLF retire, retired-entry reactivation, content+append loss, no-op organize, and stale hash/drift had no round-trip tests.
10. **Derived values duplicated.** metrics.acceptanceCriteriaSatisfied/newDeliverables and pauseReason/status were stored independently; tests didn't assert canonical derivation.
11. **Fixed cap mistaken for lifecycle management.** 15k chars was an arbitrary tripwire; main/reference routing, trigger metadata, dedupe/supersede/retire, and retrieval cost were not enforced.
12. **Documentation claims drifted from code.** A fix marked FIXED was later undone by an edit that reintroduced legacy branches or size growth.
13. **No full code-path inventory.** Functions and the 37 orders were not mapped to tests; orderMatrix accepted generic inherited evidence.
14. **No true provenance.** sourceArtifact was reconstructed from review fields and `verified:true` was set manually; this is circular, not an original subagent artifact.

## Mandatory anti-regression protocol

- Start from a real completed RUNSTATE; make a temp copy and prove the baseline transition first.
- Mutate one input per probe and run every transition path: pre-step auto-complete, update_goal complete, pause/exhausted, route recovery, paused-state validation.
- For each guard, add a negative fixture that violates only the target invariant. Revert only that guard in a temp copy and require an AssertionError, not a syntax error or unrelated mismatch.
- Test default-on (flags omitted), explicit opt-out, legacy rejection, and cross-gate ordering.
- Validate derived values against their source: criteria met count from criteria statuses; deliverable count from deliverables; round from goal/roundLog.
- Validate provenance by reading the original immutable subagent artifact/hash, not a reconstructed JSON; require non-empty findings/actions.
- Test aux paths: watchdog arm/expire/dispose, subagent and subagent_fork accounting, arbitrary ID formats, stale parallelPlan, missing freshness horizon, cumulative token budget, failed tool accounting.
- Fault-inject ledger: corrupt JSON, future version, concurrent writes, file-write success + ledger-write failure, retry after inbox failure.
- Round-trip test curation: YAML escaping/injection, metadata preservation, CRLF, retired reactivation, content+append rejection, no-op organize, hash equality.
- Rerun executable proofs and check exit code + mtime; never cite stale proof text or a status-equivalence script alone.
- Recompute all order rows from actual tests; generic/inherited evidence is invalid. Any mix of verified, partial and not_verified that is not fully verified means not done.
- After every skill curation: check main/reference routing, budget, headings, stale terms, and actual token load. Keep main thin; operational detail belongs in reference.
