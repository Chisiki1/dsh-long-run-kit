# Knowledge distiller

Use this skill when work produces knowledge worth keeping.

Tool failures and likely user corrections may already be auto-captured in the inbox. Use the `knowledge` tool to distill or curate them when appropriate.

1. **Capture** the insight with `knowledge` using `action: "capture"`.
   - Record the trigger, the reusable knowledge, and evidence.
   - Do not interrupt the main task to write a polished document.
2. **Distill** the captured knowledge with `knowledge` using `action: "distill"`.
   - Choose a narrow, reusable skill name.
   - Write a concise `whenToUse` trigger.
   - Include only the procedure, pitfalls, and verification that future work needs.
3. **Curate** the skill with `knowledge` using `action: "curate"`.
   - Use one of the six lifecycle verbs: Use (`keep-using`), Improve, Strengthen, Consolidate, Organize, Retire.
   - Retire or consolidate skills that are outdated, duplicated, or no longer useful.
   - `retire` requires an evidence-based `reasonCode`: duplicate, replaced, obsolete, incorrect, harmful, or value-below-cost. Never retire merely for age or zero use. The ledger stores `retirementReview` and exposes candidate signals from `outcomeCounts`.

Keep the skill catalog small and high-signal. Prefer improving an existing skill over creating a near-duplicate.


## v5 self-improvement

- Hub/catalog coverage and dynamic skill search (`knowledge-search`).
- Skill evals: `knowledge-eval` records with/without and held-out results; snapshot exposes evalSummary/causalOutcome.
- Curation versioning: version/changeHistory and heading-loss/duplicate-heading rollback guards.
- Lifecycle: useCount reconciliation from outcomeCounts; legacy retirementReview backfill; expanded retire candidates.
- Admission gate: overlapping name/description/whenToUse requires strengthen/improve/consolidate.
- Freshness/research: `knowledge-freshness` and `knowledge-research` commands; researchNeeded auto-signals and snapshot fields.
- No universal fixed thresholds; explicit state and evidence drive decisions.

## Execution contract and failure harvest

Before finishing a substantial turn, check the original objective, its acceptance criteria, and the last verified result. Terminal states are DONE, BLOCKED, and CONTINUE; DIAGNOSED or REPORTED_MISTAKE is not a terminal state. If the objective is not met and no concrete blocker exists, continue to fix and verify. If blocked, record the attempted alternatives, exact error, waitingOn, and resume condition. A root cause is not a conclusion until it has an evidence test and a next action.

Harvest both success and failure. Failure candidates include claim/verification contradictions, skipped migration/test/verification, misdiagnosed tool failures, repeated failed attempts, objective drift, and unnecessary GUI or restart. Do not say there is no failure candidate without checking these. Capture reusable failures as kind blocker and make an explicit six-verb lifecycle decision. Prefer strengthening the existing skill with a real file change over adding a near-duplicate. A declaration without an artifact (file change, test, capture ID, execution result) or a concrete blocker is not completion.

## Hard guards

Do not use `plugin_manager set_bundle enabled=false` as a reload shortcut: it can remove the active preset and its tools. Use `set_plugin` for reload. Do not stop or restart the shared DSH process from an agent turn; it interrupts other sessions. A process-wide restart requires explicit user approval and a user-operated action. Use the tool availability check in the request header before claiming a tool is unavailable.


## Ledger and skill-file safety invariants

- A ledger mutation is a transaction: lock or serialize read-modify-write; do not write a skill file before the ledger commit can succeed. On ledger failure, roll back file and ledger together.
- Never treat corrupt/unreadable/future-version ledger as empty. Fail closed or restore a backup; use atomic temp-file + rename writes.
- `distill` must use the same version/hash/changeHistory transaction as `curate`; reject overwriting an unmanaged SKILL.md.
- Escape YAML frontmatter values; preserve sibling metadata fields; handle CRLF in retire/consolidate; reject content+append replacement loss.
- Retired/consolidated entries must not silently become active with invocation flags still hidden; validate supersede targets and merge real content/evidence.
- Reconcile must refresh live metadata and compare on-disk sha256 with lastChangeHash; external drift must be reported.
- Knowledge growth is managed by main/reference routing, trigger metadata, dedupe/supersede/retire lifecycle, and measured retrieval cost, not only by a fixed character cap. Keep main thin; incident detail belongs in reference.
- A green budget/status check is not proof: use real-state mutation probes, revert simulations, and executable proof exit codes/mtimes.

## New-skill admission and catalog governance

- New skills enter through capture → distill → curate. If a skill is authored directly, immediately adopt it into the ledger with `status: active`, `managed: true`, a positive `version`, `lastChangeHash` equal to the current file SHA-256, and a non-empty `changeHistory`/evidence entry. A catalog file without version/hash is not managed.
- Every new/main skill declares `metadata.layer: main`. Operational detail, research and incident history belong in `references/*.md` with `trigger`, `scope`, `source`, `lastVerified`, `supersedes`, `owner`, `metadata.layer: reference`; main links every reference.
- Keep main under the 15k-char soft threshold and 20k emergency ceiling. Split before adding more operational detail.
- Run `node tools/check-skill-catalog.mjs` after creating or editing a layered skill; it must be green before calling the skill managed.
- Auto-captured blockers are candidates, not obligations: a single weak or one-off tool error stays pending.
