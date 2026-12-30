# Usage guide

This guide walks you through a complete long-run campaign: drafting the brief with the brief-authoring skill, starting the run in a **new session**, letting the goal rounds run, and reviewing the result.

> **In one sentence:** install once, then ① ask an agent to draft the brief with `long-run-campaign-brief`, ② open a **new session**, ③ paste the brief as the first message, ④ let the goal rounds run to closure, ⑤ review the result.

Japanese version: [ja/USAGE.md](ja/USAGE.md).

## The two phases

| Phase | Skill | What it is |
| --- | --- | --- |
| Authoring the request | `long-run-campaign-brief` | A guide for writing a high-signal brief: outcome, acceptance bar, depth floor, ideation, freshness, critic, safety. |
| Running the campaign | `long-run-campaign` | The execution contract the controller enforces: RUNSTATE, preflight, roundLog, closure, critic, terminal states. |

The brief-authoring skill **writes the request**. The long-run skill **runs it**. You do not need to read the full execution contract yourself — but the brief must be written so the executor can satisfy it.

```text
  you ──► "draft a brief for this goal" ──► long-run-campaign-brief skill
                                                   │
                                                   ▼
                                         a complete brief
                                                   │
                                                   ▼
  new session ──► paste the brief ──► long-run-campaign skill + controller
                                                   │
                       setup turn ──► goal rounds ──► closure ──► DONE / EXHAUSTED
```

## 0. Before your first campaign

Complete [INSTALL.md](INSTALL.md) first. Then confirm:

- [ ] `plugin_manager list_plugins` shows `long-run-campaign`, `knowledge-distiller` and `goal-max-tokens-recovery` enabled.
- [ ] The skill catalog lists `long-run-campaign`, `long-run-campaign-brief`, `long-run-goal-marker-binding`, `subagent-delegation-policy` and `knowledge-curation-integrity`.
- [ ] `node tools/adopt-skills.mjs` and `node tools/check-skill-catalog.mjs --installed` both succeed.
- [ ] You have run the smoke campaign once ([examples/smoke/BRIEF.md](../examples/smoke/BRIEF.md)) and seen it reach `DONE`.

If any of these is missing, fix it before writing a real brief — the campaign will otherwise stop at setup with a missing-skill or missing-field error.

## 1. Draft the brief with the brief-authoring skill

Open a DSH session in the workspace where the work will happen. This can be your current session; the run itself will use a new session (step 2).

Send a short request like this (Japanese or English both work — the brief will be written in the language you ask for):

```text
long-run-campaign-brief スキルを読み込んで、次の依頼のロングラン指示文（brief）を作ってください。

目的: <達成したいこと。1〜3文で>
成果物: <欲しいファイル名・形式・判定方法があれば>
制約: <触ってはいけないもの、予算や時間、承認が必要な操作>
ドメイン: <研究 / 実装 / ベンチマーク / その他>
```

```text
Load the long-run-campaign-brief skill and draft a long-run campaign brief for the following request.

Goal: <what you want to achieve, in 1-3 sentences>
Deliverables: <files, format or decision criteria you expect>
Constraints: <what must not be touched, budget or time, actions that need approval>
Domain: <research / implementation / benchmark / other>
```

The agent will load the skill (and its references as needed), ask clarifying questions if the goal is ambiguous, and produce a complete brief. Answer its questions — the quality of the brief depends on a clear outcome and a checkable acceptance bar.

### What a good brief contains

- a first line with the exact marker `[long-run:<campaign-id>]` (for example `[long-run:research-001]`);
- **one primary outcome** and an **honest fallback** that is acceptable only after the depth floor is met;
- an **acceptance bar** that is concrete and checkable (files, commands, tests, thresholds);
- an **adaptive depth floor** — defaults, not fixed quotas — and a stop rule;
- **deliverables** with exact paths;
- the **critic protocol**: the independent critic is called at closure, not for progress; verdict words are `ready` / `complete` / `continue`;
- a **setup-turn instruction**: create the goal, initialize RUNSTATE, end the turn;
- **safety gates**: which actions need your explicit approval.

If you also want to understand or tune these parts, read `skills/long-run-campaign-brief/SKILL.md` and its `references/` (domain adapters, ideation research, method-first search, brief template).

### Review checklist before starting

- [ ] The brief starts with `[long-run:<campaign-id>]` and the id is short lowercase letters, digits and hyphens (≤ 41 characters).
- [ ] The primary outcome is a concrete result, not "do the process" or "write a report".
- [ ] The fallback is explicit and cannot be used to stop early without evidence.
- [ ] The acceptance bar can be checked by a third party from the deliverables.
- [ ] The deliverables name exact file paths (for example `RESEARCH-REPORT.md`, `.dsh/longrun/<id>.json`).
- [ ] The brief tells the executor to do setup only in the setup turn and end it.
- [ ] The brief names the safety gates (publication, disclosure, spending, destructive actions).

If the marker is missing, ask the agent: "brief の先頭に `[long-run:<campaign-id>]` を入れてください。" The marker is what binds the goal to the campaign state; without it, preflight never attaches.

Save the final brief to a file if you like (for example `briefs/<campaign-id>.md`), so you can paste it later.

## 2. Start the long-run in a new session

**Open a new DSH session in the same workspace** and paste the whole brief as the first message. Do not add a preamble: the first line should be the `[long-run:<campaign-id>]` line.

Why a new session is recommended:

- The controller starts goal rounds only after the setup turn ends. A fresh session keeps setup and round 1 cleanly separated.
- The drafting conversation (questions, alternatives, discarded ideas) does not leak into execution context.
- The skill catalog and the controller are picked up fresh, so preflight attaches reliably.
- The campaign state is a file in the workspace (`.dsh/longrun/<campaignId>.json`), not session memory — a new session in the same workspace continues the same campaign.

> The workspace matters: RUNSTATE is resolved relative to the session's working directory. Run the campaign from the workspace that contains the files the task is about.

If you prefer, you can also start in the same session you used for drafting — but a new session is the recommended path.

## 3. The setup turn

The agent should:

1. load `long-run-campaign` (and `long-run-goal-marker-binding`);
2. call `create_goal` with an objective that contains the exact `[long-run:<campaign-id>]` marker;
3. write `.dsh/longrun/<campaignId>.json` with `schemaVersion: 3`, `contractVersion: 1`, the returned goal id and a fresh `cycleId`;
4. seed `skillCalls` / `skillCallBindings`, fill the required blocks (`domainAdapter`, `strategyReview`, `orderMatrix`, `coverageMatrix`, …);
5. **end the turn.**

The setup turn must not run research, tests or subagents. If the agent starts working in setup, reply: "setup turn only — create the goal and RUNSTATE, then end the turn."

After the setup turn ends, DSH continues the goal with automatic goal rounds.

## 4. Goal rounds

Each goal round begins with controller preflight (`NEXT_ACTION: …`). The agent does real work, appends a `roundLog` entry (evidence, reflection, knowledge action), updates the RUNSTATE, and continues.

While a campaign runs:

- **You normally do nothing.** Let it run.
- **Answer approval requests** for external actions (publication, disclosure, spending, destructive changes). These are the only things the brief should stop for.
- **Do not edit RUNSTATE by hand** and do not ask the agent to skip gates. The controller validates state transitions.
- **Internal pivots are automatic.** A critic `park`/`pivot` or a duplicate-evidence streak does not pause the goal; the controller auto-pivots. `BLOCKED` is reserved for a concrete external dependency; `EXHAUSTED` is an honest bounded result after the frontier is closed.
- **To stop early**, tell the agent explicitly to pause the goal. Do not rely on closing the window to mean "done".

Useful things to look at while waiting (read-only):

```text
.dsh/longrun/<campaignId>.json     state.round, state.status, state.nextAction, state.metrics
```

If a run seems stuck, check [TROUBLESHOOTING.md](TROUBLESHOOTING.md) — the error code names the missing field.

## 5. Closure and review

A campaign ends in one of two honest terminal states:

| Terminal state | Meaning | Evidence required |
| --- | --- | --- |
| `DONE` | The objective and acceptance criteria are met. | `criteriaEvidence`, `completionEvidence`, a fresh independent critic verdict `ready` or `complete`. |
| `EXHAUSTED` (status `EXHAUSTED`) | The frontier is closed without a valid result. | an independent `complete` verdict, exhaustion review, residuals and reopen conditions. |

`DONE` is never used for a bounded negative.

When the campaign ends, review:

- the deliverables named in the brief;
- `.dsh/longrun/<campaignId>.json` — final `status`, `criteriaEvidence`, `completionEvidence`;
- the independent critic verdict artifact (it must be content-bound and hash-verified);
- `metrics` and any residuals.

If something is wrong, do not accept the result. Ask the agent to fix the finding and re-run the relevant check; the controller will reject `update_goal complete` until the state supports it.

## 6. After the campaign: keep the learning

The knowledge loop already runs during rounds (`knowledgeAction`, capture → distill → curate). After a campaign:

```sh
node tools/adopt-skills.mjs
node tools/check-skill-catalog.mjs --installed
```

- Adopt any skill file that changed outside the lifecycle; the audit must stay green.
- Review pending candidates and the skill catalog (the **Self-improve** view, or `knowledge` tool actions).
- Keep the catalog small: improve an existing skill instead of adding a near-duplicate; move operational detail to `references/`; retire only with an evidence-based reason code.
- Your knowledge stays in your own `~/.dsh/knowledge` ledger and `~/.dsh/skills`. It is never part of the kit repository.

## 7. Variations

- **You already have a brief** — skip step 1 and go to step 2. The starter templates in [examples/briefs/](../examples/briefs) are a good base.
- **Try the flow first** — run [examples/smoke/BRIEF.md](../examples/smoke/BRIEF.md) in a new session. It exercises setup → round → closure → critic → `DONE` with a tiny objective.
- **Another domain** — adapt the acceptance bar and deliverables with `skills/long-run-campaign-brief/references/domain-adapters.md` (research, implementation, benchmark, analysis).
- **Several campaigns** — give each campaign its own `campaign-id` and its own session. Do not run two goals in the same session.
- **A different workspace** — start the new session in that workspace; RUNSTATE lives under its `.dsh/longrun/`.

## 8. Frequently asked questions

**Do I really need a new session?** It is strongly recommended. The controller expects a clean setup turn followed by automatic goal rounds; a fresh session avoids mixing drafting chat with execution and makes the goal marker / preflight attach reliably.

**What if I forget the marker?** Preflight will not attach (`preflightCount` stays 0). Ask the agent to repair the goal objective before the automatic round starts; see `long-run-goal-marker-binding`.

**Where is my campaign state?** `<workspace>/.dsh/longrun/<campaignId>.json`. It is not committed and not shared between workspaces.

**Does the kit send my data anywhere?** No. It writes local files only. The agent may perform web research if the brief asks for it; external actions need your approval.

**What is the difference between the brief skill and the long-run skill?** `long-run-campaign-brief` helps *you* write the request. `long-run-campaign` is the *contract the executor must follow*. You do not have to load the second one yourself — the executor does.
