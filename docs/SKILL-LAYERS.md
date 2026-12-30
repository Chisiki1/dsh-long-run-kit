# Two-layer skill catalog

The catalog separates **main skills** from **references** so that routine loading stays small without discarding useful detail. The split is a retrieval and governance model, not merely a directory convention: each layer has its own metadata, size, and verification contract.

## Layer responsibilities

| Layer | Role | Appropriate content |
| --- | --- | --- |
| `main` | Control plane for the skill | Stable triggers, cross-incident invariants, decision rules, concise procedures, safety checks, and links to references |
| `reference` | On-demand detail | Operational research, incident-specific analysis, long examples, source-heavy explanations, and detailed output interpretation |

A main skill should let an agent decide what to do and which detail to load. It should not carry every observation that motivated the rule. A reference can be long and specific because it is loaded only when its trigger matches, but it must not hide a rule that is required for every use of the main skill.

Use `skills/<skill-name>/SKILL.md` for the main skill and `skills/<skill-name>/references/<topic>.md` for its references. The main file must link every reference using a relative Markdown link. This makes the complete detail set discoverable and allows the catalog audit to detect missing or orphaned links.

## Metadata contract

A main skill declares its layer in frontmatter:

```yaml
---
name: example-skill
description: "A concise description of the reusable procedure."
whenToUse: "Load when the matching task trigger is present."
metadata:
  lifecycle: strengthen
  layer: main
---
```

Every reference declares `metadata.layer: reference` and all six reference fields:

```yaml
---
name: example-reference
trigger: "Load when the detailed procedure or source analysis is needed."
scope: "The specific topic covered by this reference."
source: "The source or authority used for the claims."
lastVerified: "YYYY-MM-DD"
supersedes: "none"
owner: "Responsible person or role"
metadata:
  layer: reference
---
```

The fields have distinct meanings:

- `trigger` tells the agent when to load the reference.
- `scope` states its coverage and boundaries.
- `source` makes the origin of the detail inspectable.
- `lastVerified` records when the source and procedure were last checked; replace the placeholder with a real verification date during maintenance.
- `supersedes` identifies replaced detail, or explicitly records that there is none.
- `owner` assigns review responsibility.

Quote YAML scalar values containing `: `, and never repeat a key such as `metadata.layer`. Invalid or ambiguous frontmatter can make an otherwise ledger-valid skill disappear from the live catalog. After frontmatter changes, check both parsing and live-catalog visibility.

## Size budgets

Main skills have a **15,000-character soft budget** and a **20,000-character emergency ceiling**.

- Below the soft budget, add only concise, reusable control-plane material.
- At or above the soft budget, split operational detail into references before adding more prose.
- At the emergency ceiling, stop expanding the main file. Preserve the invariant in main and move detail to a reference immediately.

The budget is not a target length. A short main skill is preferable when it preserves the decision rules and links. References do not justify removing essential safety or verification rules from main.

## Write-time routing guard

The knowledge distiller checks `curate` input before writing. When the destination file resolves to `metadata.layer: main`, the guard examines the non-empty `append` or `content` candidate. It returns `ROUTE_TO_REFERENCE` when either condition is true:

1. The candidate contains operational markers: a line starting with `Evidence:`, `Incident:`, or `Round N` (where `N` is a number); a location such as `test.mjs:12`; or a `validation/...` path-shaped reference.
2. The candidate exceeds **3,000 characters**.

The rejection means that the material belongs in an on-demand reference. Put the operational detail there, then curate the main skill with only the cross-incident invariant and, when needed, a one-line link to that reference. The guard applies to both append and full-body replacement candidates; it does not make `content` and `append` safe to combine. Additive changes still use `append` only.

The guard does not apply to a file whose layer is not `main`, and it is not a substitute for editorial judgment or the repository audit. Detail without one of the literal markers can still belong in a reference.

## Ledger contract

A catalog file becomes managed only when its ledger record is complete and agrees with the file. The core fields are:

- `managed`: `true` when the lifecycle owns the record;
- `version`: a positive integer, incremented according to the curation contract;
- `lastChangeHash`: SHA-256 of the current skill file, updated after a real change;
- `changeHistory`: a non-empty history recording adoption or curation changes and their evidence.

Directly authored skills also need an active status and adoption evidence. For `improve` and `strengthen`, require a real file change and matching before/after hashes. For consolidation, require `supersededBy`; for retirement, require a supported `reasonCode` and evidence. Always read the file and ledger back after curation rather than trusting a success response.

## Adopting pre-existing skills

Existing files should not be treated as managed merely because they are visible in a directory. Inventory them, validate frontmatter, assign `main` or `reference`, add missing reference metadata and links, and split oversized main files before adoption.

Run:

```sh
node tools/adopt-skills.mjs
```

This adopts installed skills into the ledger with `version=1`, the current file hash, and an initial `changeHistory` entry. Review the adoption output and resolve rejected or ambiguous files instead of editing the ledger to hide them. Adoption establishes the baseline; later changes still go through the six-verb lifecycle.

## Audits

Audit repository files with no arguments:

```sh
node tools/check-skill-catalog.mjs
```

This is the repository gate for layer metadata, required reference fields, main-to-reference links, size budgets, YAML hazards, and ledger version/hash/history consistency.

Audit installed copies against the ledger with:

```sh
node tools/check-skill-catalog.mjs --installed
```

Use this mode to detect installed-file drift and disagreements between the live skill bytes and `lastChangeHash`. After either audit, also confirm that active skills appear in the live catalog and that retired or consolidated skills are not exposed as active. A clean ledger alone does not prove catalog visibility.

## Splitting an oversized main skill

1. **Extract the invariant.** Keep the stable trigger, decision rule, safety check, and verification requirement in main.
2. **Identify movable detail.** Move operational narratives, long examples, detailed source analysis, and bulky transcripts into one or more reference files.
3. **Complete reference metadata.** Set `metadata.layer: reference` and provide `trigger`, `scope`, `source`, `lastVerified`, `supersedes`, and `owner`.
4. **Link every reference.** Replace each moved section with a one-line pointer such as `For the detailed procedure, see [Topic](references/topic.md).`
5. **Recheck main.** Confirm that it is below the soft budget and still contains every rule required for safe routine use.
6. **Update management state.** Use the lifecycle for changes, or adopt a pre-existing skill if it has no ledger baseline. Ensure version, hash, and history match the resulting files.
7. **Run both verification levels.** Run the repository audit, use `--installed` when installed copies are involved, and inspect live-catalog visibility after frontmatter changes.

Do not replace a rule with a vague phrase such as “see the notes.” The pointer must name the exact reference, and the main skill must retain enough information to decide when that reference is needed.

## Review checklist

Before calling the catalog managed, confirm:

- every main skill has `metadata.layer: main`;
- every reference has the complete reference metadata contract;
- every reference is linked from its main skill;
- main files respect the soft budget and emergency ceiling;
- operational or oversized curate input is routed to references;
- ledger `managed`, `version`, `lastChangeHash`, and `changeHistory` agree with the files;
- frontmatter parses without duplicate keys or unquoted `: ` hazards;
- repository and installed audits pass where applicable;
- the live catalog exposes exactly the intended active skills.
