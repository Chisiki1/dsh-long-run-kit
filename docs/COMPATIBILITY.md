# Compatibility

## Verified versions

| Component | Version | Notes |
| --- | --- | --- |
| DeepSeek Harness | `0.3.0-rc.4` | The version this repository was prepared and tested against. |
| Node.js | 20, 22, 24 | Tests and tools use only Node built-ins. CI runs Node 22. |
| OS | Windows 11; Ubuntu (CI) | The bundles and tools are pure Node ESM and path-agnostic. |

Every bundle declares its DSH range in `package.json`:

```json
"engines": { "dsh": "^0.3.0-rc.4" }
```

DSH refuses an incompatible bundle at install or startup. If your DSH version is outside the range, the install is rejected before anything is downloaded or loaded; see the DSH plugin manager documentation for the compatibility and exemption rules.

## What is relied on

The bundles use DSH's public plugin surfaces:

- Host plugin exports (`inject`, `apply`) and Cordis events such as `agent/pre-step`, `tools/post-execute`, `tools/pre-execute`, `goal/changed`, `skills/change`, `session/event`.
- Services: `agents`, `goals`, `skills`, `tools`, `subagents`, `sessionProjections`, `commands`.
- Client registration through `window.__ModuleLoader__` and the conversation UI slots used by the Self-improve view.
- `plugin_manager` for installation and reload.

No DSH source, `app.asar` or internal package is modified.

## Upgrade policy

1. Before changing DSH versions, read the DSH release notes for changed plugin APIs.
2. Install the new DSH version, then reinstall the bundles from a matching kit release.
3. Run `npm test`, `node tools/check-skill-catalog.mjs` and `node tools/check-repo-hygiene.mjs`.
4. Run the smoke campaign once in a fresh session.

The `dsh-upgrade-plugin` skill from DSH itself helps diagnose bundles that stop loading after an upgrade.

## Versioning

The kit follows semantic versioning at the repository level (`v0.1.0`, `v0.2.0`, …). The three bundles share the kit's release version so a tag identifies a consistent set.

| Change | Version bump |
| --- | --- |
| New bundle, new tool, new skill, backwards-compatible contract addition | minor |
| Bug fix, documentation fix, sanitization | patch |
| Breaking RUNSTATE or ledger contract change | major |

## Compatibility matrix

| Kit | DSH | Status |
| --- | --- | --- |
| 0.1.x | 0.3.0-rc.4 | Verified |

When you verify another combination, open an issue with the DSH version, OS, Node version and `npm test` output.
