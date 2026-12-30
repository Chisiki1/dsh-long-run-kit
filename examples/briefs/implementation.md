# Starter brief — implementation or migration

Use this template when the campaign should deliver a working change with tests and a rollback path. Replace the placeholders and keep the `[long-run:<campaignId>]` marker in the objective.

```text
[long-run:<campaign-id>] ロングランして。

Goal: <one concrete change that must work end to end>

Acceptance bar (all must hold):
- The explicit acceptance tests below pass (paste the commands or the test ids).
- Existing tests, type checks and lint stay green.
- Backward compatibility is preserved, or the breaking change is called out with a migration path.
- A real-state smoke test exercises the change outside the unit-test fixture.
- Rollback or revert procedure is documented and, where practical, rehearsed.
- Deliverable: the change itself, TEST-REPORT.md (commands, exit codes, output summary),
  MIGRATION-NOTES.md and a diff summary.

Acceptance tests:
- AC-1: <test or command>
- AC-2: <test or command>
- AC-3: <test or command>

Honest fallback: a partial change with a precise remaining-work list. Never claim completion on a
green subset. A partial result is acceptable only after the remaining work is enumerated with
reproducible next steps.

Adaptive depth floor (defaults, not quotas):
- Map the affected call paths and their existing tests before editing.
- For each risky area, name the failure mode, the test that would catch it, and the result.
- If a method stalls, switch from hypothesis-first to a different method (differential test,
  property-based test, coverage/mutation probe, static analysis, reproduction on real state).
- Do not add unrelated refactors to look busy.

Setup turn:
- Load long-run-campaign, long-run-campaign-brief and the implementation adapter in
  references/domain-adapters.md.
- Create the goal with the exact [long-run:<campaign-id>] marker, initialize RUNSTATE
  schemaVersion 3, seed skill bindings, end the turn.

Deliverables:
- .dsh/longrun/<campaign-id>.json
- the working change (diff)
- TEST-REPORT.md, MIGRATION-NOTES.md
- a fresh independent critic verdict artifact

Safety: no force-push, no destructive data migration, no production deployment or external
submission without explicit user approval. Prefer a separate branch or worktree.
```

## Notes

- Write acceptance tests that fail before the change and pass after it. A green subset is not completion.
- Keep the diff reviewable. If the work splits into independent file sets, follow `subagent-delegation-policy` and record the `parallelPlan`.
- Record a rollback rehearsal when the change touches state or data.
