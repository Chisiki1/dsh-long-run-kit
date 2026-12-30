---
name: subagent-delegation-policy
description: "Subagent delegation policy: when to delegate, wait_agent/parallelPlan preconditions, provenance and terminal completion gates."
whenToUse: "Deciding whether to delegate work, spawning/collecting subagents, or completing a long-run campaign with independent critic artifacts."
metadata:
  lifecycle: strengthen
  layer: main
---

# Subagent delegation policy

Default to serial work; delegate only when a subagent saves context or time, or gives an independent check.

## When to delegate

- Independent of other branches; describable without this conversation.
- Output can be merged or reviewed later.
- Read-only research, long review, code audit, or a separate file set.
- Main agent can do useful work while the subagent runs.
- Expected value or time saving justifies the extra tokens.

## Keep serial when

- Task is short or takes only a few tool calls.
- Steps depend on each other or the latest user decision.
- Work needs the full conversation context.
- Multiple writers would touch the same file or shared state.
- Setup and result collection cost more than the task.

## Mechanism

- One self-contained task: `subagent`.
- Needs this conversation's context: `subagent_fork`, only when necessary.
- Several independent tasks or a fan-out: `workflow` with `parallel` or `pipeline`.
- Small curation or immediate judgment: main agent.

## Delegation brief

Give each subagent: objective and scope; exact files or directories; read/write permission; constraints and non-goals; output format; evidence or references; stopping condition.

Ask for a concise summary, evidence and changed paths, not raw logs. For large output, have the subagent write an artifact and return a lightweight reference.

## File and state safety

- Parallel reads of the same file are fine.
- One writer per file at a time.
- Parallel implementation: split files or use separate worktrees/directories; the main agent integrates and runs tests.
- No overlapping destructive commands or concurrent changes to shared settings or state.

## Token-efficiency rules

- Do not fork large contexts unless the context is essential.
- Do not spawn subagents for trivial work.
- Keep fan-out small: about 2-4 branches; use `workflow` for larger structured fan-out.
- Scale effort to task complexity.
- Call subagents asynchronously: continue independent work, then collect results with `wait_agent`.

## Self-improvement

The main agent handles candidate capture, the milestone decision gate and final curation; use subagents for heavy distillation, external research, long reviews or multiple candidates, not every candidate.

## Time budget, polling and review

- Put an explicit time or tool-call budget in every delegation brief, plus a partial-result fallback: "return within N minutes / N tool calls; if unfinished, write the partial artifact, mark the rest reopened, and stop."
- Prefer the completion notice over repeated polling; never duplicate a still-running subagent's work as a "fallback" unless you cancel it first.
- Delegation is not only for the first phase: when reviewing a long-running session, look for missed parallelization. A separate bundle or file set can take a second writer on disjoint files; mechanical per-ID work can be split by group and integrated by the lead.
- Reserve a fresh subagent for the final independent critic; do not reuse audit subagents whose context predates the fixes. "Fresh" means reading the current code and state.
- Audit delegation with the call log: count subagent calls, `list_agents`, `send_message` and polling steps; record spawn-to-artifact time and fallback work actually used.

## wait_agent / parallelPlan preconditions

- Before `wait_agent`, align `state.parallelPlan`: `round` equals current `state.round`; `tasks` lists active/untested approach IDs in this batch (not free text); `parentWork` is `null` or an active/untested approach ID with a current-round `roundLog` entry. `PARENT_WORK_INVALID` and `PARALLEL_TASKS_MISSING` are controller schema errors, not subagent failures.
- Use `timeout_ms` at most `state.waitPolicy.maxWaitMs`. After a timeout, do another tool action or inspect the artifact before waiting again; never repeat an identical blocked call. If rejected, inspect the controller validation and fix the state field named by the error.

## Provenance and completion gate

- Store critic `subagentResults[].sourceArtifact` as an **absolute path**: the controller may resolve relative paths from its own cwd, not the workspace. Verify artifact SHA-256 and verbatim findings/actions after integration; keep every verdict artifact unchanged.
- Before `update_goal complete`, reconcile the live round: `state.round == goal.roundsStarted + 1 + offset`, append the current-round `roundLog` and `methodFreshness`, add current-round `researchLog`, and ensure `skillsUsed` names are verified by a current-round skill call or persistent `long-run-campaign` binding. A fresh independent critic verdict must match the current campaign round. Let controller `preCompletionAuditProblems` / canonical `DONE_READY` gate completion, then do post-completion `DONE` reconciliation.

### Re-check parentWork status

A preflight candidate can be auto-parked before `wait_agent`. The wait guard re-reads RUNSTATE and rejects a parked parent with `PARENT_WORK_INVALID` (parentWork must be null or an active/untested approach id). Before waiting, check `state.approaches` for the chosen `parentWork` status; if auto-parked, either set `parallelPlan.parentWork` to `null` or reactivate the approach with an explicit evidence-backed reason and a current-round `objectiveCriterionAdvanced` entry where a verified objective criterion supports it. Do not edit the parked status blindly or treat the guard error as a subagent failure.

### Blocked-action clock check

`update_goal action=blocked` can fail with `CANONICAL_BLOCK_DENIED: STATE_INCONSISTENT — state.round N != campaign round N+1` in an active goal round: the goal's `roundsStarted` is already the current round while RUNSTATE.round is still the previous one. Do not set `status=BLOCKED` manually, fabricate a round or force completion. End the round, let the next preflight reconcile the clock and add the current-round `roundLog`, then retry only when the canonical evaluator returns `UNBLOCK_REQUIRED` and the blocker has concrete `waitingOn`/`resolutionTest`.

### RoundLog skillsUsed verification

Setup `skillCallBindings` do not verify non-persistent skills in later rounds. The controller accepts a skill in `roundLog.skillsUsed` only if it was called directly in the same round, or is persistent `long-run-campaign` with a binding. Otherwise `update_goal blocked/complete` can fail with `FAILURE_HARVEST_REQUIRED — unverified skillsUsed`. Fix by recording direct skill calls in the relevant round, or filter historical `skillsUsed` lists to same-round direct calls plus persistent `long-run-campaign`; never fabricate calls or disable the gate.
