---
name: long-run-campaign-brief-ideation-research
description: "Population-based ideation loop, research basis URLs, and the freshness and anti-staleness contract for long-run campaign briefs."
whenToUse: "Designing or reviewing the idea-generation loop, research basis, or freshness contract of a long-run campaign brief."
trigger: "Designing or reviewing a long-run brief's idea-generation loop, diversity, verification, or freshness contract."
scope: "On-demand ideation research, research basis, and the freshness and anti-staleness contract for long-run-campaign-brief."
source: "External prompt-engineering and idea-generation research listed under Research basis; framework-only rewrite for v0.1.0."
lastVerified: 2026-12-30
supersedes: "none"
owner: "long-run-campaign-brief"
metadata:
  lifecycle: strengthen
  layer: reference
---

# Ideation research and freshness

This is the on-demand reference for `long-run-campaign-brief`. The main skill keeps the compact contract; load this when designing the idea-generation loop or adapting the brief to a new target.

## Population-based ideation loop

Recent idea-generation research finds that single-pass brainstorming converges semantically and underproduces novelty and diversity; population-based search with mutation, crossover, and external retrieval improves both. Structure the brief as a loop:

1. **Diverge by lens, not by one prompt.** Ask for a population of hypotheses from distinct lenses: correctness/invariants, state and timing, external inputs and dependencies, authority and roles, incentives and economics, cross-component composition, setup/upgrade/configuration, and unusual actor behavior. Assign different roles or subagents different lenses; do not ask several copies of the same prompt for the same answer.
2. **Cluster and preserve diversity.** Group ideas by root-cause family and nearest known issue. Keep a diverse frontier; do not let one family dominate the population because it is easy to test.
3. **Cheap falsification first.** Before a full test, write three verification questions per idea: (a) what exact observable must change, by how much, and how is it measured? (b) what concrete path or mechanism makes it reachable under the stated preconditions? (c) what source, prior-work, or feasibility fact would kill it? Answer these independently from the hypothesis text. This is a Chain-of-Verification style check against plausible-but-wrong ideas.
4. **Test the cheapest decisive branch.** Run a small executable, formal, or measurement probe. Record the result and update the belief; do not promote an idea on prose alone.
5. **Mutate and recombine.** Use anomalies, near-misses, and adjacent components to generate the next generation: mutate a mechanism, change an assumption, or cross two complementary components. Test junctions between families explicitly; do not merely add another variant of the same family.
6. **Keep a residual ledger.** Ideas parked for lack of time or evidence are not "negative"; record the exact missing test and reopen condition.

This is the practical version of Tree-of-Thoughts exploration (multiple branches, evaluation, backtracking), Self-Consistency (diverse reasoning paths, not one greedy path), and evolutionary ideation (mutation and crossover with diversity preservation). Use independent reviewers for pruning; self-grading alone is weaker.

## Separate proposing from verifying

Have the generator produce ideas and evidence, then have a different role or fresh-context reviewer challenge them. Reviewers should include at least:

- a source/mechanism skeptic;
- a prior-work/scope skeptic;
- a feasibility skeptic.

These are **research reviewers**, not the closure critic. The closure critic is reserved for final closure and must not be used for progress checks.

## Expansion pass record

Record each expansion pass in `ideaExpansion.passes` with the controller's three phases: `residual-mining`, `external-research`, and `red-team`. A pass counts only when it is complete and produces no new admissible family or lead; a re-labelled old family does not count. Extend beyond the default of two passes while yield is positive.

## Research basis

- Anthropic Prompting best practices — clear, direct instructions; context, examples, role, long-context placement, grounding; avoid test-passing and hardcoding: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices
- Anthropic Building effective agents — evaluator-optimizer, orchestrator-workers, parallelization and voting, ground-truth loops, stopping conditions: https://www.anthropic.com/research/building-effective-agents
- OpenAI Prompt engineering — clear goals, constraints and output; examples and context; long-task planning and persistence; prompt evals: https://developers.openai.com/api/docs/guides/prompt-engineering
- Self-Refine — iterative feedback and refinement: https://arxiv.org/abs/2303.17651
- Tree of Thoughts — multiple reasoning branches, evaluation, lookahead and backtracking: https://arxiv.org/abs/2305.10601
- Self-Consistency — diverse reasoning paths and aggregation: https://arxiv.org/abs/2203.11171
- Chain-of-Verification — draft, verification questions, independent answers, final verification: https://arxiv.org/abs/2309.11495
- The AI Scientist — idea generation, experiments, writing, and simulated review loop: https://arxiv.org/abs/2408.06292
- Large Language Models for Scientific Idea Generation: A Creativity-Centered Survey — external knowledge, prompt steering, inference scaling, multi-agent collaboration, novelty vs soundness: https://arxiv.org/abs/2511.07448
- EvoGens — semantic convergence; population-based mutation and crossover; diversity preservation: https://arxiv.org/abs/2605.30961
- IdeaBench — domain-researcher role and context; novelty and feasibility evaluation: https://arxiv.org/abs/2411.02429
- LiveIdeaBench — originality, feasibility, fluency, flexibility, clarity: https://arxiv.org/abs/2412.17596
- Spark — retrieval-augmented ideation plus a reviewer model: https://arxiv.org/abs/2504.20090

## Freshness and anti-staleness

External research is necessary but not sufficient for novelty. Recent idea-generation work (EvoGens, the creativity-centered survey, IdeaBench) shows that novelty and soundness are separate objectives; a model can produce coherent, well-sourced ideas that are still stale recombinations of prior patterns.

Use this freshness contract:

1. **Freshness radar before ideation.** Collect recent external sources (default window: last 12 months): incident postmortems, technical write-ups, changelogs, pull requests, advisories, standards, academic or systemic patterns, and current-state observations. Record URL, `publishedAt`, `retrievedAt`, source class, and the surface it could affect. Keep source classes diverse: incident postmortem, technical finding, change notice, academic or systemic pattern, current-state observation.
2. **Target delta.** Diff the current pinned revision against the prior campaign's pin; list changed components or files, new releases or deployments, configuration or governance changes, and current-state changes. A new family needs a target delta or a newly tested path, not only a new label.
3. **Novelty delta per family.** For every primary family record `externalPattern`, `sourcePublishedAt`, `targetDelta`, `newMechanismPath`, `nearestPriorFamily`, `nearestKnownIssue`, and `whyNotStale`. If the same root cause appears in the prior campaign or in known issues, it is residual verification, not a new primary family.
4. **Anti-anchoring.** Use prior campaigns only as a negative map. Do not start the new portfolio from prior residuals by default; derive most new families from the fresh radar and the current target delta. Reopen a residual only with new evidence (new code, new state, new external pattern) and a new mechanism.
5. **Staleness kill.** Kill a family when its external basis is old, its only delta is renamed wording, or its mechanism is already covered by known issues or prior work. Record `knownIssueOverlap` and `killReason`; do not recycle it in the next expansion pass.
6. **Freshness gate at closure.** The final report must state the freshness window, the radar sources, the target delta, and which families were fresh versus residual. If the radar yields no admissible lead after a complete expansion pass, an honest bounded negative is correct.

A recent source does not prove a new mechanism. Report freshness separately from novelty, and never treat a high count of existing tests or fetched sources as idea evidence.
