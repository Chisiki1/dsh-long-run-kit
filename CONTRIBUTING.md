# Contributing

Thanks for helping improve dsh-long-run-kit. This repository is **framework only**: please do not add domain knowledge, domain-specific content, campaign artifacts, or personal data.

## Ground rules

- Keep the core domain-neutral. Domain semantics belong in a campaign's `domainAdapter` or in a user's own skills.
- Never commit a ledger, inbox, RUNSTATE, session id, local path or credential.
- Keep each concern's owner single: controller owns campaign state; the distiller owns the ledger; tools only audit or adopt.
- Keep main skills under the 15,000-character soft budget and below the 20,000-character emergency ceiling. Move detail to `references/`.
- Do not change a bundle's `schemaVersion` contract without a major version discussion.

## Development setup

Requirements: Node.js 20+ and Git. No package installation is needed.

```sh
git clone https://github.com/Chisiki1/dsh-long-run-kit.git
cd dsh-long-run-kit
npm test
node tools/check-skill-catalog.mjs
node tools/check-repo-hygiene.mjs
```

`npm run check` runs all three gates.

## What to change where

| Change | Location |
| --- | --- |
| Controller behavior, gates, evaluator | `bundles/dsh-long-run-campaign/index.js` + `test.mjs` |
| Knowledge tool, ledger, hooks | `bundles/dsh-knowledge-distiller/index.js` + `test.mjs` |
| Goal recovery | `bundles/dsh-goal-max-tokens-recovery/index.js` + `test.mjs` |
| Agent-facing campaign contract | `bundles/dsh-long-run-campaign/skills/long-run-campaign.md` |
| Brief authoring guidance | `skills/long-run-campaign-brief/` |
| Two-layer contract, audit | `docs/SKILL-LAYERS.md`, `tools/check-skill-catalog.mjs` |
| Installation and operations | `docs/INSTALL.md`, `docs/TROUBLESHOOTING.md` |

Japanese docs live under `docs/ja/` and `README.ja.md`. When you change a document that has a Japanese counterpart, update both.

## Tests

- Every behavior change needs a regression test in the owning bundle's `test.mjs`.
- Prefer a test that fails when only the target guard is removed (mutation-sensitive), not merely a test that exercises a happy path.
- Tests must use temporary directories (`mkdtemp`) and must not read or write `~/.dsh`, the repository's own `.dsh`, or any live RUNSTATE.
- Ledger write-failure tests use the test-only switch `DSH_TEST_FAIL_LEDGER_WRITE=1`: both bundles' `writeLedger` treat it as an injected write failure, which works the same on Windows, Linux and under root (permission-bit tricks do not). Never set it in normal use.
- Run `npm test` before opening a pull request.

## Skill changes

Skills are governed by the two-layer model in [docs/SKILL-LAYERS.md](docs/SKILL-LAYERS.md):

- `SKILL.md` frontmatter: `name`, quoted `description`, quoted `whenToUse`, `metadata: {lifecycle: strengthen, layer: main}`.
- Reference files live in `references/*.md` and carry `trigger`, `scope`, `source`, `lastVerified`, `supersedes`, `owner`, `metadata.layer: reference`.
- The main skill links every reference.
- Quote YAML values that contain `: `. Do not duplicate keys.
- Run `node tools/check-skill-catalog.mjs` after editing.

## Commit and pull request style

- Use short imperative commit subjects, e.g. `fix(campaign): reject stale roundLog after goal restart`.
- Keep a pull request focused. Describe what changed, why, and how you verified it.
- Fill in the pull request template: summary, tests run, and any compatibility or contract impact.
- CI must pass on Linux and Windows.

## Reporting bugs and proposing features

Use the issue templates. For a bug, include DSH version, OS, Node version, the exact error code, and a minimal reproduction (redact private data). For a feature, explain the concrete long-run failure mode it addresses.

## Security

Do not report security vulnerabilities in public issues. See [SECURITY.md](SECURITY.md).

## License

By contributing, you agree that your contributions are licensed under the MIT License.
