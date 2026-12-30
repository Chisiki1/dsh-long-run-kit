# Changelog

All notable changes to this project are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.1] — 2026-12-30

### Added

- `docs/USAGE.md` and `docs/ja/USAGE.md`: a detailed end-to-end usage guide — draft the brief with the `long-run-campaign-brief` skill, start the run in a new session, review closure.
- `docs/ja/COMPATIBILITY.md`: Japanese compatibility documentation.

### Changed

- README (English and Japanese): clearer quick start, the three-step campaign loop, and links to the usage guide.
- INSTALL: points to the usage guide after verification.
- Repository hygiene: requires the new usage documents.

## [0.1.0] — 2026-12-30

First public release of the framework-only kit.

### Added

- `dsh-long-run-campaign` bundle: schemaVersion 3 RUNSTATE contract, single evaluator, goal-round preflight, evidence/closure/critic gates, budgets, round clock, 37 order invariants and the `long-run-campaign` skill.
- `dsh-knowledge-distiller` bundle: `knowledge` tool (`capture` / `distill` / `curate`), auto-capture inbox, six-verb lifecycle, ledger, write-time main/reference routing guard, `research-first` and the Self-improve view.
- `dsh-goal-max-tokens-recovery` bundle: one bounded goal re-arm after a reasoning-only max-tokens turn.
- Skills: `long-run-campaign-brief` (with references), `long-run-goal-marker-binding`, `subagent-delegation-policy`, `knowledge-curation-integrity`.
- Tools: `adopt-skills.mjs`, `check-skill-catalog.mjs`, `check-knowledge-health.mjs`, `check-repo-hygiene.mjs`, `run-tests.mjs`.
- Documentation in English and Japanese, a smoke campaign, two starter briefs, CI on Linux and Windows, issue/PR templates.
- Release hygiene: MIT license, changelog, contributing guide, code of conduct and security policy.

### Notes

- Framework only: no domain knowledge, no domain-specific skills, no personal data, no bundled ledger or campaign state.
- Verified against DeepSeek Harness `0.3.0-rc.4`.

[Unreleased]: https://github.com/Chisiki1/dsh-long-run-kit/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/Chisiki1/dsh-long-run-kit/releases/tag/v0.1.1
[0.1.0]: https://github.com/Chisiki1/dsh-long-run-kit/releases/tag/v0.1.0
