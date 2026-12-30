# Installation

This guide installs the kit into an existing DeepSeek Harness (DSH) profile. It does not modify DSH itself; everything is a bundle or a skill file in your own DSH home.

## Prerequisites

| Requirement | Notes |
| --- | --- |
| DeepSeek Harness `^0.3.0-rc.4` | Declared in each bundle's `engines.dsh`. See [COMPATIBILITY.md](COMPATIBILITY.md). |
| Node.js 20+ | Needed for the repository tools and tests, not for the bundles at runtime. |
| `plugin_manager` tool or the Plugins page | Standard, PTC and Creator presets expose `plugin_manager`; otherwise use **Plugins → Add plugin** with a local directory. |
| Goal tools and `subagent` | `create_goal`, `update_goal`, `skill` and `subagent` are part of the campaign contract. |
| Git | To clone and update the repository. |

Check your DSH version:

```sh
dsh --version
```

## 1. Clone the repository

Clone outside your DSH workspace so campaign state never mixes with the kit:

```sh
git clone https://github.com/Chisiki1/dsh-long-run-kit.git
cd dsh-long-run-kit
```

The examples below use `$KIT` for the absolute path of this directory and `$DSH_HOME` for your DSH home (default `~/.dsh`).

## 2. Install the bundles

Install the two core bundles and the recommended recovery bundle with `plugin_manager`. The `target` is the **absolute path of the package directory**, not the repository root.

```text
plugin_manager  action: install_bundle  target: "$KIT/bundles/dsh-long-run-campaign"
plugin_manager  action: install_bundle  target: "$KIT/bundles/dsh-knowledge-distiller"
plugin_manager  action: install_bundle  target: "$KIT/bundles/dsh-goal-max-tokens-recovery"
```

Without the tool, open **Plugins → Add plugin**, choose the local directory, and enable the bundle.

What good looks like:

- Each `install_bundle` result reports `application: applied`.
- `plugin_manager list_plugins` shows rows `long-run-campaign`, `knowledge-distiller` and `goal-max-tokens-recovery` with `enabled: true`.
- The knowledge bundle contributes the `knowledge` tool and a **Self-improve** view in the conversation header.

If a result is not plainly applied, read its `nextStep` and `warnings` before continuing. Do not hand-edit the profile's `package.json` or `cordis.patch.yml`.

> The knowledge bundle registers its two skills (`knowledge-distiller`, `research-first`) programmatically. They do not need to be copied.

## 3. Copy the skills

Copy the four skill directories into your DSH skills directory.

POSIX shells:

```sh
mkdir -p "$DSH_HOME/skills"
cp -R skills/long-run-campaign-brief \
      skills/long-run-goal-marker-binding \
      skills/subagent-delegation-policy \
      skills/knowledge-curation-integrity \
      "$DSH_HOME/skills/"
```

Windows PowerShell:

```powershell
$dest = Join-Path $env:USERPROFILE ".dsh\skills"
New-Item -ItemType Directory -Force -Path $dest | Out-Null
"long-run-campaign-brief", "long-run-goal-marker-binding", "subagent-delegation-policy", "knowledge-curation-integrity" |
  ForEach-Object { Copy-Item -Recurse -Force "skills\$_" $dest }
```

`$DSH_HOME` defaults to `~/.dsh`. If you set `DSH_SKILLS_ROOT`, use that directory instead.

Open a new session (or reload the knowledge bundle with `plugin_manager` `set_plugin`) so the skill catalog picks up the new skills.

## 4. Adopt and audit the skills

The knowledge-distiller ledger starts empty on a new machine. Adopt the installed skills so each has a version, a current file hash and a change-history entry:

```sh
node tools/adopt-skills.mjs
node tools/check-skill-catalog.mjs --installed
```

The first command reads `$DSH_SKILLS_ROOT` / `$DSH_HOME/skills` and `$DSH_KNOWLEDGE_ROOT` / `$DSH_HOME/knowledge/ledger.json`. It also adopts the bundle's `long-run-campaign` skill from this repository. The second command must exit `0` with `"ok": true`.

If the ledger does not exist yet, `adopt-skills` creates it. Enabling the knowledge bundle first lets the distiller reconcile the full skill catalog itself.

## 5. Verify the repository itself

```sh
npm test
node tools/check-skill-catalog.mjs
node tools/check-repo-hygiene.mjs
```

- `npm test` runs the three bundle test suites in temporary directories.
- `check-skill-catalog` audits the repository's layered skills (frontmatter, layers, reference metadata, links, size budgets).
- `check-repo-hygiene` checks for personal paths, domain residue, runtime state and missing OSS files.

## 6. First run

Start a fresh DSH session and confirm that the skill catalog lists `long-run-campaign`, `long-run-campaign-brief`, `long-run-goal-marker-binding`, `subagent-delegation-policy` and `knowledge-curation-integrity`.

Then run the smoke campaign in [`examples/smoke/BRIEF.md`](../examples/smoke/BRIEF.md): point the agent at the file and ask it to run it as a long-run campaign. It is deliberately small and is expected to finish in a few goal rounds. A successful run ends with `DONE` in `.dsh/longrun/<campaignId>.json` and an independent critic artifact.

If something blocks you, see [TROUBLESHOOTING.md](TROUBLESHOOTING.md).

**Next:** read [USAGE.md](USAGE.md) for the complete campaign workflow — drafting a brief with the `long-run-campaign-brief` skill, starting the run in a new session, and reviewing the result. 日本語版は [ja/USAGE.md](ja/USAGE.md)。

## Configuration

| Variable | Default | Used by |
| --- | --- | --- |
| `DSH_HOME` | `~/.dsh` | Both bundles and all tools. |
| `DSH_KNOWLEDGE_ROOT` | `$DSH_HOME/knowledge` | Ledger (`ledger.json`) and inbox (`inbox.jsonl`). |
| `DSH_SKILLS_ROOT` | `$DSH_HOME/skills` | User-managed skill directories. |

No configuration is required for the campaign controller. Its budgets live in the campaign's own RUNSTATE (`state.budget`).

## Updating

```sh
git pull
```

Then reinstall the bundles from the updated directories (use `plugin_manager`; `install_bundle` again, or remove and reinstall if your DSH version requires it), re-copy the skills, and run `adopt-skills` and `check-skill-catalog --installed` again. The knowledge ledger and your skills are preserved across updates.

## Uninstalling

1. Remove the three bundles with `plugin_manager` (`remove_bundle` for `dsh-long-run-campaign`, `dsh-knowledge-distiller`, `dsh-goal-max-tokens-recovery`).
2. Delete the four skill directories from `$DSH_HOME/skills`.
3. Optionally delete `$DSH_HOME/knowledge` if you also want to discard the ledger and inbox. This is your learned knowledge; keep it if you may reinstall later.

Campaign RUNSTATE files under `<workspace>/.dsh/longrun/` are not removed by uninstalling.
