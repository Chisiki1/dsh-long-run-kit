# dsh-knowledge-distiller

Self-improvement bundle for DeepSeek Harness (DSH): capture work insights, distill them into on-demand skills, and curate them with a six-verb lifecycle.

## What it adds

- A single `knowledge` tool with `capture` / `distill` / `curate` actions.
- Automatic capture candidates: failed tool calls and likely user corrections are recorded in a local inbox (`knowledge/inbox.jsonl`) by hooks on tool results and agent pre-step events.
- `research-first`: after the same call fails twice, a short reminder is injected; a third identical call is blocked by a guard.
- A six-verb lifecycle for skills: use (`keep-using`) / improve / strengthen / consolidate / organize / retire. Retire and consolidate hide the skill from the catalog.
- A ledger (`knowledge/ledger.json`) that records usage, versions, hashes, change history, evals and retirement reviews.
- Write-time main/reference routing: a main-layer skill rejects operational incident prose and oversized appends with `ROUTE_TO_REFERENCE`.
- A **Self-improve** view in the conversation header and a compact signal line in the composer dock. These are UI-only and add nothing to model context.

## How the loop works

1. Work normally. Tool failures and likely user corrections become inbox candidates.
2. `knowledge` `action: "capture"` records a reusable insight (trigger, content, evidence).
3. `action: "distill"` turns a capture into a narrow on-demand `SKILL.md` under the DSH skills root (default `~/.dsh/skills`).
4. `action: "curate"` applies one of the six verbs. `improve` / `strengthen` must make a real file change; `retire` needs a `reasonCode` and evidence; `consolidate` needs a `supersededBy` target.

The skill catalog stays small and high-signal: prefer improving an existing skill over creating a near-duplicate. Auto-captured blockers are candidates, not obligations — a single weak or one-off tool error stays pending.

## Ledger and safety

- The ledger resolves through `DSH_KNOWLEDGE_ROOT` (default `$DSH_HOME/knowledge`), and skills through `DSH_SKILLS_ROOT` (default `$DSH_HOME/skills`).
- Ledger mutations are serialized (`ledger.lock`) and written with temp-file + rename. Corrupt or future-version ledgers fail closed.
- `curate` records SHA-256 before/after hashes in the change history and fails when the file did not change.
- `retire` requires an evidence-based `reasonCode`: `duplicate`, `replaced`, `obsolete`, `incorrect`, `harmful`, or `value-below-cost`. Age or zero use alone is not a reason.
- A `retire` / `consolidate` hides the skill from the catalog and keeps the ledger record; it does not silently delete files.
- Skill files inside installed bundles and runtime presets are managed in the ledger but cannot be retired or consolidated directly; remove them at the bundle or preset instead.

## Two-layer skills

Keep main skills as control planes and move operational detail into `references/*.md` loaded on demand. Main skills declare `metadata.layer: main`; references declare `metadata.layer: reference` and carry `trigger`, `scope`, `source`, `lastVerified`, `supersedes` and `owner`. The main skill links every reference.

See [docs/SKILL-LAYERS.md](../../docs/SKILL-LAYERS.md) for the full contract and the audit tools.

## Hard guards

- Do not disable the bundle as a reload shortcut (`plugin_manager set_bundle enabled=false` can remove the active preset and its tools). Use `set_plugin`.
- Do not stop or restart the shared DSH process from an agent turn.
- A process-wide restart requires explicit user approval and a user-operated action.

## Configuration

No required configuration. Environment variables:

| Variable | Default | Meaning |
|---|---|---|
| `DSH_HOME` | `~/.dsh` | DSH home directory. |
| `DSH_KNOWLEDGE_ROOT` | `$DSH_HOME/knowledge` | Ledger and inbox location. |
| `DSH_SKILLS_ROOT` | `$DSH_HOME/skills` | Root of user-managed skill directories. |

## Tests

```bash
node bundles/dsh-knowledge-distiller/test.mjs
```

The test suite uses temporary directories and does not touch your ledger or skills.

## Requirements

DeepSeek Harness `^0.3.0-rc.4`. The bundle is Host + Web Client and ships no runtime dependencies.
