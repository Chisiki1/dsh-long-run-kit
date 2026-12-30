import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

export const inject = ['agents', 'goals', 'skills', 'tools', 'subagents']

const CAMPAIGN_MARKER = /\[long-run:([a-z0-9][a-z0-9-]{0,40})\]/i
const TERMINAL_APPROACH_STATUSES = new Set(['negative', 'promoted', 'closed'])
const CANDIDATE_APPROACH_STATUSES = new Set(['untested', 'active'])
const SKILL_NAME = 'long-run-campaign'

function parseArguments(value) {
  if (value !== null && typeof value === 'object') return value
  if (typeof value !== 'string') return undefined
  try { return JSON.parse(value) } catch { return undefined }
}

function campaignIdFromObjective(objective) {
  if (typeof objective !== 'string') return undefined
  const match = CAMPAIGN_MARKER.exec(objective)
  return match === null ? undefined : match[1].toLowerCase()
}

function noNextAction(value) {
  if (value === null || value === undefined) return true
  const text = String(value).trim()
  return text.length === 0 || /^(none|n\/a|no action|nothing)$/i.test(text)
}

function completionEvidenceOf(state) {
  if (Array.isArray(state?.completionEvidence)) {
    return state.completionEvidence.filter(value => {
      if (typeof value === 'string') return value.trim().length > 0
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
      return typeof value.artifact === 'string' && value.artifact.trim().length > 0
        && typeof value.summary === 'string' && value.summary.trim().length > 0
        && typeof value.cycleId === 'string' && value.cycleId.trim().length > 0
    })
  }
  return typeof state?.completionEvidence === 'string' && state.completionEvidence.trim().length > 0
    ? [state.completionEvidence]
    : []
}

function blockerEvidenceText(evidence) {
  if (typeof evidence === 'string') return evidence.trim().length > 0
  return Array.isArray(evidence) && evidence.some(item => typeof item === 'string' && item.trim().length > 0)
}

function blockerIsClosed(blocker) {
  return ['resolved', 'dropped', 'closed'].includes(String(blocker?.status ?? 'open').toLowerCase())
}

function hasConcreteBlocker(blocker) {
  if (blockerIsClosed(blocker)) return false
  return ['rootCause', 'evidence', 'whyUnresolvable', 'waitingOn'].every(field => field === 'evidence' ? blockerEvidenceText(blocker?.[field]) : (typeof blocker?.[field] === 'string' && blocker[field].trim().length > 0))
}

function isSchemaV2(state) {
  return Number(state?.schemaVersion) === 3
}

function isSchemaV3(state) {
  return Number(state?.schemaVersion) === 3
}

function acceptanceCriterionIds(state) {
  return (Array.isArray(state?.acceptanceCriteria) ? state.acceptanceCriteria : [])
    .map(criterion => typeof criterion === 'string' ? criterion : criterion?.id)
    .filter(id => typeof id === 'string' && id.trim().length > 0)
}

function hasCriterionEvidence(state, id) {
  const value = state?.criteriaEvidence?.[id]
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const status = String(value.status ?? '').toLowerCase()
    if (!['met', 'satisfied', 'verified'].includes(status)) return false
    const evidence = value.evidence ?? value.items
    if (typeof evidence === 'string') return evidence.trim().length > 0
    return Array.isArray(evidence) && evidence.some(item => typeof item === 'string' && item.trim().length > 0)
  }
  return false
}

function unsatisfiedCriteria(state) {
  return acceptanceCriterionIds(state).filter(id => !hasCriterionEvidence(state, id))
}

function isObjectiveProgress(entry, state) {
  if (isSchemaV2(state)) return entry?.objectiveCriterionAdvanced === true
  return entry?.result === 'positive' || (entry?.result === 'partial' && entry?.acceptanceGateAdvanced === true)
}

function roundsSinceObjectiveProgressFor(state) {
  const log = Array.isArray(state?.roundLog) ? state.roundLog : []
  let count = 0
  for (let index = log.length - 1; index >= 0; index--) {
    if (isObjectiveProgress(log[index], state)) break
    count++
  }
  return count
}

function isValidatedEvidence(entry, state) {
  if (!isObjectiveProgress(entry, state)) return false
  if (!isSchemaV2(state)) return true
  return ['source', 'live-state', 'numeric', 'poc'].includes(String(entry?.evidenceLevel ?? '').toLowerCase())
}

function roundsSinceValidatedEvidenceFor(state) {
  const log = Array.isArray(state?.roundLog) ? state.roundLog : []
  let count = 0
  for (let index = log.length - 1; index >= 0; index--) {
    if (isValidatedEvidence(log[index], state)) break
    count++
  }
  return count
}

function openBlockers(state) {
  return (Array.isArray(state?.blockers) ? state.blockers : []).filter(blocker => !blockerIsClosed(blocker))
}

function blockingProblems(state) {
  const blockers = openBlockers(state)
  if (blockers.length === 0) return ['no open blockers']
  const problems = []
  for (const blocker of blockers) {
    const id = blocker?.id ?? '?'
    if (typeof blocker?.resolutionTest !== 'string' || blocker.resolutionTest.trim().length === 0) problems.push(`blocker ${id} resolutionTest missing`)
    if (typeof blocker?.waitingOn !== 'string' || blocker.waitingOn.trim().length === 0) problems.push(`blocker ${id} waitingOn missing`)
    if (!hasConcreteBlocker(blocker)) problems.push(`blocker ${id} rootCause/evidence/whyUnresolvable incomplete`)
  }
  return problems
}

function blockerHasOpenApproach(state, blocker) {
  const linked = new Set([
    ...(Array.isArray(blocker?.approachIds) ? blocker.approachIds : []),
    ...(Array.isArray(blocker?.linkedApproaches) ? blocker.linkedApproaches : []),
  ])
  return (Array.isArray(state?.approaches) ? state.approaches : []).some(approach =>
    CANDIDATE_APPROACH_STATUSES.has(approach?.status ?? 'untested')
    && (linked.has(approach?.id) || (blocker?.id !== undefined && approach?.blockerId === blocker.id)))
}

function blockersWithoutApproach(state) {
  return openBlockers(state).filter(blocker => !blockerHasOpenApproach(state, blocker))
}

function latestCriticReview(state) {
  const reviews = Array.isArray(state?.criticReviews) ? state.criticReviews : []
  return reviews.reduce((latest, review) => {
    if (latest === undefined) return review
    return Number(review?.round ?? -Infinity) >= Number(latest?.round ?? -Infinity) ? review : latest
  }, undefined)
}

function criticReviewScope(review) {
  if (review?.scope === 'approach' || review?.campaignWide === false) return 'approach'
  if (review?.externalBlocker === true || review?.scope === 'external') return 'external'
  return 'internal'
}

// Internal park/pivot advice is never a stop signal. Only a campaign-wide EXTERNAL blocker
// review may pause the campaign; approach-scoped park only removes that family from the
// candidate list. Same-round reviews are aggregated deterministically: the latest external
// pause in the max round wins, otherwise internal advice is advisory and auto-pivot continues.
function isCampaignPauseReview(review) {
  return ['park', 'pivot'].includes(review?.verdict) && criticReviewScope(review) === 'external'
}

function latestCampaignPauseReview(state) {
  const reviews = Array.isArray(state?.criticReviews) ? state.criticReviews : []
  const maxRound = reviews.reduce((n, r) => Math.max(n, Number(r?.round ?? -Infinity)), -Infinity)
  if (!Number.isFinite(maxRound)) return undefined
  return reviews.filter(r => Number(r?.round) === maxRound && isCampaignPauseReview(r)).at(-1)
}

function latestInternalAdviceReview(state) {
  const reviews = Array.isArray(state?.criticReviews) ? state.criticReviews : []
  const maxRound = reviews.reduce((n, r) => Math.max(n, Number(r?.round ?? -Infinity)), -Infinity)
  if (!Number.isFinite(maxRound)) return undefined
  return reviews.filter(r => Number(r?.round) === maxRound && ['park', 'pivot'].includes(r?.verdict) && !isCampaignPauseReview(r)).at(-1)
}

function hasCompleteResearchEntry(entry, state) {
  if (!Array.isArray(entry?.sources) || entry.sources.length === 0) return false
  if (isSchemaV2(state)) {
    if (!Array.isArray(entry?.queries) || entry.queries.filter(q => typeof q === 'string' && q.trim()).length === 0) return false
    if (!Array.isArray(entry?.findings) || entry.findings.filter(f => typeof f === 'string' && f.trim()).length === 0) return false
    if (!Array.isArray(entry?.knowledgeScan) || entry.knowledgeScan.length === 0) return false
    if (typeof entry?.applicability !== 'string' || entry.applicability.trim().length === 0) return false
    const checked = entry?.checkedAt ?? entry?.at
    if (checked !== undefined && !Number.isFinite(Date.parse(checked))) return false
  }
  return true
}

function hasExternalSource(entry) {
  return (Array.isArray(entry?.sources) ? entry.sources : []).some(source => sourceIsExternal(source))
}

function sourceIsExternal(source) {
  const value = String(source ?? '').trim().toLowerCase()
  return value.startsWith('http://') || value.startsWith('https://') || value.startsWith('arxiv:') || value.startsWith('doi:')
}

function freshnessHorizonFor(state) {
  const value = Number(budgetValue(state, 'freshnessHorizon', state?.freshnessHorizon))
  return Number.isFinite(value) && value > 0 ? value : 5
}

function hasCurrentResearch(state, current) {
  return (Array.isArray(state?.researchLog) ? state.researchLog : [])
    .some(entry => {
      if (Number(entry?.round) !== current) return false
      if (!hasCompleteResearchEntry(entry, state)) return false
      if (isSchemaV2(state) && !hasExternalSource(entry)) return false
      return true
    })
}

function stallBudgetFor(state, goal) {
  const explicit = Number(budgetValue(state, 'stallRounds', state?.stallPolicy?.budget ?? state?.budget?.stallRounds))
  if (Number.isFinite(explicit) && explicit > 0) return Math.max(1, Math.ceil(explicit))
  const remaining = Math.max(1, Number(goal?.maxGoalRounds ?? state?.budget?.maxRounds ?? state?.round ?? 1) - Number(state?.round ?? 0) + 1)
  const open = (Array.isArray(state?.approaches) ? state.approaches : []).filter(isOpenApproach)
  const totalCost = open.reduce((sum, approach) => sum + Math.max(1, Number(approach?.cost) || 1), 0)
  return Math.max(1, Math.ceil(remaining / Math.max(1, totalCost)))
}

function reasoningBudgetMsFor(state, goal) {
  const explicit = Number(budgetValue(state, 'reasoningMs', state?.reasoningPolicy?.maxMs))
  if (Number.isFinite(explicit) && explicit > 0) return Math.max(1000, Math.ceil(explicit))
  const waitMax = Number(budgetValue(state, 'waitMs', state?.waitPolicy?.maxWaitMs))
  if (Number.isFinite(waitMax) && waitMax > 0) return Math.max(1000, Math.ceil(waitMax))
  const rounds = Number(goal?.maxGoalRounds ?? state?.budget?.maxRounds ?? 20)
  return Math.max(300000, Math.min(900000, Math.ceil(Math.max(1, rounds) * 5000)))
}

function criticIntervalFor(state) {
  const explicit = Number(budgetValue(state, 'criticEvery', state?.criticPolicy?.every ?? state?.criticPolicy?.rounds))
  return Number.isFinite(explicit) && explicit > 0 ? Math.max(1, Math.ceil(explicit)) : 5
}

function criticGateFor(state) {
  if (!isSchemaV2(state)) return undefined
  const review = latestCampaignPauseReview(state)
  if (review === undefined) return undefined
  const cleared = (Array.isArray(state.researchLog) ? state.researchLog : [])
    .some(entry => Number(entry?.round) >= Number(review.round ?? 0) && hasCompleteResearchEntry(entry, state))
  return cleared ? undefined : review
}

function criticAdviceFor(state) {
  if (!isSchemaV2(state)) return undefined
  const review = latestInternalAdviceReview(state)
  if (review === undefined) return undefined
  const cleared = (Array.isArray(state.researchLog) ? state.researchLog : [])
    .some(entry => Number(entry?.round) >= Number(review.round ?? 0) && hasCompleteResearchEntry(entry, state))
  return cleared ? undefined : review
}

function humanResumeNotice(state) {
  return typeof state?.humanResumeAt === 'string' && state.humanResumeAt.length > 0
}

function terminalFamilySet(state) {
  return new Set((Array.isArray(state?.approaches) ? state.approaches : [])
    .filter(approach => ['negative', 'closed', 'parked'].includes(approach?.status) && typeof approach?.rootCauseFamily === 'string')
    .map(approach => approach.rootCauseFamily))
}

function hasClosureEvidence(approach) {
  const kind = typeof approach?.closureKind === 'string' && approach.closureKind.trim().length > 0
  const why = typeof approach?.closureWhySufficient === 'string' && approach.closureWhySufficient.trim().length > 0
  const ev = typeof approach?.closureEvidence === 'string'
    ? approach.closureEvidence.trim().length > 0
    : Array.isArray(approach?.closureEvidence) && approach.closureEvidence.some(item => typeof item === 'string' && item.trim().length > 0)
  const claim = typeof approach?.closureClaim === 'string' && approach.closureClaim.trim().length > 0
  const assertion = typeof approach?.closureAssertion === 'string' && approach.closureAssertion.trim().length > 0
  const bound = typeof approach?.closureBound === 'string' && approach.closureBound.trim().length > 0
  return kind && why && ev && claim && assertion && bound
}

function closedApproachesMissingClosure(state) {
  if (!isSchemaV2(state)) return []
  return (Array.isArray(state?.approaches) ? state.approaches : [])
    .filter(approach => ['negative', 'closed'].includes(approach?.status) && (!hasClosureEvidence(approach) || (approach?.status === 'negative' && (approach?.blockedByEnvironment === true || typeof approach?.waitingOn === 'string' || typeof approach?.environmentBlocked === 'string'))))
}

function deliverablePromotionProblems(state) {
  const bad = []
  for (const deliverable of Array.isArray(state?.deliverables) ? state.deliverables : []) {
    if (deliverable?.status !== 'promoted') continue
    const ids = Array.isArray(deliverable?.objectiveCriterionIds) ? deliverable.objectiveCriterionIds : []
    const evidence = Array.isArray(deliverable?.promotionEvidence) ? deliverable.promotionEvidence : (typeof deliverable?.promotionEvidence === 'string' ? [deliverable.promotionEvidence] : [])
    if (ids.length === 0) bad.push(`${deliverable.id ?? '?'}:objectiveCriterionIds`)
    if (!evidence.some(item => typeof item === 'string' && item.trim().length > 0)) bad.push(`${deliverable.id ?? '?'}:promotionEvidence`)
    if (typeof deliverable?.verification !== 'string' || deliverable.verification.trim().length === 0) bad.push(`${deliverable.id ?? '?'}:verification`)
  }
  return bad
}

function unverifiedSkillsUsed(state) {
  const calls = Array.isArray(state?.skillCalls) ? state.skillCalls : undefined
  const log = Array.isArray(state?.roundLog) ? state.roundLog : []
  const bindings = Array.isArray(state?.skillCallBindings) ? state.skillCallBindings : []
  const problems = new Set()
  for (const entry of log) {
    const used = Array.isArray(entry?.skillsUsed) ? entry.skillsUsed : []
    if (used.length === 0) continue
    const round = Number(entry?.round)
    for (const name of used) {
      if (typeof name !== 'string' || name.trim().length === 0) continue
      const direct = Array.isArray(calls) && calls.some(call => call?.name === name && Number(call?.round) === round)
      const persistentCall = name === SKILL_NAME && Array.isArray(calls) && calls.some(call => call?.name === name && call?.persistent === true && Number(call?.round) <= round)
      const binding = bindings.some(b => b?.name === name && Number(b?.fromRound) <= round && typeof b?.reason === 'string' && b.reason.trim().length > 0)
      if (!direct && !(persistentCall && binding)) problems.add(name)
    }
  }
  return [...problems]
}

function coverageAuditProblems(state) {
  if (!isSchemaV2(state)) return []
  const mechanisms = [...new Set((Array.isArray(state.coverageMechanisms) ? state.coverageMechanisms : []).filter(value => typeof value === 'string' && value.trim().length > 0))]
  if (mechanisms.length === 0) return ['coverageMechanisms missing']
  const matrix = Array.isArray(state.coverageMatrix) ? state.coverageMatrix : []
  const problems = []
  const expectedCells = 37 * mechanisms.length
  if (matrix.length !== expectedCells) problems.push(`coverageMatrix must have exactly ${expectedCells} cells (got ${matrix.length})`)
  if (new Set(matrix.map(item => `${Number(item?.order)}/${item?.mechanism}`)).size !== matrix.length) problems.push('coverageMatrix contains duplicate order/mechanism cells')
  for (let order = 1; order <= 37; order++) {
    for (const mechanism of mechanisms) {
      const cell = matrix.find(item => Number(item?.order) === order && item?.mechanism === mechanism)
      if (cell === undefined) problems.push(`${order}/${mechanism}: missing`)
      else if (!['verified', 'not_applicable'].includes(cell.status)) problems.push(`${order}/${mechanism}: status not verified`)
      else if (typeof cell.evidence !== 'string' || cell.evidence.trim().length === 0) problems.push(`${order}/${mechanism}: evidence missing`)
      else if (cell.status === 'not_applicable' && (typeof cell.reason !== 'string' || cell.reason.trim().length === 0)) problems.push(`${order}/${mechanism}: not_applicable reason missing`)
    }
  }
  return problems
}

function completionEvidenceProblems(state, goal) {
  const problems = []
  if (!isSchemaV3(state)) return ['legacy state']
  if (budgetStopProblems(state).length > 0) problems.push('budget exceeded')
  if (subagentResultProblems(state).length > 0) problems.push('subagent result verification incomplete')
  if (freshnessDueFor(state, state.round)) problems.push('method freshness due')
  if (researchDueFor(state, state.round, goal)) problems.push('research required')
  if (routeRecoveryProblems(state, goal).length > 0) problems.push('route recovery required')
  if (consolidationProblems(state).length > 0) problems.push('consolidation required')
  if (newRootCauseFamilyProblems(state).length > 0) problems.push('new root-cause family required')
  if (blockerRetryEvidenceProblems(state).length > 0) problems.push('blocker retry evidence required')
  if (completionEvidenceCycleId(state) !== state.cycleId) problems.push('completionEvidenceCycleId mismatch')
  problems.push(...preCompletionAuditProblems(state, goal))
  const approaches = Array.isArray(state.approaches) ? state.approaches : []
  if (approaches.length === 0) problems.push('no approaches recorded')
  if (approaches.some(isOpenApproach)) problems.push('open approaches remain')
  if (!noNextAction(state.nextAction)) problems.push('nextAction remains')
  if (completionEvidenceOf(state).length === 0) problems.push('completionEvidence empty')
  if (openBlockers(state).length > 0) problems.push('open blockers remain')
  if (openUnresolvedLeads(state).length > 0) problems.push('open unresolved leads remain')
  if (closedApproachesMissingClosure(state).length > 0) problems.push('closure evidence missing')
  if (residualClosureProblems(state).length > 0) problems.push('residual closure missing')
  if (ideaExpansionProblems(state).length > 0) problems.push('idea expansion incomplete')
  if (deliverablePromotionProblems(state).length > 0) problems.push('deliverable promotion incomplete')
  if (stateConsistencyProblems(state, goal).length > 0) problems.push('state consistency')
  if (completionEvidenceCycleProblems(state).length > 0) problems.push('completion evidence cycle mismatch')
  if (domainAdapterProblems(state).length > 0) problems.push('domain adapter incomplete')
  if (strategyReviewProblems(state).length > 0) problems.push('strategy review missing')
  if (negativeLessonRoutingProblems(state).length > 0) problems.push('negative lesson routing missing')
  if (roundLogIntegrityProblems(state).length > 0) problems.push('roundLog integrity missing')
  if (evidenceDedupProblems(state).length > 0) problems.push('duplicate evidence')
  if (strategyCriticProblems(state).length > 0) problems.push('strategy critic review missing')
  if (failureHarvestProblems(state).length > 0) problems.push('failure harvest incomplete')
  if (objectiveProgressEvidenceProblems(state).length > 0) problems.push('objective evidence incomplete')
  if (orderMatrixProblems(state).length > 0) problems.push('order audit incomplete')
  if (coverageAuditProblems(state).length > 0) problems.push('coverage audit incomplete')
  if (deepDiveProblems(state).length > 0) problems.push('deep dive incomplete')
  if (claimEvidenceProblems(state).length > 0) problems.push('claim evidence incomplete')
  if (unsatisfiedCriteria(state).length > 0) problems.push('criteriaEvidence missing')
  const log = Array.isArray(state.roundLog) ? state.roundLog : []
  if (log.length === 0) problems.push('roundLog empty')
  else {
    const last = log[log.length - 1]
    if (typeof last?.reflection !== 'string' || last.reflection.trim().length === 0) problems.push('last reflection empty')
    if (typeof last?.knowledgeAction !== 'string' || last.knowledgeAction.trim().length === 0) problems.push('last knowledgeAction empty')
  }
  return problems
}

function evidenceFingerprint(entry) {
  return createHash('sha256').update(JSON.stringify({ result: entry?.result, progressEvidence: entry?.progressEvidence, newEvidence: entry?.newEvidence, acceptanceGate: entry?.acceptanceGate, objectiveCriterionIds: entry?.objectiveCriterionIds })).digest('hex').slice(0, 16)
}

function repeatedEvidenceStreak(state) {
  const log = Array.isArray(state?.roundLog) ? state.roundLog : []
  let streak = 1
  let previous = log.length > 0 ? evidenceFingerprint(log[log.length - 1]) : undefined
  for (let i = log.length - 2; i >= 0; i--) {
    const current = evidenceFingerprint(log[i])
    if (current !== previous) break
    streak++
    previous = current
  }
  return streak
}

function domainAdapterProblems(state) {
  if (!isSchemaV2(state)) return []
  const a = state.domainAdapter
  if (a === null || typeof a !== 'object') return ['domainAdapter missing']
  const problems = []
  for (const field of ['impactClasses', 'surfaceTaxonomy', 'proofRequirements', 'escalationMatrix']) {
    if (!Array.isArray(a[field]) || a[field].length === 0) problems.push(field)
  }
  if (typeof a.knownDuplicateGate !== 'string' || a.knownDuplicateGate.trim().length === 0) problems.push('knownDuplicateGate')
  if (!Array.isArray(a.successCriteria) || a.successCriteria.length === 0) problems.push('successCriteria')
  return problems
}

function strategyReviewProblems(state) {
  if (!isSchemaV2(state)) return []
  const r = state.strategyReview
  if (r === null || typeof r !== 'object') return ['strategyReview missing']
  const problems = []
  for (const field of ['objectiveGap', 'highestLeverageTest', 'expectedDecisionValue', 'killCriteria']) {
    if (typeof r[field] !== 'string' || r[field].trim().length === 0) problems.push(field)
  }
  for (const field of ['currentEvidence', 'untestedSurfaces']) {
    if (!Array.isArray(r[field]) || r[field].length === 0) problems.push(field)
  }
  if (!Object.prototype.hasOwnProperty.call(r, 'nextApproachSeed')) problems.push('nextApproachSeed')
  else if (r.nextApproachSeed !== null && r.nextApproachSeed !== undefined && (typeof r.nextApproachSeed !== 'string' || r.nextApproachSeed.trim().length === 0)) problems.push('nextApproachSeed')
  return problems
}

function negativeLessonRoutingProblems(state) {
  if (!isSchemaV2(state)) return []
  const allowed = new Set(['new_approach', 'exhausted', 'blocked', 'park', 'closed'])
  const problems = []
  for (const a of Array.isArray(state.approaches) ? state.approaches : []) {
    if (!['negative', 'closed'].includes(a?.status)) continue
    if (!allowed.has(a?.negativeRouting)) problems.push(a.id ?? '?')
  }
  return problems
}

function roundLogIntegrityProblems(state) {
  if (!isSchemaV2(state)) return []
  const log = Array.isArray(state.roundLog) ? state.roundLog : []
  const problems = []
  const seen = new Set()
  for (const entry of log) {
    const key = entry?.round + '/' + entry?.approach
    if (seen.has(key)) problems.push('duplicate ' + key)
    seen.add(key)
  }
  if (Number.isFinite(Number(state.round)) && log.length > 0 && !log.some(entry => Number(entry?.round) === Number(state.round))) problems.push('missing current round ' + state.round)
  if (log.length > 0) {
    const rounds = log.map(entry => Number(entry?.round)).filter(Number.isFinite).sort((a,b)=>a-b)
    const first = rounds[0]
    const last = rounds[rounds.length - 1]
    const baselineRaw = state.roundLogBaselineRound ?? 1
    const baseline = Number(baselineRaw)
    if (!Number.isInteger(baseline) || baseline < 1) problems.push('roundLogBaselineRound must be a finite positive integer')
    else if (baseline > 1 && !(typeof state.roundLogBaselineProvenance === 'string' && state.roundLogBaselineProvenance.trim().length > 0)) problems.push('roundLogBaselineRound > 1 requires roundLogBaselineProvenance')
    if (Number.isInteger(baseline) && first > baseline) problems.push('roundLog missing leading rounds ' + baseline + '..' + (first - 1))
    for (let round = baseline + 1; round < last; round++) {
      if (!rounds.includes(round)) problems.push('missing intermediate round ' + round)
    }
  }
  return problems
}

function evidenceDedupProblems(state) {
  if (!isSchemaV2(state)) return []
  const seen = new Map()
  const problems = []
  const resolved = new Set((Array.isArray(state?.duplicateEvidenceResolutions) ? state.duplicateEvidenceResolutions : [])
    .filter(item => item && typeof item.fingerprint === 'string' && typeof item.resolution === 'string' && item.resolution.trim().length > 0)
    .map(item => item.fingerprint))
  for (const entry of Array.isArray(state.roundLog) ? state.roundLog : []) {
    const fp = evidenceFingerprint(entry)
    if (resolved.has(fp)) continue
    if (seen.has(fp)) problems.push('duplicate evidence ' + fp)
    else seen.set(fp, entry)
  }
  return [...new Set(problems)]
}

function strategyCriticProblems(state) {
  if (!isSchemaV2(state)) return []
  const latest = latestCriticReview(state)
  if (latest === undefined) return ['strategy critic review missing']
  if (!Array.isArray(latest.strategyFindings) || latest.strategyFindings.length === 0) return ['strategyFindings missing']
  return []
}

function orderMatrixProblems(state) {
  if (!isSchemaV2(state)) return []
  const matrix = Array.isArray(state?.orderMatrix) ? state.orderMatrix : []
  const problems = []
  if (matrix.length !== 37) problems.push(`orderMatrix must have exactly 37 rows (got ${matrix.length})`)
  if (new Set(matrix.map(item => Number(item?.order))).size !== matrix.length) problems.push('orderMatrix contains duplicate order rows')
  for (let number = 1; number <= 37; number++) {
    const entry = matrix.find(item => Number(item?.order) === number)
    if (entry === undefined) problems.push(`order ${number}: missing`)
    else if (!['verified', 'not_applicable'].includes(entry?.status)) problems.push(`order ${number}: status not verified`)
    else if (typeof entry?.evidence !== 'string' || entry.evidence.trim().length === 0) problems.push(`order ${number}: evidence missing`)
    else if (entry.status === 'not_applicable' && (typeof entry?.reason !== 'string' || entry.reason.trim().length === 0)) problems.push(`order ${number}: not_applicable reason missing`)
  }
  const naEvidence = matrix.filter(item => item?.status === 'not_applicable').map(item => String(item?.evidence ?? '').trim()).filter(Boolean)
  if (new Set(naEvidence).size !== naEvidence.length) problems.push('not_applicable evidence is generic/duplicated')
  return problems
}

function objectiveProgressEvidenceProblems(state) {
  if (!isSchemaV2(state)) return []
  const problems = []
  for (const entry of Array.isArray(state?.roundLog) ? state.roundLog : []) {
    if (entry?.objectiveCriterionAdvanced !== true) continue
    const ids = Array.isArray(entry.objectiveCriterionIds) ? entry.objectiveCriterionIds : []
    if (ids.length === 0) problems.push(`round ${entry.round ?? '?'}: objectiveCriterionAdvanced without objectiveCriterionIds`)
    for (const id of ids) if (!hasCriterionEvidence(state, id)) problems.push(`round ${entry.round ?? '?'}: ${id} lacks criteriaEvidence`)
  }
  return [...new Set(problems)]
}

function failureHarvestProblems(state) {
  if (!isSchemaV2(state)) return []
  const problems = []
  const entries = Array.isArray(state?.roundLog) ? state.roundLog : []
  const allowedActions = new Set(['capture', 'distill', 'improve', 'strengthen', 'consolidate', 'organize', 'retire', 'keep-using'])
  for (const entry of entries) {
    if (!allowedActions.has(entry?.knowledgeAction)) problems.push('round ' + String(entry?.round) + ' has invalid/missing knowledgeAction: ' + String(entry?.knowledgeAction))
  }
  const last = entries.length > 0 ? entries[entries.length - 1] : undefined
  if (last && ['capture', 'distill', 'improve', 'strengthen', 'consolidate', 'organize', 'retire'].includes(last.knowledgeAction)) {
    if (typeof last.knowledgeTarget !== 'string' || last.knowledgeTarget.trim().length === 0) problems.push('latest round knowledgeTarget missing; link the knowledge action to a concrete target artifact or skill')
    const evidence = last.knowledgeEvidence
    const validEvidence = typeof evidence === 'string' ? evidence.trim().length > 0 : Array.isArray(evidence) && evidence.some(item => typeof item === 'string' && item.trim().length > 0)
    if (!validEvidence) problems.push('latest round knowledgeEvidence missing; link the knowledge action to concrete evidence')
  }
  const unverified = unverifiedSkillsUsed(state)
  if (unverified.length > 0) problems.push(`unverified skillsUsed: ${unverified.join(', ')}`)
  return problems
}

function claimEvidenceProblems(state) {
  if (!isSchemaV2(state)) return []
  const problems = []
  for (const entry of Array.isArray(state?.roundLog) ? state.roundLog : []) {
    const round = entry?.round ?? '?'
    const progress = entry?.progressEvidence
    if (typeof progress !== 'string' || progress.trim().length === 0) problems.push(`round ${round}: progressEvidence missing`)
    if (!Array.isArray(entry?.newEvidence) || entry.newEvidence.length === 0) problems.push(`round ${round}: newEvidence missing`)
  }
  return problems
}

function deepDiveProblems(state) {
  if (!isSchemaV2(state)) return []
  const problems = []
  for (const approach of Array.isArray(state?.approaches) ? state.approaches : []) {
    if (!CANDIDATE_APPROACH_STATUSES.has(approach?.status ?? 'untested')) continue
    const bucket = String(approach?.bucket ?? '').toLowerCase()
    if (bucket !== 'deep-dive' && bucket !== 'deep_dive' && approach?.deepDiveRequired !== true) continue
    const evidence = approach?.deepDive
    for (const field of ['sourcePath', 'roleReachability', 'invariant', 'proof']) {
      const value = evidence?.[field]
      if (typeof value !== 'string' || value.trim().length === 0) problems.push(`${approach.id ?? '?'}:${field}`)
    }
  }
  return problems
}

function canonicalStatusForGoal(goal) {
  if (goal?.phase === 'active') return 'ACTIVE'
  if (goal?.phase === 'paused') return 'PAUSED'
  if (goal?.phase === 'blocked') return 'BLOCKED'
  if (goal?.phase === 'complete') return 'DONE'
  return undefined
}

function statePauseConflict(state, goal) {
  if (!isSchemaV2(state)) return undefined
  if (state?.pauseReason && goal?.phase === 'active') return 'pauseReason is set while goal is active'
  if (!state?.pauseReason && goal?.phase === 'paused') return 'goal is paused while state has no pauseReason'
  if (goal?.phase === 'paused' && state?.status === 'EXHAUSTED' && state?.pauseReason === 'portfolio-exhausted') return undefined
  const expected = canonicalStatusForGoal(goal)
  if (expected !== undefined && typeof state?.status === 'string' && state.status !== expected) return `state.status ${state.status} != goal.phase ${goal?.phase}`
  return undefined
}

function independentCriticProvenanceProblems(state) {
  if (!isSchemaV2(state)) return []
  const problems = []
  const rows = Array.isArray(state?.subagentResults) ? state.subagentResults : []
  for (const review of (Array.isArray(state?.criticReviews) ? state.criticReviews : [])) {
    if (review?.independent !== true) continue
    const backed = rows.some(r => {
      if (r?.verified !== true || r?.critic !== review?.critic || Number(r?.round) !== Number(review?.round) || r?.verdict !== review?.verdict || typeof r?.sourceArtifact !== 'string' || r.sourceArtifact.trim().length === 0 || !Array.isArray(r?.findings) || r.findings.length === 0 || !Array.isArray(r?.actions) || r.actions.length === 0) return false
      try {
        const raw = readFileSync(path.resolve(r.sourceArtifact), 'utf8')
        if (typeof r.artifactSha256 !== 'string' || createHash('sha256').update(raw).digest('hex') !== r.artifactSha256) return false
        const a = JSON.parse(raw)
        return a?.critic === r.critic && Number(a?.round) === Number(r.round) && a?.verdict === r.verdict && JSON.stringify(a?.findings) === JSON.stringify(r.findings) && JSON.stringify(a?.actions) === JSON.stringify(r.actions)
      } catch { return false }
    })
    if (!backed) problems.push(`independent critic review round ${review?.round ?? '?'} lacks content-bound subagentResult provenance`)
  }
  return problems
}

function unresolvedLeadContractProblems(state) {
  if (!isSchemaV2(state)) return []
  const problems = []
  for (const lead of (Array.isArray(state?.unresolvedLeads) ? state.unresolvedLeads : [])) {
    if (lead?.status === 'resolved' || lead?.status === 'blocked' || lead?.status === 'dropped') continue
    const id = lead?.id ?? '?'
    if (typeof lead?.reason !== 'string' || lead.reason.trim().length === 0) problems.push(`open unresolvedLead ${id}: reason missing (legacy description/approachIds schema is invalid)`)
    if (Array.isArray(lead?.approachIds) && !Array.isArray(lead?.residualRefs)) problems.push(`open unresolvedLead ${id}: legacy approachIds without residualRefs`)
    if (lead?.residualRefs !== undefined && !Array.isArray(lead.residualRefs)) problems.push(`open unresolvedLead ${id}: residualRefs must be an array`)
  }
  return problems
}

function stateConsistencyProblems(state, goal) {
  const problems = []
  if (!isSchemaV2(state)) return problems
  const pauseConflict = statePauseConflict(state, goal)
  if (pauseConflict !== undefined) problems.push(pauseConflict)
  problems.push(...roundClockProblems(state, goal))
  const log = Array.isArray(state.roundLog) ? state.roundLog : []
  for (let index = 1; index < log.length; index++) {
    if (Number(log[index]?.round) < Number(log[index - 1]?.round)) { problems.push('roundLog order is not monotonic'); break }
  }
  if (state.exhaustionReview !== undefined && Number(state.exhaustionReview?.approachCount) !== (Array.isArray(state.approaches) ? state.approaches.length : 0)) {
    problems.push('exhaustionReview.approachCount is stale')
  }
  problems.push(...unresolvedLeadContractProblems(state))
  problems.push(...independentCriticProvenanceProblems(state))
  return problems
}

function goalLocalRound(goal) {
  const started = Number(goal?.roundsStarted)
  return Number.isFinite(started) ? started + 1 : NaN
}

// The DSH goal clock restarts at 0 when a continuation goal is created, but a campaign's
// roundLog is durable across goal sessions. Keep the campaign round authoritative and bind it
// to the current goal with an explicit offset/watermark; never reset roundLog history.
function roundClockProblems(state, goal) {
  const goalRound = goalLocalRound(goal)
  if (!Number.isFinite(goalRound)) return []
  const round = Number(state?.round)
  if (!Number.isFinite(round)) return ['state.round missing']
  const offset = Number(state?.goalRoundOffset)
  if (Number.isInteger(offset) && offset >= 0) {
    return round === goalRound + offset ? [] : [`state.round ${round} != campaign round ${goalRound + offset} (goal round ${goalRound} + offset ${offset})`]
  }
  if (state?.goalId !== undefined && Number(state?.goalRoundWatermark) === goalRound && round !== goalRound) {
    return [`state.round ${round} != goal.round ${goalRound}`]
  }
  return []
}

function reconcileRoundClock(state, goal) {
  const goalRound = goalLocalRound(goal)
  if (!Number.isFinite(goalRound)) return state?.round
  const log = Array.isArray(state?.roundLog) ? state.roundLog : []
  const hasLogFor = value => log.some(entry => Number(entry?.round) === Number(value))
  const current = Number(state?.round)
  const sameGoal = state?.goalId === goal?.id
  if (!sameGoal) {
    const target = Number.isFinite(current) && current > goalRound && hasLogFor(current) ? current + 1 : goalRound
    state.round = target
    state.goalId = goal?.id ?? null
    state.goalRoundWatermark = goalRound
    state.goalRoundOffset = target - goalRound
  } else if (Number(state.goalRoundWatermark) !== goalRound) {
    const previous = Number(state.goalRoundWatermark)
    const delta = Number.isFinite(previous) ? Math.max(1, goalRound - previous) : 1
    const base = Number.isFinite(current) ? current : goalRound
    state.round = Math.max(goalRound, base + delta)
    state.goalRoundWatermark = goalRound
    state.goalRoundOffset = state.round - goalRound
  } else if (!Number.isFinite(current)) {
    const offset = Number(state.goalRoundOffset)
    state.round = goalRound + (Number.isInteger(offset) && offset >= 0 ? offset : 0)
  }
  return state.round
}

export { completionAuditProblems, preCompletionAuditProblems }

function completionEvidenceCycleId(state) {
  return state?.completionEvidenceCycleId
}

function completionEvidenceCycleProblems(state) {
  if (!isSchemaV3(state)) return []
  const list = Array.isArray(state.completionEvidence) ? state.completionEvidence : []
  const problems = []
  for (const entry of list) {
    if (entry && typeof entry === 'object' && entry.cycleId !== undefined && entry.cycleId !== state.cycleId) problems.push('completionEvidence cycleId mismatch')
  }
  return [...new Set(problems)]
}

function preCompletionAuditProblems(state, goal) {
  if (!isSchemaV3(state)) return ['legacy state']
  const problems = []
  if (state?.migrationRequiresReview === true) problems.push('migration requires review')
  if (typeof state.cycleId !== 'string' || state.cycleId.trim().length === 0) problems.push('cycleId missing')
  problems.push(...roundClockProblems(state, goal))
  const log = Array.isArray(state.roundLog) ? state.roundLog : []
  if (log.length > 0 && Number(log[log.length - 1]?.round) !== Number(state.round)) problems.push('latest roundLog round does not match RUNSTATE.round')
  if (completionEvidenceCycleId(state) !== state.cycleId) problems.push('completionEvidenceCycleId mismatch')
  if ((Array.isArray(state.criticReviews) ? state.criticReviews : []).length === 0) problems.push('goal complete without critic review')
  problems.push(...freshIndependentReadyCriticProblems(state))
  if (state.methodFreshness?.round !== undefined && Number(state.methodFreshness.round) !== Number(state.round)) problems.push('methodFreshness.round is stale')
  if (openBlockers(state).length > 0 || openUnresolvedLeads(state).length > 0) problems.push('open blockers or unresolved leads remain')
  if (unsatisfiedCriteria(state).length > 0) problems.push('acceptance criteria lack criteriaEvidence')
  if (completionEvidenceOf(state).length === 0) problems.push('completionEvidence is empty')
  return problems
}

function freshIndependentReadyCriticProblems(state) {
  const latest = latestCriticReview(state)
  if (latest === undefined) return ['fresh independent ready critic review missing']
  const independent = latest.independent === true
    && ['complete', 'ready'].includes(latest.verdict)
    && Number(latest.round) === Number(state.round)
  if (!independent) return [`fresh independent ready critic review missing for round ${state.round}`]
  const backed = (Array.isArray(state.subagentResults) ? state.subagentResults : []).some(row => {
    if (row?.verified !== true || row?.critic !== latest.critic || Number(row?.round) !== Number(latest.round) || row?.verdict !== latest.verdict) return false
    if (typeof row.sourceArtifact !== 'string' || !Array.isArray(row.findings) || row.findings.length === 0 || !Array.isArray(row.actions) || row.actions.length === 0) return false
    try {
      const raw = readFileSync(path.resolve(row.sourceArtifact), 'utf8')
      if (typeof row.artifactSha256 !== 'string' || createHash('sha256').update(raw).digest('hex') !== row.artifactSha256) return false
      const artifact = JSON.parse(raw)
      return artifact?.critic === row.critic && Number(artifact?.round) === Number(row.round) && artifact?.verdict === row.verdict
        && JSON.stringify(artifact?.findings) === JSON.stringify(row.findings) && JSON.stringify(artifact?.actions) === JSON.stringify(row.actions)
    } catch { return false }
  })
  return backed ? [] : ['fresh independent ready critic review lacks content-bound provenance']
}

function completionAuditProblems(state, goal) {
  if (!isSchemaV3(state) || goal?.phase !== 'complete') return []
  const problems = preCompletionAuditProblems(state, goal)
  if (state.status !== 'DONE') problems.push('goal complete but RUNSTATE.status is not DONE')
  return problems
}

function routeRecoveryProblems(state, goal) {
  if (!isSchemaV3(state)) return []
  const reasons = []
  const log = Array.isArray(state?.roundLog) ? state.roundLog : []
  const latest = log.length ? Number(log[log.length - 1]?.round) : 0
  const approaches = Array.isArray(state?.approaches) ? state.approaches : []
  if (state?.status === 'EXHAUSTED' && goal?.phase === 'active') reasons.push('exhausted RUNSTATE while goal is active')
  if (state?.status === 'ACTIVE' && state?.ideaExpansionPolicy?.enabled === false && approaches.length > 0 && approaches.every(a => !CANDIDATE_APPROACH_STATUSES.has(a?.status ?? 'untested'))) reasons.push('terminal portfolio while RUNSTATE is ACTIVE')
  if (state?.status === 'ACTIVE' && log.length === 0 && (Number(state?.round ?? 1) > 1 || Number(goal?.roundsStarted ?? 0) > 0)) reasons.push('ACTIVE RUNSTATE has no roundLog')
  if (state?.status === 'ACTIVE' && log.length > 0 && latest < Number(state?.round ?? 0) - 1) reasons.push(`roundLog gap: latest ${latest} vs round ${state.round}`)
  if (state?.status === 'ACTIVE' && noNextAction(state?.nextAction) && !(state?.ideaExpansionPolicy?.enabled !== false && approaches.length > 0 && approaches.every(a => !CANDIDATE_APPROACH_STATUSES.has(a?.status ?? 'untested')))) reasons.push('ACTIVE RUNSTATE has empty nextAction')
  if (state?.status === 'ACTIVE' && state?.methodFreshness?.round !== undefined && Number(state.methodFreshness.round) < Number(state?.round ?? 0) - freshnessHorizonFor(state)) reasons.push('freshness is stale beyond horizon')
  const criticGate = criticGateFor(state)
  if (state?.status === 'ACTIVE' && criticGate !== undefined && Number(criticGate?.round ?? 0) < Number(state?.round ?? 0)) reasons.push('critic park/pivot without newer route evidence')
  return reasons
}

function routeRecoveryReadinessProblems(state) {
  const problems = []
  if (!Array.isArray(state?.orderMatrix) || state.orderMatrix.length !== 37) problems.push('orderMatrix must have 37 entries')
  if (!Array.isArray(state?.coverageMatrix) || state.coverageMatrix.length !== 37) problems.push('coverageMatrix must have 37 entries')
  if (orderMatrixProblems(state).length) problems.push('orderMatrix invalid: ' + orderMatrixProblems(state).slice(0, 8).join('; '))
  if (coverageAuditProblems(state).length) problems.push('coverageMatrix invalid: ' + coverageAuditProblems(state).slice(0, 8).join('; '))
  if (strategyReviewProblems(state).length) problems.push('strategyReview invalid')
  if (domainAdapterProblems(state).length) problems.push('domainAdapter invalid')
  const log = Array.isArray(state?.roundLog) ? state.roundLog : []
  const round = Number(state?.round ?? 0)
  const latestLogged = log.length ? Number(log[log.length - 1]?.round) : 0
  if (log.length === 0 || latestLogged < round - 1) problems.push('roundLog behind target round')
  const horizon = freshnessHorizonFor(state)
  if (state?.methodFreshness?.round !== undefined && Number(state.methodFreshness.round) < round - (Number.isFinite(horizon) ? horizon : 5)) problems.push('methodFreshness stale')
  if (!Array.isArray(state?.criticReviews) || state.criticReviews.length === 0) problems.push('critic review missing')
  if (unresolvedLeadContractProblems(state).length) problems.push('unresolvedLead contract invalid')
  if (independentCriticProvenanceProblems(state).length) problems.push('independent critic provenance invalid')
  if (budgetStopProblems(state).length) problems.push('budget exceeded')
  if (subagentResultProblems(state).length) problems.push('subagent result verification incomplete')
  if (completionEvidenceCycleId(state) !== state.cycleId) problems.push('completionEvidenceCycleId mismatch')
  return problems
}

export function prepareRouteRecovery(state, goal, seed) {
  if (!isSchemaV3(state)) throw new Error('route recovery requires schemaVersion 3')
  if (routeRecoveryProblems(state, goal).length === 0) throw new Error('route recovery is not required')
  if (state.recoveredFromCycleId) throw new Error('route recovery already applied; manual repair required')
  if (Array.isArray(state.recoveryArchive) && state.recoveryArchive.length > 0) throw new Error('route recovery already applied; manual repair required')
  const archived = JSON.parse(JSON.stringify(state))
  archived.recoveredFromCycleId = state.cycleId
  archived.recoveredAt = new Date().toISOString()
  const next = JSON.parse(JSON.stringify(state))
  next.recoveredFromCycleId = state.cycleId
  next.cycleId = `recovered-${state.cycleId}-${Date.now()}`
  next.completionEvidence = []
  next.completionEvidenceCycleId = next.cycleId
  next.status = 'ACTIVE'
  next.round = Math.max(Number(state?.round ?? 0), Number(goal?.roundsStarted ?? 0) + 1)
  next.nextAction = typeof seed === 'string' && seed.trim() ? seed.trim() : 'resume after validated route recovery'
  next.pauseReason = null
  next.resumeCondition = null
  next.pausedAt = null
  next.recoveryArchive = [...(state.recoveryArchive ?? []), archived]
  next.recoveryAttempts = Number(state.recoveryAttempts ?? 0) + 1
  next.exhaustionReview = { cycleId: next.cycleId, startedRound: next.round, approachCount: Array.isArray(next.approaches) ? next.approaches.length : 0, researchChecked: false, criticChecked: false, expansionAttempts: 0, newApproachesFound: 0, unresolvedLeads: [] }
  const readiness = routeRecoveryReadinessProblems(next)
  if (readiness.length > 0) throw new Error('route recovery readiness validation failed: ' + readiness.join('; '))
  return next
}

function budgetStopProblems(state) {
  const b = state?.budget ?? {}
  const m = state?.metrics ?? {}
  const problems = []
  const maxTokens = Number(b.tokenBudget ?? NaN)
  const projectedFirstPreflight = Math.ceil((JSON.stringify(state ?? {}).length + 2000) / 4)
  const recordedUsage = Number(m.tokenUsage ?? m.preflightEstimatedTokens ?? 0)
  const usage = Number(m.preflightCount ?? 0) === 0 ? Math.max(projectedFirstPreflight, recordedUsage) : recordedUsage
  if (Number.isFinite(maxTokens) && maxTokens > 0 && usage > maxTokens) problems.push('token budget exceeded')
  const maxTools = Number(b.toolCallBudget ?? NaN)
  if (Number.isFinite(maxTools) && maxTools > 0 && Number(m.toolCalls ?? 0) > maxTools) problems.push('tool call budget exceeded')
  return problems
}

function maybeAutoExtendBudget(state) {
  const budget = state?.budget
  if (budget === null || typeof budget !== 'object' || budget.autoContinue !== true) return false
  if (budgetStopProblems(state).length === 0) return false
  const max = Number(budget.maxContinuations ?? 0)
  const used = Number(state?.metrics?.autoContinuations ?? 0)
  if (!(Number.isFinite(max) && max > used)) return false
  const tokens = Number(state?.metrics?.tokenUsage ?? state?.metrics?.preflightEstimatedTokens ?? 0)
  const projected = Math.ceil((JSON.stringify(state ?? {}).length + 2000) / 4)
  if (Number.isFinite(Number(budget.tokenBudget)) && tokens > Number(budget.tokenBudget)) {
    budget.tokenBudget = Math.max(Number(budget.tokenBudget) * 2, tokens + 1000, projected + 1000)
  } else if (Number.isFinite(Number(budget.tokenBudget)) && projected > Number(budget.tokenBudget)) {
    budget.tokenBudget = Math.max(Number(budget.tokenBudget) * 2, projected + 1000)
  }
  const tools = Number(state?.metrics?.toolCalls ?? 0)
  if (Number.isFinite(Number(budget.toolCallBudget)) && tools > Number(budget.toolCallBudget)) {
    budget.toolCallBudget = Math.max(Number(budget.toolCallBudget) * 2, tools + 20)
  }
  state.metrics = state.metrics !== null && typeof state.metrics === 'object' ? state.metrics : {}
  state.metrics.autoContinuations = used + 1
  state.autoContinueHistory = [...(Array.isArray(state.autoContinueHistory) ? state.autoContinueHistory : []), {
    round: state.round ?? null,
    at: new Date().toISOString(),
    continuation: used + 1,
    maxContinuations: max,
    tokenBudget: budget.tokenBudget ?? null,
    toolCallBudget: budget.toolCallBudget ?? null,
  }]
  return true
}

function subagentAccountingProblems(state) {
  if (!isSchemaV2(state)) return []
  const calls = Number(state?.metrics?.subagentCalls ?? 0)
  const results = Array.isArray(state?.subagentResults) ? state.subagentResults.length : 0
  if (Number.isFinite(calls) && calls > results) return [`subagentCalls ${calls} exceeds subagentResults ${results}; reconcile call accounting before continuing`]
  return []
}

function subagentResultProblems(state) {
  if (state?.subagentPolicy?.requireResultVerification === false) return []
  if (Number(state?.metrics?.subagentCalls ?? 0) <= 0) return []
  const results = Array.isArray(state?.subagentResults) ? state.subagentResults : []
  const verified = results.filter(r => {
    if (r?.verified !== true || typeof r?.sourceArtifact !== 'string' || r.sourceArtifact.trim().length === 0 || !Array.isArray(r?.findings) || r.findings.length === 0 || !Array.isArray(r?.actions) || r.actions.length === 0) return false
    let artifact
    try {
      const raw = readFileSync(path.resolve(r.sourceArtifact), 'utf8')
      if (typeof r.artifactSha256 !== 'string' || createHash('sha256').update(raw).digest('hex') !== r.artifactSha256) return false
      artifact = JSON.parse(raw)
    } catch { return false }
    return artifact?.critic === r.critic && Number(artifact?.round) === Number(r.round) && artifact?.verdict === r.verdict && JSON.stringify(artifact?.findings) === JSON.stringify(r.findings) && JSON.stringify(artifact?.actions) === JSON.stringify(r.actions)
  })
  const bad = results.filter(r => r?.verified === true && !verified.includes(r))
  if (bad.length > 0) return ['verified subagent result lacks auditable provenance: ' + bad.map(r => r?.critic ?? '?').join(', ')]
  return verified.length > 0 ? [] : ['subagent launch exists but no verified integrated result with findings and actions']
}

function blockerRetryEvidenceProblems(state) {
  const problems = []
  for (const blocker of openBlockers(state)) {
    const retries = Number(blocker?.retryCount ?? blocker?.attempts ?? 0)
    if (retries > 0) {
      const evidence = Array.isArray(blocker.newEvidenceSinceLastAttempt) ? blocker.newEvidenceSinceLastAttempt.filter(x => String(x).trim().length > 0) : []
      if (evidence.length === 0) problems.push('blocker ' + (blocker.id ?? '?') + ' retry ' + retries + ' lacks new evidence since last attempt')
    }
  }
  return problems
}

function newRootCauseFamilyProblems(state) {
  const review = latestCriticReview(state)
  if (!review || !['park', 'pivot'].includes(review.verdict)) return []
  if (criticReviewScope(review) === 'approach') return []
  if (criticReviewScope(review) === 'external' && criticGateFor(state) === undefined) return []
  const families = terminalFamilySet(state)
  const reviewRound = Number(review.round)
  const fresh = (Array.isArray(state.approaches) ? state.approaches : []).some(a =>
    isOpenApproach(a)
    && typeof a.rootCauseFamily === 'string' && a.rootCauseFamily.trim().length > 0
    && !families.has(a.rootCauseFamily)
    && Number.isFinite(Number(a.createdAtRound))
    && Number(a.createdAtRound) > reviewRound
  )
  return fresh ? [] : ['critic park/pivot resume requires an open approach with a new rootCauseFamily']
}

function noveltyGateProblems(state) {
  if (state?.noveltyPolicy?.hardGate !== true) return []
  const families = new Set((Array.isArray(state?.approaches) ? state.approaches : [])
    .filter(approach => CANDIDATE_APPROACH_STATUSES.has(approach?.status ?? 'untested'))
    .map(approach => approach?.rootCauseFamily)
    .filter(family => typeof family === 'string' && family.trim().length > 0))
  return families.size >= 2 ? [] : ['hard novelty quota requires at least two open root-cause families']
}

function consolidationProblems(state) {
  if (state?.consolidationPolicy?.enabled === false) return []
  const seen = new Map()
  for (const a of (Array.isArray(state.approaches) ? state.approaches : [])) {
    if (!isOpenApproach(a) || !a.rootCauseFamily) continue
    if (seen.has(a.rootCauseFamily)) return ['open approaches ' + seen.get(a.rootCauseFamily) + ' and ' + a.id + ' share rootCauseFamily ' + a.rootCauseFamily + '; consolidate before adding another']
    seen.set(a.rootCauseFamily, a.id)
  }
  return []
}

const CLOSURE_DEPTHS = new Set(['source_read','source_assertion','unit_test','local_fork','differential','poc','impact_demo'])
function residualClosureProblems(state) {
  if (state?.residualPolicy?.enabled === false) return []
  const problems = []
  for (const a of (Array.isArray(state?.approaches) ? state.approaches : [])) {
    if (!['negative','closed'].includes(a?.status)) continue
    if (!CLOSURE_DEPTHS.has(a?.closureDepth)) problems.push((a.id ?? '?') + ': closureDepth missing or invalid')
    for (const key of ['killedLeads','residualLeads','testedInvariants','untestedPaths']) {
      if (!Array.isArray(a?.[key])) problems.push((a.id ?? '?') + ': ' + key + ' must be an array')
    }
    const residualItems = [...(Array.isArray(a?.residualLeads) ? a.residualLeads : []), ...(Array.isArray(a?.untestedPaths) ? a.untestedPaths : [])].filter(x => typeof x === 'string' && x.trim().length > 0)
    if (residualItems.length > 0) {
      const leads = openUnresolvedLeads(state)
      if (leads.length === 0) problems.push((a.id ?? '?') + ': residual/untested leads exist but unresolvedLeads has no open lead')
      for (const item of residualItems) {
        const mapped = leads.some(l => Array.isArray(l.residualRefs) && l.residualRefs.some(ref => ref && typeof ref === 'object' && ref.approachId === a.id && ref.item === item))
        if (!mapped) problems.push((a.id ?? '?') + ': residual item not mapped by structured residualRefs to open unresolvedLead: ' + item)
      }
    }
  }
  if (openUnresolvedLeads(state).length > 0 && !(Array.isArray(state?.approaches) ? state.approaches : []).some(a => ['residualLeads','untestedPaths'].some(k => Array.isArray(a?.[k]) && a[k].some(x => typeof x === 'string' && x.trim().length > 0)))) problems.push('open unresolvedLeads exist but no approach residualLeads/untestedPaths items (prose residual mismatch)')
  return problems
}
function ideaExpansionProblems(state) {
  if (state?.ideaExpansionPolicy?.enabled === false || !state?.exhaustionReview) return []
  const open = (Array.isArray(state?.approaches) ? state.approaches : []).filter(a => CANDIDATE_APPROACH_STATUSES.has(a?.status ?? 'untested'))
  if (open.length > 0) return []
  const problems = []
  const passes = Array.isArray(state?.ideaExpansion?.passes) ? state.ideaExpansion.passes : []
  const required = Math.max(1, Math.min(2, Number(state?.budget?.expansionAttempts ?? 2)))
  if (passes.length < required) problems.push('ideaExpansion needs ' + required + ' completed pass(es)')
  for (let i=0;i<passes.length;i++) {
    const phases = Array.isArray(passes[i]?.phases) ? passes[i].phases : []
    for (const need of ['residual-mining','external-research','red-team']) if (!phases.includes(need)) problems.push('ideaExpansion pass ' + (i+1) + ' missing ' + need)
  }
  if (Number(state?.ideaExpansion?.newApproachesFound ?? 0) > 0) problems.push('ideaExpansion reports new approaches but none is open/untested')
  if (typeof state?.strategyReview?.nextApproachSeed === 'string' && state.strategyReview.nextApproachSeed.trim().length > 0) problems.push('strategyReview.nextApproachSeed remains non-empty')
  if (state?.exhaustionPolicy?.requireIndependentCritic !== false) {
    const latest = latestCriticReview(state)
    const independent = latest?.independent === true && latest?.verdict === 'complete' && Number(latest?.round) === Number(state?.round) && typeof latest?.critic === 'string' && latest.critic.trim().length > 0
    const backed = (Array.isArray(state?.subagentResults) ? state.subagentResults : []).some(r => {
      if (r?.verified !== true || r?.critic !== latest?.critic || Number(r?.round) !== Number(latest?.round) || r?.verdict !== 'complete' || typeof r?.sourceArtifact !== 'string' || r.sourceArtifact.trim().length === 0 || !Array.isArray(r?.findings) || r.findings.length === 0 || !Array.isArray(r?.actions) || r.actions.length === 0) return false
      try {
        const a = JSON.parse(readFileSync(path.resolve(r.sourceArtifact), 'utf8'))
        return a?.critic === r.critic && Number(a?.round) === Number(r.round) && a?.verdict === 'complete' && JSON.stringify(a?.findings) === JSON.stringify(r.findings) && JSON.stringify(a?.actions) === JSON.stringify(r.actions)
      } catch { return false }
    })
    if (!independent || !backed) problems.push('independent exhaustion critic review missing provenance-backed subagentResult')
  }
  return problems
}

function evaluateCampaign(state, goal) {
  if (!isSchemaV3(state)) return { code: 'LEGACY_SCHEMA', reason: 'RUNSTATE is not schemaVersion 3; migrate before relying on the current gates' }
  if (Number(state?.contractVersion) !== 1) return { code: 'CONTRACT_VERSION_REQUIRED', reason: 'RUNSTATE lacks the current contractVersion=1 contract; migrate or explicitly revalidate before relying on the current gates' }
  if (state?.migrationRequiresReview === true) return { code: 'MIGRATION_REVIEW_REQUIRED', reason: 'migrated state requires fresh critic, per-order revalidation and closure review before terminal use' }
  const pauseConflict = statePauseConflict(state, goal)
  if (pauseConflict !== undefined) return { code: 'STATE_PAUSE_CONFLICT', reason: pauseConflict }
  const consistency = stateConsistencyProblems(state, goal)
  if (consistency.length > 0) return { code: 'STATE_INCONSISTENT', reason: consistency.join('; ') }
  const budgetStop = budgetStopProblems(state)
  if (budgetStop.length > 0) return { code: 'BUDGET_EXCEEDED', reason: budgetStop.join('; ') }
  const subagentResult = subagentResultProblems(state)
  if (subagentResult.length > 0) return { code: 'SUBAGENT_RESULT_VERIFICATION_REQUIRED', reason: subagentResult.join('; ') }
  const subagentAccounting = subagentAccountingProblems(state)
  if (subagentAccounting.length > 0) return { code: 'SUBAGENT_ACCOUNTING_MISMATCH', reason: subagentAccounting.join('; ') }
  const domainAdapter = domainAdapterProblems(state)
  if (domainAdapter.length > 0) return { code: 'DOMAIN_ADAPTER_INCOMPLETE', reason: domainAdapter.join(', ') }
  const strategyReview = strategyReviewProblems(state)
  if (strategyReview.length > 0) return { code: 'STRATEGY_REVIEW_REQUIRED', reason: strategyReview.join(', ') }
  const negativeRouting = negativeLessonRoutingProblems(state)
  if (negativeRouting.length > 0) return { code: 'NEGATIVE_ROUTING_REQUIRED', reason: negativeRouting.join(', ') }
  const roundLogIntegrity = roundLogIntegrityProblems(state)
  if (roundLogIntegrity.length > 0) return { code: 'ROUNDLOG_INTEGRITY_REQUIRED', reason: roundLogIntegrity.join('; ') }
  const evidenceDedup = evidenceDedupProblems(state)
  if (evidenceDedup.length > 0) return { code: 'DUPLICATE_EVIDENCE', reason: evidenceDedup.slice(0, 8).join('; ') }
  const strategyCritic = strategyCriticProblems(state)
  if (strategyCritic.length > 0) return { code: 'STRATEGY_CRITIC_REQUIRED', reason: strategyCritic.join('; ') }
  const ideaProblems = ideaExpansionProblems(state)
  if (ideaProblems.length > 0) return { code: 'IDEA_EXPANSION_REQUIRED', reason: ideaProblems.slice(0,8).join('; ') }
  const routeRecovery = routeRecoveryProblems(state, goal)
  if (routeRecovery.length > 0) return { code: 'ROUTE_RECOVERY_REQUIRED', reason: routeRecovery.join('; ') }
  const closureMissing = closedApproachesMissingClosure(state)
  if (closureMissing.length > 0) return { code: 'CLOSURE_EVIDENCE_REQUIRED', reason: closureMissing.map(item => item.id).join(', ') }
  const residualClosure = residualClosureProblems(state)
  if (residualClosure.length > 0) return { code: 'RESIDUAL_CLOSURE_REQUIRED', reason: residualClosure.slice(0,8).join('; ') }
  const promotion = deliverablePromotionProblems(state)
  if (promotion.length > 0) return { code: 'DELIVERABLE_PROMOTION_INCOMPLETE', reason: promotion.join('; ') }
  const harvest = failureHarvestProblems(state)
  if (harvest.length > 0) return { code: 'FAILURE_HARVEST_REQUIRED', reason: harvest.join('; ') }
  const objectiveEvidence = objectiveProgressEvidenceProblems(state)
  if (objectiveEvidence.length > 0) return { code: 'OBJECTIVE_EVIDENCE_REQUIRED', reason: objectiveEvidence.join('; ') }
  const orderAudit = orderMatrixProblems(state)
  if (orderAudit.length > 0) return { code: 'ORDER_AUDIT_INCOMPLETE', reason: orderAudit.slice(0, 8).join('; ') + (orderAudit.length > 8 ? '; …' : '') }
  const coverage = coverageAuditProblems(state)
  if (coverage.length > 0) return { code: 'COVERAGE_AUDIT_INCOMPLETE', reason: coverage.slice(0, 8).join('; ') + (coverage.length > 8 ? '; …' : '') }
  const deepDive = deepDiveProblems(state)
  if (deepDive.length > 0) return { code: 'DEEP_DIVE_INCOMPLETE', reason: deepDive.join('; ') }
  const claimEvidence = claimEvidenceProblems(state)
  if (claimEvidence.length > 0) return { code: 'CLAIM_EVIDENCE_REQUIRED', reason: claimEvidence.slice(0, 8).join('; ') + (claimEvidence.length > 8 ? '; …' : '') }
  const consolidationGate = consolidationProblems(state)
  if (consolidationGate.length > 0) return { code: 'CONSOLIDATION_REQUIRED', reason: consolidationGate.join('; ') }
  const familyGate = newRootCauseFamilyProblems(state)
  if (familyGate.length > 0) return { code: 'NEW_ROOT_CAUSE_FAMILY_REQUIRED', reason: familyGate.join('; ') }
  const noveltyGate = noveltyGateProblems(state)
  if (noveltyGate.length > 0) return { code: 'NOVELTY_QUOTA_REQUIRED', reason: noveltyGate.join('; ') }
  const retryGate = blockerRetryEvidenceProblems(state)
  if (retryGate.length > 0) return { code: 'BLOCKER_RETRY_EVIDENCE_REQUIRED', reason: retryGate.join('; ') }
  if (goal?.phase === 'paused') return { code: 'PAUSED', reason: state.statusReason ?? state.pauseReason ?? 'paused' }
  if (goal?.phase === 'blocked') return { code: 'BLOCKED', reason: state.statusReason ?? 'blocked' }
  if (goal?.phase === 'complete') return { code: 'DONE', reason: 'goal complete' }
  if (completionEvidenceProblems(state, goal).length === 0) return { code: 'DONE_READY', reason: 'all criteria and terminal evidence are complete' }
  if (researchDueFor(state, state.round, goal)) return { code: 'RESEARCH_REQUIRED', reason: 'current-round research is due' }
  const criticGate = criticGateFor(state)
  if (criticGate !== undefined) return { code: 'CRITIC_GATE', reason: `last critic verdict=${criticGate.verdict}` }
  if (freshnessDueFor(state, state.round)) return { code: 'FRESHNESS_REQUIRED', reason: 'current-round methodFreshness is due' }
  const open = (Array.isArray(state.approaches) ? state.approaches : []).filter(approach => CANDIDATE_APPROACH_STATUSES.has(approach?.status ?? 'untested'))
  if (open.length > 0) return { code: 'CONTINUE', reason: open.map(item => item.id).join(', ') }
  const blockers = openBlockers(state)
  if (blockers.length > 0) {
    const blockProblems = blockingProblems(state)
    if (blockProblems.length > 0) return { code: 'BLOCKER_READINESS_INCOMPLETE', reason: blockProblems.join('; ') }
    return { code: 'UNBLOCK_REQUIRED', reason: blockers.map(blocker => blocker.id ?? '?').join(', ') }
  }
  const review = state.exhaustionReview
  const budget = expansionBudgetFor(state, goal, Array.isArray(state.approaches) ? state.approaches : [])
  if (review?.researchChecked === true && review?.criticChecked === true && Number(review?.newApproachesFound) === 0 && expansionAttemptCount(review?.expansionAttempts) >= budget && Array.isArray(review?.unresolvedLeads) && review.unresolvedLeads.length === 0 && openUnresolvedLeads(state).length === 0) return { code: 'EXHAUSTED_READY', reason: 'portfolio exhausted' }
  return { code: 'EXPANSION_REQUIRED', reason: 'no active/untested approach' }
}

function autoCompletionProblems(state, goal) {
  const evaluation = evaluateCampaign(state, goal)
  return evaluation.code === 'DONE_READY' ? [] : [`${evaluation.code}: ${evaluation.reason ?? ''}`]
}

function openUnresolvedLeads(state) {
  return (Array.isArray(state?.unresolvedLeads) ? state.unresolvedLeads : []).filter(lead => lead?.status !== 'resolved' && lead?.status !== 'blocked' && lead?.status !== 'dropped')
}

function addUnresolvedLead(state, entry) {
  if (!entry || !['blocked', 'inconclusive'].includes(entry.result)) return false
  if (!Array.isArray(state.unresolvedLeads)) state.unresolvedLeads = []
  const id = 'L-' + (entry.round ?? '?') + '-' + (entry.approach ?? entry.approachId ?? '?')
  if (state.unresolvedLeads.some(lead => lead?.id === id)) return false
  const policyRounds = Number(state.unresolvedLeadPolicy?.rounds)
  const remaining = Math.max(1, Number(state.budget?.maxRounds ?? 0) - Number(state.round ?? 0) + 1)
  const derivedDeadline = Math.max(1, Math.ceil(remaining / Math.max(1, (state.approaches ?? []).length)))
  state.unresolvedLeads.push({
    id,
    approachId: entry.approach ?? entry.approachId ?? null,
    reason: entry.reflection ?? entry.result,
    nextAction: entry.nextAction ?? entry.nextExperiment ?? '',
    cost: entry.cost ?? null,
    status: 'open',
    expiresAtRound: Number(state.round ?? 0) + (Number.isFinite(policyRounds) && policyRounds > 0 ? Math.ceil(policyRounds) : derivedDeadline),
  })
  return true
}

function expansionAttemptCount(value) {
  if (Array.isArray(value)) return value.length
  const count = Number(value)
  return Number.isFinite(count) ? count : 0
}

function budgetValue(state, key, legacy) {
  const explicit = Number(state?.budget?.[key])
  if (Number.isFinite(explicit) && explicit > 0) return explicit
  const fallback = Number(legacy)
  return Number.isFinite(fallback) && fallback > 0 ? fallback : undefined
}

function expansionBudgetFor(state, goal, approaches) {
  const explicit = Number(budgetValue(state, 'expansionAttempts', state?.expansionPolicy?.attempts ?? state?.budget?.expansionAttempts))
  if (Number.isFinite(explicit) && explicit > 0) return Math.max(1, Math.ceil(explicit))
  const remaining = Math.max(1, Number(goal?.maxGoalRounds ?? state?.budget?.maxRounds ?? 1) - Number(state?.round ?? 0) + 1)
  return Math.max(1, Math.ceil(remaining / Math.max(1, approaches.length)))
}

function noProgressBudgetFor(state, approach) {
  const explicit = Number(approach?.noProgressBudget ?? state?.noProgressPolicy?.budget)
  if (Number.isFinite(explicit) && explicit > 0) return Math.max(1, Math.ceil(explicit))
  // `cost` is an effort weight, not a no-progress budget. Using it here auto-parked every
  // cost-1 approach after a single non-advancing round (22 of 29 approaches in rc-001-028).
  const fallback = Number(state?.budget?.stallRounds ?? state?.stallPolicy?.budget)
  if (Number.isFinite(fallback) && fallback > 0) return Math.max(1, Math.ceil(fallback))
  return Infinity
}

function autoParkBudgetFor(state, approach) {
  const explicit = Number(approach?.autoParkBudget ?? state?.noProgressPolicy?.autoParkBudget)
  if (Number.isFinite(explicit) && explicit > 0) return Math.max(1, Math.ceil(explicit))
  return noProgressBudgetFor(state, approach)
}

function freshnessDueFor(state, round) {
  const mf = state?.methodFreshness
  const last = Number(mf?.round)
  if (!Number.isFinite(last)) return true
  const checked = typeof mf?.checkedAt === 'string' ? Date.parse(mf.checkedAt) : NaN
  if (!Number.isFinite(checked) || checked > Date.now() + 86400000) return true
  if (!Array.isArray(mf?.sources) || !mf.sources.some(source => typeof source === 'string' && source.trim().length > 0 && sourceIsExternal(source))) return true
  const horizon = freshnessHorizonFor(state)
  return Number(round) - last >= horizon
}

function researchDueFor(state, round, goal) {
  const rounds = Array.isArray(state?.roundLog) ? state.roundLog : []
  const last = rounds[rounds.length - 1]
  const current = Number(round ?? state?.round ?? 0)
  const blockerDue = last !== undefined && ['blocked', 'inconclusive'].includes(last?.result)
  const criticDue = criticGateFor(state) !== undefined
  const stallDue = isSchemaV2(state) && roundsSinceObjectiveProgressFor(state) >= stallBudgetFor(state, goal)
  const expansionDue = isSchemaV2(state) && state?.exhaustionReview !== undefined && expansionAttemptCount(state.exhaustionReview.expansionAttempts) > 0
  const openBlockerDue = isSchemaV2(state) && openBlockers(state).length > 0
  if (state?.researchNeeded !== true && !blockerDue && !criticDue && !stallDue && !expansionDue && !openBlockerDue) return false
  return !hasCurrentResearch(state, current)
}

function isOpenApproach(approach) {
  return !TERMINAL_APPROACH_STATUSES.has(approach?.status)
}

function numberOr(value, fallback) {
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? number : fallback
}

function noProgressRoundsFor(state, approach) {
  const fromField = Number.isFinite(Number(approach?.noProgressRounds)) ? Math.max(0, Math.trunc(Number(approach.noProgressRounds))) : 0
  const log = Array.isArray(state?.roundLog) ? state.roundLog : []
  let count = 0
  for (let index = log.length - 1; index >= 0; index--) {
    const entry = log[index]
    const entryApproach = entry?.approach ?? entry?.approachId
    if (entryApproach !== approach?.id) continue
    if (isObjectiveProgress(entry, state)) break
    if (entry?.result === 'negative' || entry?.result === 'none' || entry?.result === 'no-progress' || entry?.result === 'blocked' || entry?.result === 'inconclusive' || entry?.result === 'partial' || entry?.result === 'positive') count++
    else break
  }
  return Math.max(fromField, count)
}

function approachScore(state, approach) {
  if (!CANDIDATE_APPROACH_STATUSES.has(approach?.status ?? 'untested')) return -Infinity
  const noProgress = noProgressRoundsFor(state, approach)
  const noProgressBudget = noProgressBudgetFor(state, approach)
  if (noProgress >= noProgressBudget) return -Infinity
  const impact = numberOr(approach?.expectedImpact, 1)
  const probability = numberOr(approach?.successProbability, 0.5)
  const infoGain = numberOr(approach?.informationGain, 0.5)
  const priority = numberOr(approach?.priority, 1)
  const cost = Math.max(0.01, numberOr(approach?.cost, 1))
  const novelty = approach?.status === 'untested' ? 1 : 0.75
  const penalty = approach?.status === 'active' && noProgress >= 1 ? Math.max(0.1, 1 - noProgress / Math.max(1, noProgressBudget)) : 1
  return impact * probability * infoGain * priority * novelty * penalty / cost
}

function missingApproachFields(approach, state) {
  const missing = []
  if (typeof approach?.hypothesis !== 'string' || approach.hypothesis.trim().length === 0) missing.push('hypothesis')
  if (!Array.isArray(approach?.acceptanceCriteria) || approach.acceptanceCriteria.length === 0) missing.push('acceptanceCriteria')
  if (!Array.isArray(approach?.derivedFrom) || approach.derivedFrom.length === 0) missing.push('derivedFrom')
  if (typeof approach?.missingLink !== 'string' || approach.missingLink.trim().length === 0) missing.push('missingLink')
  if (typeof approach?.test !== 'string' || approach.test.trim().length === 0) missing.push('test')
  if (isSchemaV2(state)) {
    const objectiveIds = Array.isArray(approach?.objectiveCriterionIds) ? approach.objectiveCriterionIds.filter(id => typeof id === 'string' && id.trim().length > 0) : []
    const hasBlocker = typeof approach?.blockerId === 'string' && approach.blockerId.trim().length > 0
    if (objectiveIds.length === 0 && !hasBlocker) missing.push('objectiveCriterionIds|blockerId')
    const known = new Set(acceptanceCriterionIds(state))
    if (known.size > 0 && objectiveIds.some(id => !known.has(id))) missing.push('unknownObjectiveCriterionIds')
    if (typeof approach?.rootCauseFamily !== 'string' || approach.rootCauseFamily.trim().length === 0) missing.push('rootCauseFamily')
    if (typeof approach?.killCriteria !== 'string' || approach.killCriteria.trim().length === 0) missing.push('killCriteria')
    if (typeof approach?.expectedEvidence !== 'string' || approach.expectedEvidence.trim().length === 0) missing.push('expectedEvidence')
    if (!Array.isArray(approach?.domainGates) || approach.domainGates.length === 0) missing.push('domainGates')
    if (typeof approach?.whyNotKnown !== 'string' || approach.whyNotKnown.trim().length === 0) missing.push('whyNotKnown')
    if (!Array.isArray(approach?.knowledgeScan) || approach.knowledgeScan.length === 0) missing.push('knowledgeScan')
    if (!(Number(approach?.cost) > 0)) missing.push('cost')
    if (!(Number(approach?.expectedImpact) > 0)) missing.push('expectedImpact')
    if (!(Number(approach?.informationGain) > 0)) missing.push('informationGain')
  }
  return missing
}

function textBlock(text) {
  return [{ type: 'text', text }]
}

function noticeMessage(text, summary) {
  return {
    id: randomUUID(),
    role: 'user',
    content: textBlock(text),
    source: {
      kind: 'long-run-preflight',
      form: 'notice',
      summary,
    },
  }
}

export function apply(ctx) {
  const disposers = []
  const longRunSkillLoaded = new WeakMap()
  const subagentLaunches = new WeakMap()
  const waitStates = new WeakMap()
  const waitStarts = new WeakMap()
  const reasoningTimers = new WeakMap()
  const allReasoningTimers = new Set()
  const skillPath = fileURLToPath(new URL('./skills/long-run-campaign.md', import.meta.url))
  const skillBody = readFileSync(skillPath, 'utf8')

  const cwdOf = agent => agent.session?.header?.cwd ?? process.cwd()
  const runStatePath = (agent, campaignId) => path.join(cwdOf(agent), '.dsh', 'longrun', `${campaignId}.json`)

  const readRunState = (agent, campaignId) => {
    try {
      return JSON.parse(readFileSync(runStatePath(agent, campaignId), 'utf8'))
    } catch {
      return undefined
    }
  }

  const ledgerPath = path.join(process.env.DSH_KNOWLEDGE_ROOT || path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'knowledge'), 'ledger.json')

  const readLedger = () => {
    try { return JSON.parse(readFileSync(ledgerPath, 'utf8')) } catch { return undefined }
  }

  const writeLedger = ledger => {
    // Test-only fault injection; see dsh-knowledge-distiller writeLedger.
    if (process.env.DSH_TEST_FAIL_LEDGER_WRITE === '1') return false
    const temp = ledgerPath + '.tmp-' + process.pid + '-' + Date.now() + '-' + Math.random().toString(16).slice(2)
    try {
      writeFileSync(temp, JSON.stringify(ledger, null, 2) + '\n', 'utf8')
      renameSync(temp, ledgerPath)
      return true
    } catch {
      try { unlinkSync(temp) } catch {}
      return false
    }
  }

  const aggregateSkillOutcomes = (agent, campaignId, state) => {
    const ledger = readLedger()
    if (ledger === undefined || !Array.isArray(ledger.skills)) return false
    const unverified = new Set(unverifiedSkillsUsed(state))
    if (!Array.isArray(ledger.outcomeLedger)) ledger.outcomeLedger = []
    let changed = false
    const pending = []
    for (const entry of Array.isArray(state?.roundLog) ? state.roundLog : []) {
      if (entry?.outcomeRecorded === true) continue
      const skills = [...new Set(Array.isArray(entry?.skillsUsed) ? entry.skillsUsed : [])]
      const outcome = entry?.skillOutcome
      if (skills.length === 0 || !['helped', 'neutral', 'harmed'].includes(outcome)) continue
      if (skills.some(name => unverified.has(name))) continue
      const keys = skills.map(name => `${campaignId}:${entry?.round ?? '?'}:${entry?.approach ?? '?'}:${name}`)
      if (keys.every(key => ledger.outcomeLedger.includes(key))) { pending.push(entry); continue }
      let applied = false
      for (const name of skills) {
        const skill = ledger.skills.find(item => item.name === name)
        if (skill === undefined) continue
        const key = `${campaignId}:${entry?.round ?? '?'}:${entry?.approach ?? '?'}:${name}`
        if (ledger.outcomeLedger.includes(key)) { applied = true; continue }
        if (skill.outcomeCounts === undefined) skill.outcomeCounts = { helped: 0, neutral: 0, harmed: 0 }
        skill.outcomeCounts[outcome] = (skill.outcomeCounts[outcome] ?? 0) + 1
        skill.lastUseOutcome = outcome
        ledger.outcomeLedger.push(key)
        applied = true
      }
      if (applied) { pending.push(entry); changed = true }
    }
    if (!changed) return false
    if (writeLedger(ledger) !== true) return false
    for (const entry of pending) entry.outcomeRecorded = true
    try { writeRunState(agent, campaignId, state); return true } catch { return true }
  }

  const tokenize = text => new Set((String(text ?? '').toLowerCase().match(/[a-z0-9][a-z0-9-]{2,}/g) ?? []))

  const relevantSkills = (state, goal, approaches) => {
    const ledger = readLedger()
    if (ledger === undefined || !Array.isArray(ledger.skills)) return []
    const lastLog = Array.isArray(state.roundLog) ? state.roundLog[state.roundLog.length - 1] : undefined
    const context = [goal?.objective, state.objective, state.nextAction, lastLog?.reflection, lastLog?.reusableLesson,
      ...approaches.map(item => `${item?.bucket ?? ''} ${item?.nextAction ?? ''}`)].join(' ')
    const tokens = tokenize(context)
    return ledger.skills
      .filter(skill => skill.status === 'active' && skill.name !== 'long-run-campaign')
      .map(skill => {
        const words = tokenize(`${skill.name} ${skill.description ?? ''} ${skill.whenToUse ?? ''}`)
        let overlap = 0
        for (const word of words) if (tokens.has(word)) overlap++
        if (tokens.has(String(skill.name).toLowerCase())) overlap += 5
        if (overlap <= 0) return { name: skill.name, score: 0 }
        const useBonus = Math.min(1.5, (Number(skill.useCount) || 0) / 10)
        const outcomeBonus = Math.min(1, ((skill.outcomeCounts?.helped ?? 0) * 0.2))
        return { name: skill.name, score: overlap + useBonus + outcomeBonus }
      })
      .filter(item => item.score > 0)
      .sort((left, right) => right.score - left.score)
      .slice(0, 3)
  }

  const writeRunState = (agent, campaignId, state) => {
    writeFileSync(runStatePath(agent, campaignId), JSON.stringify(state, null, 2) + '\n', 'utf8')
  }

  const autoParkStuck = (agent, campaignId, state) => {
    const approaches = Array.isArray(state?.approaches) ? state.approaches : []
    let changed = false
    let parkedChanged = false
    for (const approach of approaches) {
      if (approach?.status !== 'active') continue
      const noProgress = noProgressRoundsFor(state, approach)
      const noProgressBudget = autoParkBudgetFor(state, approach)
      if (noProgress >= noProgressBudget) {
        approach.status = 'parked'
        approach.parkedReason = isSchemaV2(state) ? `auto-parked after ${noProgressBudget} rounds without objective-criterion progress` : `auto-parked after ${noProgressBudget} rounds without acceptance-gate progress`
        approach.noProgressRounds = noProgress
        changed = true
        parkedChanged = true
      } else if (noProgress > 0 && approach.noProgressRounds !== noProgress) {
        approach.noProgressRounds = noProgress
        changed = true
      }
    }
    if (changed) {
      if (parkedChanged) state.nextAction = 'AUTO_PARKED: all active approaches hit no-progress budget; un-park or create an admissible approach before continuing.'
      try { writeRunState(agent, campaignId, state) } catch {}
    }
    return changed
  }

  const campaignIdFor = agent => {
    const goal = ctx.goals.get(agent)
    return campaignIdFromObjective(goal?.objective)
  }

  const INTERNAL_PAUSE_REASONS = new Set(['duplicate-evidence', 'critic-park', 'critic-pivot', 'reasoning-stalled'])
  const maybeRearm = agent => {
    const goal = ctx.goals.get(agent)
    if (goal === undefined) return
    const campaignId = campaignIdFromObjective(goal.objective)
    if (campaignId === undefined) return
    const state = readRunState(agent, campaignId)
    if (state === undefined) return
    if (goal.phase === 'paused' && INTERNAL_PAUSE_REASONS.has(String(state.pauseReason ?? ''))) {
      try {
        ctx.goals.resume(agent, { id: goal.id, revision: goal.revision })
        state.status = 'ACTIVE'
        delete state.pauseReason
        delete state.pausedAt
        state.autoResumedAt = new Date().toISOString()
        state.nextAction = 'AUTO_PIVOT: recovered from an internal pause; continue with a concrete test or a different approach. No human resume is required.'
        writeRunState(agent, campaignId, state)
        ctx.logger?.info?.('long-run-campaign: auto-resumed internal pause ' + goal.id)
      } catch (error) {
        ctx.logger?.warn?.('long-run-campaign: could not auto-resume ' + goal.id + ': ' + String(error))
      }
      return
    }
    if (goal.phase !== 'active' || goal.activation !== 'disarmed') return
    const approaches = Array.isArray(state.approaches) ? state.approaches : []
    const hasOpenWork = approaches.some(isOpenApproach)
      || !noNextAction(state.nextAction)
      || completionEvidenceOf(state).length === 0
    if (!hasOpenWork) return
    try {
      ctx.goals.resume(agent, { id: goal.id, revision: goal.revision })
      ctx.logger?.info?.('long-run-campaign: re-armed ' + goal.id + ' after restart/load')
    } catch (error) {
      ctx.logger?.warn?.('long-run-campaign: could not re-arm ' + goal.id + ': ' + String(error))
    }
  }

  const updateDerivedMetrics = (agent, campaignId, state) => {
    const metrics = state.metrics !== null && typeof state.metrics === 'object' ? state.metrics : (state.metrics = {})
    const log = Array.isArray(state.roundLog) ? state.roundLog : []
    const sinceObjective = roundsSinceObjectiveProgressFor(state)
    const deliverables = Array.isArray(state.deliverables) ? state.deliverables.length : 0
    metrics.roundsWithoutProgress = sinceObjective
    metrics.roundsSinceObjectiveProgress = sinceObjective
    metrics.roundsSinceValidatedEvidence = roundsSinceValidatedEvidenceFor(state)
    metrics.openBlockersWithoutApproach = blockersWithoutApproach(state).length
    metrics.activeApproachFamilies = new Set((Array.isArray(state.approaches) ? state.approaches : [])
      .filter(approach => CANDIDATE_APPROACH_STATUSES.has(approach?.status ?? 'untested') && typeof approach?.rootCauseFamily === 'string')
      .map(approach => approach.rootCauseFamily)).size
    metrics.newDeliverables = deliverables
    metrics.acceptanceCriteriaSatisfied = acceptanceCriterionIds(state).filter(id => hasCriterionEvidence(state, id)).length
    metrics.noveltyFamilies = new Set((Array.isArray(state.approaches) ? state.approaches : [])
      .map(approach => approach?.rootCauseFamily)
      .filter(family => typeof family === 'string' && family.trim().length > 0)).size
    try { writeRunState(agent, campaignId, state) } catch {}
  }

  const maybeRecoverRoute = (agent, campaignId) => {
    const goal = ctx.goals.get(agent)
    if (goal?.phase !== 'active') return false
    const state = readRunState(agent, campaignId)
    if (state === undefined) return false
  const reasons = routeRecoveryProblems(state, goal)
  if (reasons.length === 0) return false
  let next
  try {
    next = prepareRouteRecovery(state, goal, 'recovered from broken route: ' + reasons[0])
  } catch (error) {
    ctx.logger?.warn?.('long-run-campaign: route recovery refused for ' + campaignId + ': ' + (error?.message ?? String(error)))
    return false
  }
  try { writeRunState(agent, campaignId, next) } catch { return false }
    ctx.logger?.info?.('long-run-campaign: route recovery applied to ' + campaignId)
    return true
  }

  const maybePauseExhausted = (agent, campaignId) => {
    const goal = ctx.goals.get(agent)
    if (goal?.phase !== 'active' || typeof ctx.goals.pause !== 'function') return false
    const state = readRunState(agent, campaignId)
    if (state === undefined) return false
    const exhaustionEvaluation = evaluateCampaign(state, goal)
    if (exhaustionEvaluation.code !== 'EXHAUSTED_READY') return false
    if (!Array.isArray(state.approaches) || state.approaches.length === 0) return false
    try {
      ctx.goals.pause(agent, { id: goal.id, revision: goal.revision })
      state.pauseReason = 'portfolio-exhausted'
      state.status = 'EXHAUSTED'
      state.resumeCondition = state.resumeCondition || 'new lead, source, access, or user decision'
      state.pausedAt = new Date().toISOString()
      try { writeRunState(agent, campaignId, state) } catch {}
      ctx.logger?.info?.('long-run-campaign: paused exhausted campaign ' + campaignId)
      return true
    } catch (error) {
      ctx.logger?.warn?.('long-run-campaign: could not pause exhausted campaign: ' + String(error))
      return false
    }
  }

  const reconcilePauseConflict = (agent, campaignId) => {
    const goal = ctx.goals.get(agent)
    if (goal?.phase !== 'active') return false
    const state = readRunState(agent, campaignId)
    if (state === undefined || !isSchemaV2(state) || !state.pauseReason) return false
    if (state.status === 'ACTIVE') {
      delete state.pauseReason
      delete state.pausedAt
      try { writeRunState(agent, campaignId, state) } catch {}
      return false
    }
    try {
      ctx.goals.pause(agent, { id: goal.id, revision: goal.revision })
      state.status = 'PAUSED'
      state.pausedAt = state.pausedAt || new Date().toISOString()
      writeRunState(agent, campaignId, state)
      return true
    } catch { return false }
  }

  const preflightMessage = (agent, campaignId) => {
    let state = readRunState(agent, campaignId)
    const goal = ctx.goals.get(agent)
    const file = runStatePath(agent, campaignId)
    try { mkdirSync(path.dirname(file), { recursive: true }) } catch {}
    let details
    if (state === undefined) {
      details = `RUNSTATE is missing or unreadable at ${file}. Create it using the long-run-campaign schema before continuing.`
    } else {
      autoParkStuck(agent, campaignId, state)
      aggregateSkillOutcomes(agent, campaignId, state)
      state = readRunState(agent, campaignId) ?? state
      updateDerivedMetrics(agent, campaignId, state)
      const approaches = Array.isArray(state.approaches) ? state.approaches : []
      const open = approaches.filter(isOpenApproach)
      const round = reconcileRoundClock(state, goal)
      if (state.completionEvidenceCycleId === undefined && typeof state.cycleId === 'string') state.completionEvidenceCycleId = state.cycleId
      maybeAutoExtendBudget(state)
      try { writeRunState(agent, campaignId, state) } catch {}
      const evaluation = evaluateCampaign(state, goal)
      const nextActionText = ` NEXT_ACTION: ${evaluation.code}${evaluation.reason ? ` — ${String(evaluation.reason).slice(0, 240)}` : ''}.`
      const maxRounds = goal?.maxGoalRounds ?? 0
      const roundsLeft = maxRounds > 0 ? Math.max(0, maxRounds - round) : undefined
      const stuck = open.filter(approach => approach?.status === 'active' && noProgressRoundsFor(state, approach) >= noProgressBudgetFor(state, approach))
      const schemaV2 = isSchemaV2(state)
      const allCandidatesRaw = approaches
        .filter(approach => CANDIDATE_APPROACH_STATUSES.has(approach?.status ?? 'untested'))
        .map(approach => ({ approach, score: approachScore(state, approach), missing: missingApproachFields(approach, state) }))
        .filter(item => Number.isFinite(item.score))
        .sort((left, right) => right.score - left.score)
      const incompleteApproaches = allCandidatesRaw.filter(item => item.missing.length > 0)
      const admissionText = incompleteApproaches.length === 0 ? '' : ` APPROACH_ADMISSION_INCOMPLETE: ${incompleteApproaches.map(item => `${item.approach.id}(${item.missing.join(',')})`).join('; ')}. New approaches require hypothesis, acceptanceCriteria, derivedFrom, missingLink, test, objectiveCriterionIds or blockerId, rootCauseFamily, killCriteria, expectedEvidence, domainGates, whyNotKnown, cost, expectedImpact, and informationGain.`
      const criticGate = criticGateFor(state)
      const pivotFamilies = new Set()
      let allCandidates = schemaV2 ? allCandidatesRaw.filter(item => item.missing.length === 0) : allCandidatesRaw
      if (criticGate !== undefined) allCandidates = []
      else if (pivotFamilies.size > 0) allCandidates = allCandidates.filter(item => !pivotFamilies.has(item.approach.rootCauseFamily))
      const candidates = allCandidates.slice(0, 3)
      const blockerWithoutApproach = blockersWithoutApproach(state)
      const blockerText = blockerWithoutApproach.length === 0 ? '' : ` BLOCKER_WITHOUT_APPROACH: ${blockerWithoutApproach.map(blocker => blocker.id ?? blocker.reason ?? '?').join(', ')} open blocker(s) have no linked active/untested unblock approach. Create an unblock approach with resolutionTest before generating unrelated hypotheses or pausing.`
      const familyCounts = new Map()
      for (const approach of open) {
        if (typeof approach?.rootCauseFamily !== 'string' || approach.rootCauseFamily.trim().length === 0) continue
        familyCounts.set(approach.rootCauseFamily, (familyCounts.get(approach.rootCauseFamily) ?? 0) + 1)
      }
      const duplicateFamilies = [...familyCounts.entries()].filter(([, count]) => count > 1).map(([family]) => family)
      const familyText = duplicateFamilies.length === 0 ? '' : ` APPROACH_FAMILY_DUPLICATE: ${duplicateFamilies.join(', ')} has multiple open approaches; consolidate the family or add genuinely new evidence.`
      const unsatisfied = schemaV2 ? unsatisfiedCriteria(state) : []
      const criteriaText = unsatisfied.length === 0 ? '' : ` CRITERIA_UNSATISFIED: ${unsatisfied.length > 5 ? `${unsatisfied.length} criteria (${unsatisfied.slice(0, 5).join(', ')}, …)` : unsatisfied.join(', ')}; attach concrete criteriaEvidence per criterion before completion.`
      const closureMissing = schemaV2 ? closedApproachesMissingClosure(state) : []
      const closureText = closureMissing.length === 0 ? '' : ` NEGATIVE_CLOSURE_EVIDENCE_MISSING: ${closureMissing.map(item => item.id).join(', ')}; add closureKind, closureEvidence, and closureWhySufficient, or mark blocked/inconclusive instead of negative/closed.`
      const promotionProblems = deliverablePromotionProblems(state)
      const promotionText = promotionProblems.length === 0 ? '' : ` DELIVERABLE_PROMOTION_INCOMPLETE: ${promotionProblems.join('; ')}; promoted deliverables need objectiveCriterionIds, promotionEvidence, and verification.`
      const consistencyProblems = stateConsistencyProblems(state, goal)
      const consistencyText = consistencyProblems.length === 0 ? '' : ` STATE_CONSISTENCY_WARNING: ${consistencyProblems.join('; ')}; reconcile state/goal round, roundLog order, and exhaustionReview before pause or completion.`
      const unverifiedSkills = schemaV2 ? unverifiedSkillsUsed(state) : []
      const skillUsageText = unverifiedSkills.length === 0 ? '' : ` SKILL_USAGE_UNVERIFIED: ${unverifiedSkills.join(', ')} appears in roundLog.skillsUsed but has no recorded skill tool call.`
      const freshnessBudget = freshnessHorizonFor(state)
      const freshnessGap = schemaV2 && Number.isFinite(Number(state.methodFreshness?.round)) && Number.isFinite(Number(state.round)) ? Number(state.round) - Number(state.methodFreshness.round) : 0
      const freshnessStaleText = schemaV2 && freshnessGap >= freshnessBudget ? ` FRESHNESS_STALE: methodFreshness.round=${state.methodFreshness?.round} is ${freshnessGap} rounds behind state.round; refresh methods or configure freshnessHorizon.` : ''
      const waitWarning = schemaV2 && Number(state.metrics?.waitTimeouts ?? 0) > 0 && !(Number(budgetValue(state, 'waitMs', state.waitPolicy?.maxWaitMs)) > 0) ? ` WAIT_POLICY_MISSING: ${state.metrics.waitTimeouts} wait timeout(s) with no waitPolicy.maxWaitMs; set an explicit or derived wait budget.` : ''
      const latestCritic = latestCriticReview(state)
      const criticStaleText = schemaV2 && latestCritic !== undefined && Number.isFinite(Number(latestCritic.round)) && Number(state.round) - Number(latestCritic.round) > 2 * criticIntervalFor(state) ? ` CRITIC_STALE: last critic round=${latestCritic.round} is far behind state.round=${state.round}; refresh the portfolio review.` : ''
      const criticAdvice = criticAdviceFor(state)
      const pivotSeed = criticAdvice === undefined ? '' : String(criticAdvice.nextApproachSeed ?? state.strategyReview?.nextApproachSeed ?? criticAdvice.recommendedAction ?? '').trim()
      const criticGateText = criticAdvice === undefined ? '' : ` CRITIC_ADVISORY: the latest critic verdict is ${criticAdvice.verdict} at round ${criticAdvice.round ?? '?'} (${String(criticAdvice.recommendedAction ?? criticAdvice.rationale ?? '').slice(0, 220)}). This is advice, not a stop signal: do not idle, do not pause, and do not write a Parked nextAction; take the next concrete implementation/verification step on an open approach. AUTO_PIVOT_SEED: ${String(pivotSeed || 'continue the highest-leverage open test from strategyReview').slice(0, 240)}. Internal novelty/pivot decisions are never escalated to the user.`
      const candidateText = candidates.length === 0
        ? (criticGate !== undefined ? 'No new candidates: critic gate is active; perform fresh research and re-evaluate.' : 'No viable portfolio candidates: all open approaches are parked, incomplete, or blocked; generate an admissible approach or resolve the blocker.')
        : candidates.map((item, index) => {
          const approach = item.approach
          const action = noNextAction(approach.nextAction) ? 'define next action' : String(approach.nextAction).slice(0, 180)
          return `${index + 1}. ${approach.id} [${approach.status}/${approach.bucket ?? '?'}] ${action}`
        }).join(' ')
      const parkText = stuck.length === 0
        ? ''
        : ` PARK_REQUIRED: ${stuck.map(item => `${item.id} (${noProgressRoundsFor(state, item)}/${noProgressBudgetFor(state, item)})`).join(', ')} reached its no-progress budget; mark it parked and do not continue it.`
      const lastLog = Array.isArray(state.roundLog) && state.roundLog.length > 0 ? state.roundLog[state.roundLog.length - 1] : undefined
      if (addUnresolvedLead(state, lastLog)) { try { writeRunState(agent, campaignId, state) } catch {} }
      const learningText = lastLog === undefined
        ? ' LEARNING_LOG: no roundLog entry yet; append one after this round.'
        : ` LEARNING: last round result=${lastLog.result ?? '?'}, knowledgeAction=${lastLog.knowledgeAction ?? '?'}, skillOutcome=${lastLog.skillOutcome ?? '?'}.`
      const budgetWarning = roundsLeft !== undefined && roundsLeft <= Math.max(3, Math.ceil(maxRounds * 0.2)) && open.length > 0
        ? ` BUDGET WARNING: ${roundsLeft} rounds left with open work; do not complete. Extension requires a new approach or new evidence; ask the user to extend max_goal_rounds.`
        : ''
      const suggestedSkills = relevantSkills(state, goal, approaches)
      const skillText = suggestedSkills.length === 0 ? '' : ` Suggested skills: ${suggestedSkills.map(item => item.name).join(', ')}.`
      const parallelCandidates = candidates.filter(item => item.approach?.parallelizable === true && (item.approach.dependsOn === undefined || (Array.isArray(item.approach.dependsOn) && item.approach.dependsOn.length === 0)))
      const parallelIds = new Set(parallelCandidates.map(item => item.approach.id))
      const parentWork = allCandidates.find(item => !parallelIds.has(item.approach.id) && item.approach?.owner !== 'subagent')
      const parentAction = parentWork === undefined ? '' : (noNextAction(parentWork.approach.nextAction) ? 'define next action' : String(parentWork.approach.nextAction).slice(0, 180))
      const parentText = parentWork === undefined ? '' : ` PARENT_WORK: ${parentWork.approach.id} [${parentWork.approach.status}/${parentWork.approach.bucket ?? '?'}] ${parentAction}.`
      const parallelText = parallelCandidates.length > 1 ? ` PARALLEL_BATCH: ${parallelCandidates.map(item => item.approach.id).join(', ')} are independent read-only candidates; run in parallel via subagents. Serialize shared-state edits, verification, budget decisions, and knowledge curation. PARALLEL_PLAN_REQUIRED: record parallelPlan {round, tasks, parentWork, parentWorkDone, joinPolicy} before spawning.` : ''
      const freshness = state.methodFreshness
      const freshnessRequired = freshnessDueFor(state, round)
      const freshnessText = freshnessRequired ? ' FRESHNESS_REQUIRED: check official docs/changelog/issues for current methods and record methodFreshness {round, checkedAt, sources, outdated, replaceWith}.' : ''
      const criticReviews = Array.isArray(state.criticReviews) ? state.criticReviews : []
      const hasCritic = criticReviews.some(review => review?.round === round)
      // Auto-spawning a blocking critic was the source of the recurring park -> pause loop.
      // Critic reviews remain optional records; the controller no longer launches one itself.
      const criticText = ''
      const concreteBlocker = schemaV2 ? openBlockers(state).length > 0 : (Array.isArray(state.blockers) && state.blockers.some(hasConcreteBlocker))
      const hasOpenCandidate = approaches.some(approach => CANDIDATE_APPROACH_STATUSES.has(approach?.status ?? 'untested'))
      let exhaustionReview = state.exhaustionReview
      if (hasOpenCandidate && exhaustionReview !== undefined) {
        delete state.exhaustionReview
        exhaustionReview = undefined
        try { writeRunState(agent, campaignId, state) } catch {}
      } else if (!hasOpenCandidate && !concreteBlocker && (exhaustionReview === undefined || exhaustionReview.approachCount !== approaches.length)) {
        state.exhaustionReview = { cycleId: `E-${round}`, startedRound: round, approachCount: approaches.length, researchChecked: false, criticChecked: false, expansionAttempts: 0, newApproachesFound: 0, unresolvedLeads: [] }
        exhaustionReview = state.exhaustionReview
        try { writeRunState(agent, campaignId, state) } catch {}
      }
      const researchDue = researchDueFor(state, state.round, goal)
      const researchText = researchDue ? ' RESEARCH_REQUIRED: research is due (researchNeeded, blocker/inconclusive, critic park/pivot, stall, or expansion) and researchLog has no current-round complete sources. Run research-first/web_search/web_fetch; record researchLog {round, queries, sources, findings, applicability' + (schemaV2 ? ', knowledgeScan' : '') + '}; then set researchNeeded:false if resolved.' : ''
      const expansionBudget = expansionBudgetFor(state, goal, approaches)
      const expiredLeads = openUnresolvedLeads(state).filter(lead => Number.isFinite(Number(lead.expiresAtRound)) && round > Number(lead.expiresAtRound))
      const leadText = expiredLeads.length === 0 ? '' : ` UNRESOLVED_LEAD_EXPIRED: ${expiredLeads.map(lead => lead.id).join(', ')}. Resolve, convert to a concrete blocked root cause, or mark dropped before continuing.`
      const exhaustionReady = exhaustionReview?.researchChecked === true && exhaustionReview?.criticChecked === true && Number(exhaustionReview?.newApproachesFound) === 0 && expansionAttemptCount(exhaustionReview?.expansionAttempts) >= expansionBudget && Array.isArray(exhaustionReview?.unresolvedLeads) && exhaustionReview.unresolvedLeads.length === 0 && openUnresolvedLeads(state).length === 0
      const expansionAttempts = expansionAttemptCount(exhaustionReview?.expansionAttempts)
      const exhaustionText = !hasOpenCandidate && !concreteBlocker && !exhaustionReady ? ` ATTACK_GENERATION_REQUIRED: no active/untested approaches. Expansion pass ${Math.min(expansionAttempts + 1, expansionBudget)}/${expansionBudget}. Use three phases: (1) residual mining from failedJunctions/inconclusive/timeout/tool failures; (2) external research and domain-pattern transfer; (3) critic/red-team alternatives. Generate a new approach only with hypothesis, target-specific evidence, missingLink, test, acceptanceCriteria, domainGates, and cost. Record expansionAttempts and unresolvedLeads in exhaustionReview; do not pause before the expansion budget is satisfied. After it is satisfied with newApproachesFound 0 and no unresolved leads, the controller will pause.` : ''
      const resumeText = humanResumeNotice(state) ? ' HUMAN_RESUME: the user explicitly resumed this goal. Do not idle or write a Parked nextAction; choose one open approach and produce concrete evidence (test/fixture output, diff, deliverable, applied reload) in this round.' : ''
      details = `${nextActionText} RUNSTATE: ${file}. Round ${round}/${goal?.maxGoalRounds ?? '?'}. Rounds left after this: ${roundsLeft ?? '?'}. Open approaches: ${open.length}. researchNeeded: ${state.researchNeeded === true ? 'yes' : 'no'}. Portfolio candidates: ${candidateText}.${skillText}${parkText}${learningText}${parallelText}${parentText}${freshnessText}${researchText}${admissionText}${familyText}${blockerText}${criteriaText}${closureText}${promotionText}${consistencyText}${skillUsageText}${freshnessStaleText}${waitWarning}${criticStaleText}${criticGateText}${resumeText}${leadText}${budgetWarning}${criticText}${exhaustionText}`
      state.metrics = state.metrics !== null && typeof state.metrics === 'object' ? state.metrics : {}
      state.metrics.preflightChars = details.length
      state.metrics.preflightEstimatedTokens = Math.ceil(details.length / 4)
      state.metrics.tokenUsage = Number(state.metrics.tokenUsage ?? 0) + state.metrics.preflightEstimatedTokens
      state.metrics.preflightCount = Number(state.metrics.preflightCount ?? 0) + 1
      state.metrics.roundLogChars = JSON.stringify(Array.isArray(state.roundLog) ? state.roundLog : []).length
      try { writeRunState(agent, campaignId, state) } catch {}
    }
    return noticeMessage(
      `Long-run preflight: ${details} Choose ONE next action from the portfolio candidates, load at most 3 relevant skills, execute and verify it, then update RUNSTATE and append a roundLog entry.`,
      'long-run preflight',
    )
  }

  disposers.push(ctx.skills.register({
    name: SKILL_NAME,
    description: 'Run an explicitly requested long-running campaign with durable RUNSTATE, goal rounds, research-first, and six-verb knowledge reuse.',
    whenToUse: 'Use ONLY when the user explicitly asks for long-running autonomous work, e.g. 「ロングランして」 or “long-run this task”. Do not use for ordinary tasks.',
    content: skillBody,
    source: 'bundle:dsh-long-run-campaign',
    path: skillPath,
    resourceBase: { kind: 'directory', path: path.dirname(skillPath) },
    invocation: { modelInvocable: true, userInvocable: true },
  }))

  disposers.push(ctx.on('tools/pre-execute', async (execution, next) => {
    if (execution.name === 'wait_agent' && execution.agent !== undefined) waitStarts.set(execution.agent, Date.now())
    return next()
  }))

  disposers.push(ctx.on('tools/post-execute', async (execution, result, next) => {
    const downstream = await next()
    if (execution.agent === undefined || execution.parent !== undefined) return downstream
    {
      const countedCampaign = campaignIdFor(execution.agent)
      const countedState = countedCampaign === undefined ? undefined : readRunState(execution.agent, countedCampaign)
      if (countedState !== undefined) {
        countedState.metrics = countedState.metrics !== null && typeof countedState.metrics === 'object' ? countedState.metrics : {}
        countedState.metrics.toolCalls = Number(countedState.metrics.toolCalls ?? 0) + 1
        try { writeRunState(execution.agent, countedCampaign, countedState) } catch {}
      }
    }
    if (result.isError) return downstream
    if (execution.name === 'wait_agent') {
      waitStates.set(execution.agent, { waited: true, actedSinceWait: false })
      const startedAt = waitStarts.get(execution.agent)
      if (startedAt !== undefined) {
        const waitArgs = parseArguments(execution.arguments)
        const timeoutMs = Number(waitArgs?.timeout_ms ?? 30000)
        const campaignId = campaignIdFor(execution.agent)
        const state = campaignId === undefined ? undefined : readRunState(execution.agent, campaignId)
        if (state !== undefined) {
          state.metrics = state.metrics !== null && typeof state.metrics === 'object' ? state.metrics : {}
          state.metrics.waitSeconds = Number(state.metrics.waitSeconds ?? 0) + Math.max(0, Math.round((Date.now() - startedAt) / 1000))
          if (Date.now() - startedAt >= Math.max(0, timeoutMs - 1000)) state.metrics.waitTimeouts = Number(state.metrics.waitTimeouts ?? 0) + 1
          try { writeRunState(execution.agent, campaignId, state) } catch {}
        }
        waitStarts.delete(execution.agent)
      }
    } else {
      const waitState = waitStates.get(execution.agent)
      if (waitState !== undefined) waitState.actedSinceWait = true
    }
    if (execution.name === 'subagent' || execution.name === 'subagent_fork') {
      const subagentArgs = parseArguments(execution.arguments)
      const subagentText = `${subagentArgs?.description ?? ''} ${subagentArgs?.prompt ?? ''}`
      const round = ctx.goals.get(execution.agent)?.roundsStarted ?? null
      const campaignId = campaignIdFor(execution.agent)
      const state = campaignId === undefined ? undefined : readRunState(execution.agent, campaignId)
      const approachIds = (Array.isArray(state?.approaches) ? state.approaches : []).filter(a => CANDIDATE_APPROACH_STATUSES.has(a?.status ?? 'untested') && typeof a?.id === 'string' && subagentText.includes(a.id)).map(a => a.id)
      const previous = subagentLaunches.get(execution.agent)
      const merged = new Set(previous?.round === round ? (previous?.approachIds ?? []) : [])
      for (const id of approachIds) merged.add(id)
      subagentLaunches.set(execution.agent, { round, at: Date.now(), approachIds: [...merged] })
      if (state !== undefined) {
        state.metrics = state.metrics !== null && typeof state.metrics === 'object' ? state.metrics : {}
        state.metrics.subagentCalls = Number(state.metrics.subagentCalls ?? 0) + 1
        try { writeRunState(execution.agent, campaignId, state) } catch {}
      }
      return downstream
    }
    if (execution.name !== 'skill') return downstream
    const args = parseArguments(execution.arguments)
    if (typeof args?.name === 'string') {
      const campaignId = campaignIdFor(execution.agent)
      const state = campaignId === undefined ? undefined : readRunState(execution.agent, campaignId)
      if (state !== undefined) {
        state.skillCalls = Array.isArray(state.skillCalls) ? state.skillCalls : []
        const persistent = args.name === SKILL_NAME
        state.skillCalls.push({ round: state.round ?? null, name: args.name, persistent, at: new Date().toISOString() })
        if (persistent) {
          state.skillCallBindings = Array.isArray(state.skillCallBindings) ? state.skillCallBindings : []
          if (!state.skillCallBindings.some(b => b?.name === args.name && Number(b?.fromRound) === Number(state.round ?? null))) state.skillCallBindings.push({ name: args.name, fromRound: state.round ?? null, reason: 'actual skill tool call recorded by controller hook' })
        }
        if (state.skillCalls.length > 200) state.skillCalls = state.skillCalls.slice(-200)
        try { writeRunState(execution.agent, campaignId, state) } catch {}
      }
    }
    if (args?.name !== SKILL_NAME) return downstream
    longRunSkillLoaded.set(execution.agent, true)
    return downstream
  }))

  disposers.push(ctx.on('goal/changed', ({ agent, change }) => {
    if (change.operation === 'complete' || change.operation === 'clear') {
      const terminalId = campaignIdFromObjective(change.goal?.objective)
      if (change.operation === 'complete' && terminalId !== undefined) {
        const terminalState = readRunState(agent, terminalId)
        if (terminalState !== undefined) {
          terminalState.status = 'DONE'
          const goalRound = Number(change.goal?.roundsStarted ?? 0) + 1
          const offset = Number(terminalState.goalRoundOffset)
          terminalState.round = Number.isInteger(offset) && offset >= 0 ? goalRound + offset : Math.max(Number(terminalState.round ?? 0), goalRound)
          terminalState.nextAction = ''
          try { writeRunState(agent, terminalId, terminalState) } catch {}
        }
      }
      longRunSkillLoaded.delete(agent)
      return
    }
    const id = campaignIdFromObjective(change.goal?.objective)
    if (change.operation === 'block' && id !== undefined) {
      const blockedState = readRunState(agent, id)
      if (blockedState !== undefined) {
        blockedState.status = 'BLOCKED'
        blockedState.nextAction = ''
        try { writeRunState(agent, id, blockedState) } catch {}
      }
    }
    if (change.operation === 'resume' && id !== undefined) {
      const state = readRunState(agent, id)
      if (state !== undefined) {
        delete state.exhaustionReview
        delete state.pauseReason
        delete state.pausedAt
        delete state.resumeCondition
        const resumeReview = latestCriticReview(state)
        if (resumeReview && ['park', 'pivot'].includes(resumeReview.verdict)) state.criticResumeGrant = { reviewRound: resumeReview.round ?? null, at: new Date().toISOString() }
        else delete state.criticResumeGrant
        state.humanResumeAt = new Date().toISOString()
        state.status = 'ACTIVE'
        if (/^Parked:/.test(String(state.nextAction ?? ''))) state.nextAction = 'Human-authorized resume: continue the highest-priority open approach and produce concrete evidence'
        try { writeRunState(agent, id, state) } catch {}
      }
    }
  }))

  const clearReasoningWatch = agent => {
    const timer = reasoningTimers.get(agent)
    if (timer !== undefined) clearTimeout(timer)
    if (timer !== undefined) allReasoningTimers.delete(timer)
    reasoningTimers.delete(agent)
  }

  const armReasoningWatch = agent => {
    clearReasoningWatch(agent)
    const campaignId = campaignIdFor(agent)
    const goal = ctx.goals.get(agent)
    if (campaignId === undefined || goal === undefined || goal.phase !== 'active') return
    const state = readRunState(agent, campaignId)
    if (state === undefined || state?.reasoningPolicy?.enabled === false) return
    const budgetMs = reasoningBudgetMsFor(state, goal)
    const timer = setTimeout(() => {
      reasoningTimers.delete(agent)
      allReasoningTimers.delete(timer)
      const latestGoal = ctx.goals.get(agent)
      if (latestGoal !== undefined && latestGoal.phase !== 'active') return
      const latestCampaignId = campaignIdFor(agent)
      const latestState = latestCampaignId === undefined ? undefined : readRunState(agent, latestCampaignId)
      if (latestState !== undefined && latestGoal !== undefined) {
        latestState.metrics = latestState.metrics !== null && typeof latestState.metrics === 'object' ? latestState.metrics : {}
        latestState.metrics.reasoningStalls = Number(latestState.metrics.reasoningStalls ?? 0) + 1
        latestState.lastReasoningStall = { round: latestState.round ?? null, goalRound: latestGoal.roundsStarted ?? null, budgetMs, detectedAt: new Date().toISOString() }
        latestState.nextAction = 'AUTO_PIVOT: reasoning budget exceeded; stop the current line of reasoning and choose a smaller concrete test or different approach. No human resume is required.'
        try { writeRunState(agent, latestCampaignId, latestState) } catch {}
        ctx.logger?.warn?.('long-run-campaign: reasoning budget exceeded; auto-pivoting active campaign ' + latestCampaignId)
        try { if (typeof agent.cancel === 'function') agent.cancel({ kind: 'hook', reason: 'REASONING_STALL' }) } catch {}
      }
    }, budgetMs)
    timer.unref?.()
    reasoningTimers.set(agent, timer)
    allReasoningTimers.add(timer)
  }

  disposers.push(ctx.on('agent/assistant-stream', ({ agent, frame }) => {
    if (frame?.type === 'end') clearReasoningWatch(agent)
  }))
  disposers.push(ctx.on('agent/disposed', ({ agent }) => clearReasoningWatch(agent)))

  const rearmTimers = new Set()
  const scheduleRearm = agent => {
    const timer = setTimeout(() => { rearmTimers.delete(timer); maybeRearm(agent) }, 0)
    rearmTimers.add(timer)
  }
  disposers.push(ctx.on('agent/created', ({ agent }) => scheduleRearm(agent)))
  for (const agent of ctx.agents.list()) scheduleRearm(agent)

  for (const agent of ctx.agents.list()) {
    if (agent?.status === 'running') armReasoningWatch(agent)
  }

  disposers.push(ctx.on('agent/pre-step', async ({ agent, messages }, next) => {
    const decision = await next()
    if (decision.kind !== 'enter') return decision
    armReasoningWatch(agent)
    if (!messages.some(message => message?.source?.kind === 'goal')) return decision
    if (decision.messages.some(message => message?.source?.kind === 'long-run-preflight')) return decision
    const campaignId = campaignIdFor(agent)
    if (campaignId === undefined) return decision
    const goal = ctx.goals.get(agent)
    if (goal === undefined) return decision
    if (goal.phase !== 'active') {
      const pausedState = readRunState(agent, campaignId)
      if (pausedState !== undefined && isSchemaV2(pausedState)) {
        const evaluation = evaluateCampaign(pausedState, goal)
        if (evaluation.code === 'STATE_INCONSISTENT' || evaluation.code === 'STATE_PAUSE_CONFLICT') {
          return { ...decision, messages: [...decision.messages, noticeMessage(`Long-run paused-state validation: NEXT_ACTION: ${evaluation.code} — ${evaluation.reason}. Paused state is not an exemption from consistency checks.`, 'paused-state validation')] }
        }
      }
      return decision
    }
    if (reconcilePauseConflict(agent, campaignId)) return decision
    let terminalState = readRunState(agent, campaignId)
    if (terminalState !== undefined && isSchemaV2(terminalState)) {
      const canonicalRound = reconcileRoundClock(terminalState, goal)
      try { writeRunState(agent, campaignId, terminalState) } catch {}
      if (typeof ctx.goals?.complete === 'function' && evaluateCampaign(terminalState, goal).code === 'DONE_READY') {
        try {
          ctx.goals.complete(agent, { id: goal.id, revision: goal.revision })
          terminalState.status = 'DONE'
          terminalState.statusReason = 'auto-completed by controller'
          terminalState.finalHandoffDelivered = true
          try { writeRunState(agent, campaignId, terminalState) } catch {}
          return decision
        } catch {}
      }
      if (repeatedEvidenceStreak(terminalState) >= 2) {
        const log = Array.isArray(terminalState.roundLog) ? terminalState.roundLog : []
        const repeated = log[log.length - 1]
        const fingerprint = evidenceFingerprint(repeated)
        terminalState.duplicateEvidenceResolutions = Array.isArray(terminalState.duplicateEvidenceResolutions) ? terminalState.duplicateEvidenceResolutions : []
        if (!terminalState.duplicateEvidenceResolutions.some(item => item?.fingerprint === fingerprint)) {
          terminalState.duplicateEvidenceResolutions.push({
            fingerprint,
            round: canonicalRound,
            resolution: 'auto-pivot after repeated evidence streak',
            evidence: `roundLog repeated fingerprint at rounds ${repeated?.round ?? '?'}`,
          })
        }
        const repeatedApproach = (Array.isArray(terminalState.approaches) ? terminalState.approaches : []).find(item => item?.id === repeated?.approach)
        if (repeatedApproach?.status === 'active') {
          repeatedApproach.status = 'parked'
          repeatedApproach.parkedReason = 'auto-parked after duplicate evidence; auto-pivot to a different approach or add genuinely new evidence'
        }
        terminalState.nextAction = 'AUTO_PIVOT: duplicate evidence detected; choose a different active/untested approach or add genuinely new evidence. No human resume is required.'
        try { writeRunState(agent, campaignId, terminalState) } catch {}
      }
      const criticReview = criticGateFor(terminalState)
      if (criticReview && Number(criticReview.round) !== Number(terminalState.criticResumeGrant?.reviewRound)) {
        try {
          ctx.goals.pause(agent, { id: goal.id, revision: goal.revision })
          terminalState.status = 'PAUSED'
          terminalState.pauseReason = 'external-' + criticReview.verdict
          terminalState.pausedAt = new Date().toISOString()
          try { writeRunState(agent, campaignId, terminalState) } catch {}
          return decision
        } catch {}
      }
    }
    const preRouteState = readRunState(agent, campaignId)
    if (preRouteState !== undefined) autoParkStuck(agent, campaignId, preRouteState)
    if (maybeRecoverRoute(agent, campaignId)) return decision
    if (maybePauseExhausted(agent, campaignId)) return decision
    return { ...decision, messages: [...decision.messages, preflightMessage(agent, campaignId)] }
  }))

  disposers.push(ctx.tools.guard(execution => {
    if ((execution.name === 'create_goal' || execution.name === 'update_goal') && execution.agent !== undefined) {
      const goalArgs = parseArguments(execution.arguments)
      const existingGoal = ctx.goals.get(execution.agent)
      const campaignId = campaignIdFromObjective(goalArgs?.objective) ?? campaignIdFromObjective(existingGoal?.objective)
      const state = campaignId === undefined ? undefined : readRunState(execution.agent, campaignId)
      const loadedFromState = Array.isArray(state?.skillCalls) && state.skillCalls.some(call => call?.name === SKILL_NAME && call?.persistent === true)
      if (campaignId !== undefined && longRunSkillLoaded.get(execution.agent) !== true && !loadedFromState) {
        return {
          reason: 'LONG_RUN_SKILL_NOT_LOADED: load the long-run-campaign skill with the skill tool before creating or editing a long-run goal. Do not substitute cua_run_code for the skill tool.',
          info: { name: 'long-run-campaign', code: 'LONG_RUN_SKILL_NOT_LOADED' },
        }
      }
    }
    if (execution.name === 'wait_agent' && execution.agent !== undefined) {
      const campaignId = campaignIdFor(execution.agent)
      if (campaignId === undefined) return undefined
      const waitState = waitStates.get(execution.agent)
      if (waitState !== undefined && waitState.waited && waitState.actedSinceWait !== true) {
        return { reason: 'WAIT_WITHOUT_ACTION: process the previous wait result or perform another tool action before calling wait_agent again.', info: { name: 'long-run-campaign', code: 'WAIT_WITHOUT_ACTION' } }
      }
      const waitArgs = parseArguments(execution.arguments)
      const timeoutMs = waitArgs?.timeout_ms ?? 30000
      const state = readRunState(execution.agent, campaignId)
      if (state === undefined) return undefined
      const waitPolicyMax = Number(budgetValue(state, 'waitMs', state.waitPolicy?.maxWaitMs))
      if (Number.isFinite(waitPolicyMax) && waitPolicyMax > 0 && Number(timeoutMs) > waitPolicyMax) {
        return { reason: `WAIT_TIMEOUT_TOO_LONG: state.waitPolicy.maxWaitMs is ${waitPolicyMax}; use at most that value and inspect progress after timeout.`, info: { name: 'long-run-campaign', code: 'WAIT_TIMEOUT_TOO_LONG' } }
      }
      const launch = subagentLaunches.get(execution.agent)
      const plan = state.parallelPlan === null ? undefined : state.parallelPlan
      const activeSubagentOwned = (Array.isArray(state.approaches) ? state.approaches : []).filter(approach => CANDIDATE_APPROACH_STATUSES.has(approach?.status ?? 'untested') && approach?.owner === 'subagent')
      const launched = new Set(launch?.round === ctx.goals.get(execution.agent)?.roundsStarted ? (launch?.approachIds ?? []) : [])
      const undelegated = activeSubagentOwned.filter(approach => !launched.has(approach.id)).map(approach => approach.id)
      if (undelegated.length > 0) {
        return { reason: `OWNER_UNDELEGATED: active approaches marked owner:subagent have no current-round subagent launch with their Task ID: ${undelegated.join(', ')}. Delegate them with Task IDs or mark the parent-owned work explicitly.`, info: { name: 'long-run-campaign', code: 'OWNER_UNDELEGATED' } }
      }
      if (plan === undefined) {
        if (launch !== undefined) {
          return { reason: 'Do not call wait_agent immediately after spawning subagents. Record parallelPlan {round, tasks, parentWork, parentWorkDone, joinPolicy}, complete PARENT_WORK (or set parentWork:null if none), then collect results.', info: { name: 'long-run-campaign', code: 'PARALLEL_PLAN_MISSING' } }
        }
        return undefined
      }
      if (Number(plan.round) !== Number(state.round)) {
        return { reason: `PARALLEL_PLAN_STALE: parallelPlan.round ${plan.round} != current state.round ${state.round}; record a fresh plan for this round.`, info: { name: 'long-run-campaign', code: 'PARALLEL_PLAN_STALE' } }
      }
      const parentWork = plan.parentWork === null || plan.parentWork === undefined || String(plan.parentWork).trim() === '' ? null : String(plan.parentWork)
      if (parentWork !== null) {
        const parentApproach = (Array.isArray(state.approaches) ? state.approaches : []).find(approach => approach?.id === parentWork)
        if (parentApproach === undefined || !['active', 'untested'].includes(parentApproach.status)) {
          return { reason: `PARENT_WORK_INVALID: parallelPlan.parentWork must be null or an active/untested approach id; got ${JSON.stringify(plan.parentWork)}.`, info: { name: 'long-run-campaign', code: 'PARENT_WORK_INVALID' } }
        }
        const roundLog = Array.isArray(state.roundLog) ? state.roundLog : []
        const done = roundLog.some(entry => entry?.approach === parentWork && entry?.round === plan.round && entry?.result)
        if (!done) {
          return { reason: `PARENT_WORK_PENDING: complete ${parentWork} for round ${plan.round} and append its roundLog before waiting.`, info: { name: 'long-run-campaign', code: 'PARENT_WORK_PENDING' } }
        }
      }
      if (isSchemaV2(state)) {
        const tasks = Array.isArray(plan.tasks) ? plan.tasks : []
        if (tasks.length === 0) return { reason: 'PARALLEL_TASKS_MISSING: v2 parallelPlan.tasks must list the active/untested approach IDs assigned to this batch.', info: { name: 'long-run-campaign', code: 'PARALLEL_TASKS_MISSING' } }
        const approaches = Array.isArray(state.approaches) ? state.approaches : []
        const invalid = tasks.filter(id => !approaches.some(approach => approach?.id === id && CANDIDATE_APPROACH_STATUSES.has(approach?.status ?? 'untested')))
        if (invalid.length > 0) return { reason: `PARALLEL_TASK_INVALID: ${invalid.join(', ')} must be active/untested approach IDs; do not put free text in tasks.`, info: { name: 'long-run-campaign', code: 'PARALLEL_TASK_INVALID' } }
        const unlinked = tasks.filter(id => {
          const approach = approaches.find(item => item?.id === id)
          const hasObjective = Array.isArray(approach?.objectiveCriterionIds) && approach.objectiveCriterionIds.length > 0
          return !hasObjective && !(typeof approach?.blockerId === 'string' && approach.blockerId.trim().length > 0)
        })
        if (unlinked.length > 0) return { reason: `PARALLEL_TASK_UNLINKED: ${unlinked.join(', ')} lack objectiveCriterionIds or blockerId; link each task to the objective or an open blocker.`, info: { name: 'long-run-campaign', code: 'PARALLEL_TASK_UNLINKED' } }
      }
      return undefined
    }
    if (execution.name !== 'update_goal' || execution.agent === undefined) return undefined

    const args = parseArguments(execution.arguments)
    if (args?.action !== 'complete' && args?.action !== 'blocked') return undefined
    const campaignId = campaignIdFor(execution.agent)
    if (campaignId === undefined) return undefined
    const goal = ctx.goals.get(execution.agent)
    const file = runStatePath(execution.agent, campaignId)
    let state
    try {
      state = JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      return {
        reason: `Long-run campaign RUNSTATE is missing or unreadable at ${file}. Initialize or repair it before completing the goal.`,
        info: { name: 'long-run-campaign', code: 'RUNSTATE_MISSING' },
      }
    }
    if (args.action === 'blocked') {
      const canonicalBlock = evaluateCampaign(state, goal)
      if (canonicalBlock.code !== 'UNBLOCK_REQUIRED') return { reason: `CANONICAL_BLOCK_DENIED: ${canonicalBlock.code} — ${String(canonicalBlock.reason ?? '').slice(0, 300)}. Blocking is allowed only when the canonical evaluator reports concrete open external blockers.`, info: { name: 'long-run-campaign', code: 'CANONICAL_BLOCK_DENIED' } }
      return undefined
    }
    const canonical = evaluateCampaign(state, goal)
    if (canonical.code === 'DONE_READY') return undefined
    return {
      reason: `Long-run campaign cannot complete yet: canonical evaluator ${canonical.code}${canonical.reason ? ' — ' + String(canonical.reason).slice(0, 400) : ''}. Continue from RUNSTATE; only complete after the stop conditions are met with concrete evidence.`,
      info: { name: 'long-run-campaign', code: 'CAMPAIGN_NOT_COMPLETE' },
    }
  }))

  return () => {
    for (const agent of ctx.agents.list()) clearReasoningWatch(agent)
    for (const timer of allReasoningTimers) clearTimeout(timer)
    allReasoningTimers.clear()
    for (const timer of rearmTimers) clearTimeout(timer)
    rearmTimers.clear()
    for (const dispose of disposers.reverse()) dispose()
  }
}
