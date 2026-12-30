# Smoke campaign brief

A deliberately small campaign that exercises the whole loop once. Copy this text into a fresh DSH session after installing the kit (see [docs/INSTALL.md](../../docs/INSTALL.md)).

Before running it, confirm that `long-run-campaign` and `long-run-campaign-brief` are in your skill catalog. Replace `<KIT>` with the absolute path of your `dsh-long-run-kit` checkout.

---

```text
[long-run:smoke-check-001] ロングランして。

Objective: verify that the installed dsh-long-run-kit checkout is healthy and report the result.

Target: the dsh-long-run-kit checkout at <KIT> (read-only; do not modify any file in it).

Acceptance bar (all must hold):
- `node tools/run-tests.mjs` exits 0 and reports all three bundle test suites passed.
- `node tools/check-skill-catalog.mjs` exits 0 with "ok": true.
- `node tools/check-repo-hygiene.mjs` exits 0 with "ok": true.
- `SMOKE-REPORT.md` in the current workspace records each command, its exit code, the summary line, and the SHA-256 of:
  bundles/dsh-long-run-campaign/index.js, bundles/dsh-knowledge-distiller/index.js and
  bundles/dsh-goal-max-tokens-recovery/index.js.
- A short verdict: HEALTHY or UNHEALTHY, with the failing evidence if unhealthy.

Honest fallback: if the environment cannot run Node or the checkout is missing, stop after
proving that with the exact command, exit code and error output; report ENVIRONMENT-BLOCKED
with what would be needed to resume. Do not report HEALTHY on partial checks.

Setup turn:
- Load the `long-run-campaign` skill with the skill tool (and `long-run-goal-marker-binding`).
- Create the goal whose objective begins with the exact marker [long-run:smoke-check-001].
- Initialize .dsh/longrun/smoke-check-001.json with schemaVersion 3, contractVersion 1, the
  returned goalId and a fresh cycleId. Fill the required v3 blocks: objective, acceptanceCriteria
  (use the five acceptance bullets as AC-1..AC-5), domainAdapter, strategyReview, approaches,
  budget, orderMatrix, coverageMatrix, skillCalls, skillCallBindings.
- Use a single approach (for example `SMOKE-VERIFY`) that runs the three commands and writes the report.
- End the setup turn. Do not run the commands, spawn subagents or research in setup.

Goal rounds:
- Start from the controller preflight NEXT_ACTION.
- Do the work, write SMOKE-REPORT.md, append a roundLog entry with progressEvidence, newEvidence,
  reflection, a knowledgeAction (use keep-using or capture; do not force a new skill for this smoke),
  knowledgeTarget and knowledgeEvidence.
- For the 37 order invariants: verify the ones this smoke actually exercises, and mark the rest
  not_applicable with a specific one-line justification. Do not copy one generic evidence string
  into every row.

Closure:
- When AC-1..AC-5 are met, finalize RUNSTATE, metrics and evidence hashes.
- Spawn a fresh independent critic subagent. Give it the RUNSTATE path, SMOKE-REPORT.md path and
  the artifact hashes; ask it to return a verdict (`ready` on the candidate path, `complete`, or
  `continue`) as a JSON artifact. Save the artifact and record it in subagentResults with
  sourceArtifact and artifactSha256.
- If the verdict is `continue`, fix every finding and call one fresh critic again.
- Call update_goal complete only after the canonical evaluator would return DONE_READY.

Deliverables:
- .dsh/longrun/smoke-check-001.json (RUNSTATE, final status DONE)
- SMOKE-REPORT.md
- the independent critic verdict artifact
- a final message stating HEALTHY or UNHEALTHY and pointing to the evidence files.

Safety: do not modify files under <KIT>, do not run destructive commands, do not send anything externally.
```

---

Expected outcome: the RUNSTATE reaches `DONE` after a small number of goal rounds, `SMOKE-REPORT.md` exists with three passing commands and three hashes, and an independent critic artifact is recorded. If the controller returns a missing-field code, see [docs/TROUBLESHOOTING.md](../../docs/TROUBLESHOOTING.md).
