---
name: knowledge-curation-integrity
description: "Verify six-verb curation through real file changes, hash evidence, lifecycle controls, and a layered skill catalog."
whenToUse: "When implementing, reviewing, or auditing skill curation, admission, retirement, or main/reference organization."
metadata:
  lifecycle: strengthen
  layer: main
---

# Knowledge curation integrity

A lifecycle record is not proof that knowledge was curated. The skill file, its metadata, and the management ledger must describe the same real change. Treat a success message as a request to verify, not as verification itself.

## The six-verb contract

The lifecycle verbs are Use (`keep-using`), Improve (`improve`), Strengthen (`strengthen`), Consolidate (`consolidate`), Organize (`organize`), and Retire (`retire`). Each verb has a distinct obligation:

- **Use** records that the existing skill was applied. Do not manufacture a file edit merely to make use look more substantial.
- **Improve** and **Strengthen** require at least one real skill-file change. Never accept `content`, `append`, `description`, or `whenToUse` and then silently ignore it.
- **Organize** changes structure, naming, links, or metadata without losing the skill's reusable meaning. Verify every moved or renamed reference.
- **Consolidate** requires a valid `supersededBy` target. Preserve unique reusable content in the target, then retire the source rather than leaving two competing skills active.
- **Retire** requires both an evidence-based `reasonCode` and non-empty `evidence`. Age or lack of use alone is not sufficient grounds.

Prefer improving an existing skill over creating a near-duplicate. A captured candidate is not automatically a new skill; weak or one-off candidates may remain pending until a reusable pattern is established.

## File mutation and hash evidence

For additive `improve` or `strengthen`, pass `append` only. Use `content` only when the intent is a complete body replacement. **Never combine `content` and `append` in one curate call**: replacement-plus-append semantics can erase the prior body while appearing to succeed. Update `description` or `whenToUse` in frontmatter when the trigger or scope changes.

For every intended mutation:

1. Read the current skill file and compute its SHA-256 before the call.
2. Apply exactly one body mode: append or full replacement.
3. Read the resulting file back and compute its SHA-256 after the call.
4. Require the before and after hashes to differ when a change was requested; a no-op must fail rather than produce a success record.
5. Store the hash transition as change evidence and compare the after hash with the ledger's `lastChangeHash`.
6. Confirm that `version` and `changeHistory` advanced according to the curator's contract.

Do not trust a ledger entry without the corresponding file bytes, and do not trust a changed file without the corresponding ledger entry. If the ledger commit fails, roll back or restore both sides before retrying. Recovery must begin from a verified prior copy and hash, not from a possibly truncated prompt rendering.

## Consolidation and retirement

Before consolidation, resolve `supersededBy` to an existing, eligible target and reject missing targets, self-reference, and ambiguous replacements. Move unique procedures, pitfalls, and reference links into the target before hiding the source. The source remains in the ledger with its supersession relationship so later readers can trace the decision.

Retirement must record why the skill is duplicate, replaced, obsolete, incorrect, harmful, or otherwise below the value of keeping it active, using the curator's supported `reasonCode` vocabulary. Attach concrete evidence for that decision. Mark the skill non-invocable in its file and retain its ledger record; never silently delete the file or erase its history. A retired or consolidated skill must not remain visible as an active invocable skill.

## Verify after every curate

After every curate operation, verify both artifacts independently:

- Read the skill file and confirm the requested body or frontmatter change is present.
- Parse frontmatter and check that lifecycle, invocation flags, layer, and sibling metadata are coherent.
- Recompute SHA-256 and compare it with `lastChangeHash`.
- Check ledger status, positive version, non-empty change history, supersession target, and retirement review where applicable.
- Confirm the live catalog state: active skills are discoverable, while retired or consolidated sources are not offered as active skills.

Exercise negative paths as well as the happy path. No-op changes, missing files, unknown targets, invalid `supersededBy`, missing retirement evidence, and invalid frontmatter must fail closed. A green success response without these checks is incomplete.

## Admit new skills through the lifecycle

The preferred admission path is `knowledge` capture, then distill, then curate. Capture records the reusable trigger and supporting material; distill creates a narrow skill with a precise `whenToUse`; curate establishes its managed lifecycle state. Do not silently drop a `SKILL.md` into a catalog and call it managed.

If a skill is authored directly as a migration or recovery action, adopt it immediately. Its ledger entry must have `status: active`, `managed: true`, a positive `version`, `lastChangeHash` equal to the current file SHA-256, and a non-empty `changeHistory` entry with adoption evidence. A file without version, hash, and history is present on disk but is not yet managed.

## Main and reference layers

Every main skill declares `metadata.layer: main`. The main layer is the control plane: stable triggers, cross-incident invariants, decision rules, short checklists, and pointers to detail. It should remain useful without loading a long operational history.

Operational research, incident narratives, long examples, source-heavy analysis, and detailed command transcripts belong in `references/*.md`. Every reference declares `metadata.layer: reference` and provides all required metadata:

- `trigger`: when the reference should be loaded;
- `scope`: what it covers and, where useful, what it excludes;
- `source`: the origin or authority for its claims;
- `lastVerified`: when the source and procedure were last checked;
- `supersedes`: the reference it replaces, or an explicit none value;
- `owner`: the person or role responsible for review.

The main skill must link every reference with a readable relative Markdown link. Do not leave orphaned detail files or hide essential rules only in references. Keep main below the 15,000-character soft budget and never above the 20,000-character emergency ceiling. At the soft budget, move detail to a reference and leave a one-line pointer; at the emergency ceiling, stop adding prose and split before further curation.

## YAML and live-catalog visibility

Hash and size checks cannot compensate for invalid YAML. Quote `description`, `whenToUse`, and other scalar values containing the exact sequence `: `. Never duplicate a key, including nested keys such as `metadata.layer`; a parser may accept the last value silently or reject the whole file. Preserve sibling metadata when updating lifecycle or layer, and handle line endings consistently.

After any frontmatter edit, parse the file and confirm that the skill appears in the live catalog with the expected description and invocation state. A ledger-valid file can still disappear from the catalog when its frontmatter is malformed. Conversely, an unknown-skill error is a catalog-health signal to investigate, not proof that the skill was retired or that the lifecycle tool is broken. Verify file metadata, ledger state, and live visibility before recording a conclusion.

## Completion checklist

A curation task is complete only when the intended file change is present, before/after hashes and ledger history agree, lifecycle-specific requirements are satisfied, reference links and size budgets pass, frontmatter parses without duplicate keys, and the live catalog reflects the result. If any check fails, report the concrete mismatch and repair it instead of claiming success from the ledger alone.
