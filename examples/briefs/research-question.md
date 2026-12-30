# Starter brief — research question

Use this template when the campaign should answer a question with reproducible evidence. Replace the placeholders and keep the `[long-run:<campaignId>]` marker in the objective.

```text
[long-run:<campaign-id>] ロングランして。

Question: <one precise question that can be answered with evidence>

Why it matters / decision this unblocks: <the decision the answer changes>

Acceptance bar:
- A direct answer to the question, with a confidence level and the evidence behind it.
- Every material claim is supported by a dated source or a reproducible command/experiment.
- Contradicting evidence is addressed, not omitted.
- Deliverable: RESEARCH-REPORT.md with sections: Answer, Evidence, Method, Counter-evidence,
  Limitations, Reopen conditions.

Honest fallback: an explicit "insufficient evidence" report that records the search frontier,
queries run, negative evidence and the exact condition that would reopen the question.
A fallback is acceptable only after the frontier below is closed.

Adaptive depth floor (defaults, not quotas):
- Map the question into 3-6 distinct sub-questions or candidate hypotheses before the first search.
- Each primary family needs at least one external source with URL and retrieval date.
- Run expansion passes until a full pass yields no new admissible lead or source.
- For each family, record the decisive check and its outcome; kill reasons must be specific.
- Stop early only with an empty frontier, kill evidence and a residual list.

Setup turn:
- Load long-run-campaign, long-run-campaign-brief and the research adapter in
  references/domain-adapters.md.
- Create the goal with the exact [long-run:<campaign-id>] marker, initialize RUNSTATE
  schemaVersion 3, seed skill bindings, end the turn.

Deliverables:
- .dsh/longrun/<campaign-id>.json
- RESEARCH-REPORT.md
- EVIDENCE.md (sources, dates, queries, raw results)
- a fresh independent critic verdict artifact

Safety: external actions, purchases, disclosure and account changes require explicit user approval.
```

## Notes

- Keep the question narrow enough that a depth-first search can actually close it. If the question is broad, split it into multiple campaigns or sub-questions with their own acceptance criteria.
- Prefer primary sources (official docs, papers, changelogs, issue trackers, measured experiments) over summaries.
- The `long-run-campaign-brief` skill explains the adaptive floor, the population-based ideation loop, freshness rules and the critic protocol in detail.
