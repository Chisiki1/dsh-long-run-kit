import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHarness, makeState, makeApproach, roundEntry, nextActionCode, defaultLedger } from './test-harness.mjs'
import { completionAuditProblems, preCompletionAuditProblems, prepareRouteRecovery } from './index.js'
import { migrateV2ToV3, validateV3State } from './migrate-v3.mjs'

const tests = []
const test = (id, name, fn) => tests.push({ id, name, fn })
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
const externalResearch = (round = 1) => ({
  round,
  mode: 'freshness',
  queries: ['official verification method'],
  sources: ['https://example.test/method'],
  findings: ['fresh external method recorded'],
  applicability: 'test fixture',
  knowledgeScan: [{ name: 'test-live-state', decision: 'considered', reason: 'fixture' }],
})
const readyCriticDir = mkdtempSync(path.join(os.tmpdir(), 'dsh-ready-critic-'))
const readyCriticArtifact = path.join(readyCriticDir, 'verdict.json')
const readyCriticVerdict = { critic: 'ready-critic', round: 1, verdict: 'complete', findings: ['ready for handoff'], actions: ['complete goal'], rationale: 'fixture' }
writeFileSync(readyCriticArtifact, JSON.stringify(readyCriticVerdict))
const readyCriticSha = crypto.createHash('sha256').update(readFileSync(readyCriticArtifact)).digest('hex')
const readyCriticReview = { round: 1, critic: 'ready-critic', verdict: 'complete', independent: true, rationale: 'fixture', recommendedAction: 'complete goal', strategyFindings: ['fixture strategy reviewed'] }
const readyCriticResult = { critic: 'ready-critic', round: 1, verdict: 'complete', verified: true, findings: readyCriticVerdict.findings, actions: readyCriticVerdict.actions, sourceArtifact: readyCriticArtifact, artifactSha256: readyCriticSha }
const baseState = (overrides = {}) => makeState({
  roundLog: [roundEntry(1, { skillsUsed: [], skillOutcome: 'neutral' })],
  skillCalls: [{ round: 1, name: 'long-run-campaign', persistent: true }],
  skillCallBindings: [{ name: 'long-run-campaign', fromRound: 1, reason: 'fixture skill load' }],
  ...overrides,
})
const readyState = (overrides = {}) => makeState({
  approaches: [makeApproachPromoted()],
  nextAction: '',
  completionEvidence: [{ id: 'completion-1', cycleId: 'cycle-1', artifact: 'validation/test-fixture.md', summary: 'fixture completion evidence' }],
  roundLog: [{
    round: 1,
    approach: 'V-1',
    result: 'positive',
    progressEvidence: 'fixture objective proof',
    newEvidence: ['fixture objective proof'],
    reflection: 'objective advanced with evidence',
    knowledgeAction: 'capture',
    knowledgeTarget: 'validation/test-fixture.md',
    knowledgeEvidence: ['validation/test-fixture.md'],
    objectiveCriterionAdvanced: true,
    objectiveCriterionIds: ['AC-1'],
    skillsUsed: [],
    skillOutcome: 'neutral',
  }],
  skillCalls: [{ round: 1, name: 'long-run-campaign', persistent: true }],
  skillCallBindings: [{ name: 'long-run-campaign', fromRound: 1, reason: 'fixture skill load' }],
  criticReviews: [readyCriticReview],
  subagentResults: [readyCriticResult],
  ...overrides,
})
function makeApproachPromoted() { return makeApproach({ status: 'promoted' }) }
const externalPark = (overrides = {}) => ({
  round: 1,
  critic: 'independent-critic',
  verdict: 'park',
  scope: 'external',
  externalBlocker: true,
  rationale: 'external access is unavailable',
  recommendedAction: 'pause until external access is restored',
  strategyFindings: ['external dependency blocks campaign'],
  ...overrides,
})
const internalPark = (overrides = {}) => ({
  round: 1,
  critic: 'independent-critic',
  verdict: 'park',
  scope: 'approach',
  rationale: 'park this family only',
  recommendedAction: 'continue with another family',
  strategyFindings: ['family-specific evidence is saturated'],
  ...overrides,
})
const negativeApproach = (overrides = {}) => makeApproach({
  status: 'negative',
  negativeRouting: 'closed',
  closureKind: 'bounded-negative',
  closureEvidence: ['bounded test output'],
  closureWhySufficient: 'fixture',
  closureClaim: 'bounded claim',
  closureAssertion: 'assert bounded claim',
  closureBound: 'unit_test fixture',
  closureDepth: 'unit_test',
  killedLeads: [],
  residualLeads: [],
  testedInvariants: ['fixture invariant'],
  untestedPaths: [],
  ...overrides,
})

test('P0-1', 'approach-scoped park does not pause; external park does', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ approaches: [makeApproach(), makeApproach({ id: 'V-2', rootCauseFamily: 'family-b' })], criticReviews: [internalPark()] }))
    const r = await h.preflight()
    assert.equal(h.goal.phase, 'active')
    assert.equal(nextActionCode(r.text), 'CONTINUE')
    h.writeState(baseState({ criticReviews: [externalPark()] }))
    await h.preflight()
    assert.equal(h.goal.phase, 'paused')
    assert.equal(h.readState().pauseReason, 'external-park')
  } finally { h.dispose() }
})

test('P0-3', 'same-round conflict aggregation is scope-aware and deterministic', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ criticReviews: [internalPark(), { round: 1, critic: 'c2', verdict: 'continue', rationale: 'continue', recommendedAction: 'continue', strategyFindings: ['continue'] }] }))
    let r = await h.preflight()
    assert.equal(h.goal.phase, 'active')
    assert.equal(nextActionCode(r.text), 'CONTINUE')
    h.writeState(baseState({ criticReviews: [externalPark(), { round: 1, critic: 'c2', verdict: 'continue', rationale: 'continue', recommendedAction: 'continue', strategyFindings: ['continue'] }] }))
    await h.preflight()
    assert.equal(h.goal.phase, 'paused')
    assert.equal(h.readState().pauseReason, 'external-park')
  } finally { h.dispose() }
})

test('P0-4', 'current external research clears an external park consistently', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ criticReviews: [externalPark()], researchLog: [externalResearch(1)] }))
    const r = await h.preflight()
    assert.equal(h.goal.phase, 'active')
    assert.equal(nextActionCode(r.text), 'CONTINUE')
    assert.doesNotMatch(r.text, /CRITIC_ADVISORY/)
  } finally { h.dispose() }
})

test('P0-5', 'legacy internal pauses auto-resume without human UI', async () => {
  const h = createHarness()
  try {
    const s = baseState({ status: 'PAUSED', pauseReason: 'duplicate-evidence', pausedAt: new Date().toISOString() })
    h.goal.phase = 'paused'; h.goal.activation = 'disarmed'; h.writeState(s)
    h.listeners.get('agent/created')({ agent: h.agent })
    await delay(25)
    assert.equal(h.goal.phase, 'active')
    assert.equal(h.readState().status, 'ACTIVE')
    assert.equal(h.readState().pauseReason, undefined)
    assert.ok(typeof h.readState().autoResumedAt === 'string')
  } finally { h.dispose() }
})

test('P1-1', 'legacy criteriaEvidence array/string is rejected; structured met is accepted', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ criteriaEvidence: { 'AC-1': ['legacy array'] } }))
    let r = await h.preflight()
    assert.match(r.text, /CRITERIA_UNSATISFIED: AC-1/)
    h.writeState(baseState({ criteriaEvidence: { 'AC-1': { status: 'partial', evidence: ['not met'] } } }))
    r = await h.preflight()
    assert.match(r.text, /CRITERIA_UNSATISFIED: AC-1/)
    h.writeState(baseState())
    r = await h.preflight()
    assert.doesNotMatch(r.text, /CRITERIA_UNSATISFIED/)
  } finally { h.dispose() }
})

test('P1-3', 'prose residual without structured approach residual is rejected', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({
      approaches: [negativeApproach()],
      unresolvedLeads: [{ id: 'L-1', status: 'open', reason: 'prose residual', residualRefs: [] }],
    }))
    const r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'RESIDUAL_CLOSURE_REQUIRED')
    assert.match(r.text, /open unresolvedLeads exist but no approach residualLeads\/untestedPaths items/)
  } finally { h.dispose() }
})

test('P1-4', 'legacy unresolvedLead schema is rejected', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ unresolvedLeads: [{ id: 'L-legacy', status: 'open', description: 'legacy lead', approachIds: ['V-1'] }] }))
    const r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'STATE_INCONSISTENT')
    assert.match(r.text, /legacy approachIds without residualRefs/)
  } finally { h.dispose() }
})

test('P1-5', 'bare-string or wrong-approach residualRefs are rejected', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({
      approaches: [negativeApproach({ residualLeads: ['unresolved invariant'], untestedPaths: [] })],
      unresolvedLeads: [{ id: 'L-1', status: 'open', reason: 'residual', residualRefs: ['unresolved invariant'] }],
    }))
    let r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'RESIDUAL_CLOSURE_REQUIRED')
    h.writeState(baseState({
      approaches: [negativeApproach({ residualLeads: ['unresolved invariant'], untestedPaths: [] })],
      unresolvedLeads: [{ id: 'L-1', status: 'open', reason: 'residual', residualRefs: [{ approachId: 'V-2', item: 'unresolved invariant' }] }],
    }))
    r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'RESIDUAL_CLOSURE_REQUIRED')
  } finally { h.dispose() }
})

test('P1-6', 'closure evidence requires claim, assertion and bound, not just existence', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ approaches: [negativeApproach({ closureAssertion: '' })] }))
    let r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'CLOSURE_EVIDENCE_REQUIRED')
    h.writeState(baseState({ approaches: [negativeApproach({ closureBound: 'unit_test fixture' })] }))
    r = await h.preflight()
    assert.notEqual(nextActionCode(r.text), 'CLOSURE_EVIDENCE_REQUIRED')
  } finally { h.dispose() }
})

test('P1-7', 'environment-blocked approach cannot be closed as negative', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ approaches: [negativeApproach({ blockedByEnvironment: true, waitingOn: 'external API key' })] }))
    const r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'CLOSURE_EVIDENCE_REQUIRED')
  } finally { h.dispose() }
})

test('P1-8', 'contractVersion and migration review boundary reject old/unreviewed states', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ contractVersion: undefined }))
    let r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'CONTRACT_VERSION_REQUIRED')
    h.writeState(baseState({ migrationRequiresReview: true }))
    r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'MIGRATION_REVIEW_REQUIRED')
  } finally { h.dispose() }
})

test('P1-9', 'independent critic review requires content-bound, hash-bound subagent provenance', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ criticReviews: [{ ...internalPark(), independent: true, verdict: 'continue' }] }))
    const r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'STATE_INCONSISTENT')
    assert.match(r.text, /lacks content-bound subagentResult provenance/)
  } finally { h.dispose() }
})

test('P1-10', 'a formal verdict artifact is content-bound; a harvest summary is not a verdict', async () => {
  const h = createHarness()
  try {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-verdict-'))
    const artifact = path.join(dir, 'verdict.json')
    const verdict = { critic: 'critic-x', round: 1, verdict: 'continue', findings: ['all good'], actions: ['proceed'], rationale: 'fixture' }
    writeFileSync(artifact, JSON.stringify(verdict))
    const hash = (await import('node:crypto')).createHash('sha256').update(readFileSync(artifact)).digest('hex')
    const review = { round: 1, critic: 'critic-x', verdict: 'continue', independent: true, rationale: 'fixture', recommendedAction: 'proceed', strategyFindings: ['strategy checked'] }
    h.writeState(baseState({
      criticReviews: [review],
      subagentResults: [{ critic: 'critic-x', round: 1, verdict: 'continue', verified: true, findings: verdict.findings, actions: verdict.actions, sourceArtifact: artifact, artifactSha256: hash }],
    }))
    let r = await h.preflight()
    assert.notEqual(nextActionCode(r.text), 'STATE_INCONSISTENT')
    writeFileSync(artifact, JSON.stringify({ ...verdict, findings: ['tampered'] }))
    r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'STATE_INCONSISTENT')
    rmSync(dir, { recursive: true, force: true })
  } finally { h.dispose() }
})

test('P1-11', '37 unique order and coverage cells are mandatory', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ orderMatrix: makeState().orderMatrix.slice(0, 36) }))
    let r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'ORDER_AUDIT_INCOMPLETE')
    h.writeState(baseState({ coverageMatrix: makeState().coverageMatrix.slice(0, 36) }))
    r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'COVERAGE_AUDIT_INCOMPLETE')
  } finally { h.dispose() }
})

test('P1-12', 'update_goal complete uses the canonical evaluator, not a duplicate allowlist', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState())
    const denied = h.guard('update_goal', { action: 'complete' })
    assert.ok(denied)
    assert.equal(denied.info.code, 'CAMPAIGN_NOT_COMPLETE')
    assert.match(denied.reason, /canonical evaluator CONTINUE/)
  } finally { h.dispose() }
})

test('P1-13', 'DONE without exhaustionReview is allowed only when criteria and completion evidence are ready', async () => {
  const h = createHarness()
  try {
    h.writeState(readyState())
    await h.preflight()
    assert.equal(h.goal.phase, 'complete')
    assert.equal(h.readState().status, 'DONE')
    h.goal.phase = 'active'; h.goal.activation = 'armed'
    h.writeState(readyState({ approaches: [makeApproach({ status: 'parked' })], nextAction: '', exhaustionReview: { cycleId: 'E-1', startedRound: 1, approachCount: 1, researchChecked: true, criticChecked: true, expansionAttempts: 0, newApproachesFound: 0, unresolvedLeads: [] } }))
    const r = await h.preflight()
    assert.equal(h.goal.phase, 'active')
    assert.equal(nextActionCode(r.text), 'IDEA_EXPANSION_REQUIRED')
  } finally { h.dispose() }
})

test('P2-5', 'round-scoped skill usage rejects ghost persistent bindings', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({
      skillCalls: [{ round: 0, name: 'ghost-skill', persistent: true }],
      skillCallBindings: [{ name: 'ghost-skill', fromRound: 0, reason: 'forged' }],
      roundLog: [roundEntry(1, { skillsUsed: ['ghost-skill'], skillOutcome: 'helped' })],
    }))
    const r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'FAILURE_HARVEST_REQUIRED')
    assert.match(r.text, /unverified skillsUsed: ghost-skill/)
  } finally { h.dispose() }
})

test('P2-6', 'budget.autoContinue performs bounded controller-owned continuation', async () => {
  const h = createHarness()
  try {
    const s = baseState({ budget: { tokenBudget: 1, maxRounds: 30, autoContinue: true, maxContinuations: 1, freshnessHorizon: 5 }, metrics: { tokenUsage: 999, toolCalls: 0 } })
    h.writeState(s)
    let r = await h.preflight()
    assert.notEqual(nextActionCode(r.text), 'BUDGET_EXCEEDED')
    assert.equal(h.readState().metrics.autoContinuations, 1)
    assert.ok(h.readState().autoContinueHistory.length === 1)
    const s2 = h.readState(); s2.metrics.tokenUsage = Number(s2.budget.tokenBudget) + 100
    h.writeState(s2)
    r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'BUDGET_EXCEEDED')
  } finally { h.dispose() }
})

test('P2-7', 'stale pauseReason on an ACTIVE goal is cleared by the controller', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ pauseReason: 'stale-old-pause' }))
    await h.preflight()
    assert.equal(h.goal.phase, 'active')
    assert.equal(h.readState().pauseReason, undefined)
  } finally { h.dispose() }
})

test('P2-8', 'external pauses remain human-gated; internal pauses auto-resume', async () => {
  const h = createHarness()
  try {
    const s = baseState({ status: 'PAUSED', pauseReason: 'external-park', pausedAt: new Date().toISOString() })
    h.goal.phase = 'paused'; h.goal.activation = 'disarmed'; h.writeState(s)
    h.listeners.get('agent/created')({ agent: h.agent })
    await delay(25)
    assert.equal(h.goal.phase, 'paused')
    assert.equal(h.readState().pauseReason, 'external-park')
  } finally { h.dispose() }
})

test('P2-9', 'v2 migration is honest: no fabricated critic, roundLog, or verified rows; DONE becomes PAUSED', async () => {
  const old = { schemaVersion: 2, campaignId: 'legacy', status: 'DONE', round: 3, approaches: [{ id: 'A-1', status: 'active' }], criticReviews: [], roundLog: [], methodFreshness: { round: 1, sources: ['old'] } }
  const out = migrateV2ToV3(old)
  assert.equal(out.status, 'PAUSED')
  assert.equal(out.domainAdapter, null)
  assert.equal(out.strategyReview, null)
  assert.deepEqual(out.roundLog, [])
  assert.ok(out.orderMatrix.every(row => row.status === 'not_verified'))
  assert.equal(out.migrationRequiresReview, true)
  assert.ok(validateV3State({ ...out, domainAdapter: null, strategyReview: null }).includes('domainAdapter.impactClasses required'))
  const h = createHarness()
  try {
    h.goal.roundsStarted = 2; out.campaignId = 'demo'; h.writeState(out)
    await h.preflight()
    assert.equal(h.goal.phase, 'paused')
    assert.equal(h.readState().pauseReason, 'migration-review-required')
  } finally { h.dispose() }
})

test('P2-10', 'blocking is allowed only for canonical UNBLOCK_REQUIRED with concrete external blocker evidence', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ approaches: [makeApproach({ status: 'parked' })], blockers: [], researchLog: [externalResearch(1)] }))
    let g = h.guard('update_goal', { action: 'blocked' })
    assert.ok(g)
    assert.equal(g.info.code, 'CANONICAL_BLOCK_DENIED')
    const blocker = { id: 'B-1', kind: 'external', status: 'open', rootCause: 'external API allowlist denies access', evidence: ['403 from provider'], whyUnresolvable: 'requires provider-side approval', waitingOn: 'provider allowlist approval', resolutionTest: 'retry after provider approval' }
    h.writeState(baseState({ approaches: [makeApproach({ status: 'parked' })], blockers: [blocker], researchLog: [externalResearch(1)] }))
    g = h.guard('update_goal', { action: 'blocked' })
    assert.equal(g, undefined)
    h.writeState(baseState({ approaches: [makeApproach({ status: 'parked' })], blockers: [{ ...blocker, resolutionTest: '' }], researchLog: [externalResearch(1)] }))
    g = h.guard('update_goal', { action: 'blocked' })
    assert.ok(g)
    assert.equal(g.info.code, 'CANONICAL_BLOCK_DENIED')
    assert.match(g.reason, /BLOCKER_READINESS_INCOMPLETE/)
    assert.match(g.reason, /resolutionTest missing/)
    h.writeState(baseState({ approaches: [makeApproach({ status: 'active' })], blockers: [blocker], researchLog: [externalResearch(1)] }))
    g = h.guard('update_goal', { action: 'blocked' })
    assert.ok(g)
    assert.equal(g.info.code, 'CANONICAL_BLOCK_DENIED')
    assert.match(g.reason, /CONTINUE|CONTINUE/)
    h.writeState(baseState({ approaches: [makeApproach({ status: 'parked' })], blockers: [blocker], researchLog: [] }))
    const noResearch = await h.preflight()
    assert.equal(nextActionCode(noResearch.text), 'RESEARCH_REQUIRED')
    g = h.guard('update_goal', { action: 'blocked' })
    assert.ok(g)
    assert.equal(g.info.code, 'CANONICAL_BLOCK_DENIED')
    assert.match(g.reason, /RESEARCH_REQUIRED/)
    h.writeState(baseState({ schemaVersion: 2, contractVersion: undefined, approaches: [makeApproach({ status: 'parked' })], blockers: [blocker], researchLog: [externalResearch(1)] }))
    g = h.guard('update_goal', { action: 'blocked' })
    assert.ok(g)
    assert.equal(g.info.code, 'CANONICAL_BLOCK_DENIED')
    assert.match(g.reason, /LEGACY_SCHEMA/)
  } finally { h.dispose() }
})

test('A1', 'provenance artifact hash mismatch is rejected', async () => {
  const h = createHarness()
  try {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-hash-'))
    const artifact = path.join(dir, 'a.json')
    writeFileSync(artifact, JSON.stringify({ critic: 'c', round: 1, verdict: 'continue', findings: ['f'], actions: ['a'] }))
    h.writeState(baseState({
      criticReviews: [{ round: 1, critic: 'c', verdict: 'continue', independent: true, rationale: 'x', recommendedAction: 'a', strategyFindings: ['s'] }],
      subagentResults: [{ critic: 'c', round: 1, verdict: 'continue', verified: true, findings: ['f'], actions: ['a'], sourceArtifact: artifact, artifactSha256: '0'.repeat(64) }],
    }))
    const r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'STATE_INCONSISTENT')
    rmSync(dir, { recursive: true, force: true })
  } finally { h.dispose() }
})

test('A2', 'orphan independent critic review is rejected in active state', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ criticReviews: [{ ...internalPark(), independent: true, verdict: 'continue' }] }))
    const r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'STATE_INCONSISTENT')
    assert.match(r.text, /lacks content-bound subagentResult provenance/)
  } finally { h.dispose() }
})

test('A3', 'criteria-satisfied metric is recomputed from structured evidence', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ metrics: { acceptanceCriteriaSatisfied: 99 } }))
    await h.preflight()
    assert.equal(h.readState().metrics.acceptanceCriteriaSatisfied, 1)
  } finally { h.dispose() }
})

test('A4', 'deliverables metric is derived from the deliverables array', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ deliverables: [{ id: 'D-1' }, { id: 'D-2' }] }))
    await h.preflight()
    assert.equal(h.readState().metrics.newDeliverables, 2)
  } finally { h.dispose() }
})

test('A5', 'generic duplicated not_applicable evidence is rejected', async () => {
  const h = createHarness()
  try {
    const rows = Array.from({ length: 37 }, (_, i) => ({ order: i + 1, status: i === 8 || i === 10 ? 'not_applicable' : 'verified', evidence: i === 8 || i === 10 ? 'same generic inherited text' : 'direct proof', reason: i === 8 || i === 10 ? 'same generic inherited text' : undefined }))
    h.writeState(baseState({ orderMatrix: rows, coverageMatrix: rows.map(row => ({ ...row, mechanism: 'controller' })) }))
    const r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'ORDER_AUDIT_INCOMPLETE')
  } finally { h.dispose() }
})

test('A6', 'paused state is still validated instead of being an early-return exemption', async () => {
  const h = createHarness()
  try {
    const s = baseState({ status: 'PAUSED', pauseReason: 'external-park', unresolvedLeads: [{ id: 'L-1', status: 'open', description: 'legacy', approachIds: ['V-1'] }] })
    h.goal.phase = 'paused'; h.writeState(s)
    const r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'STATE_INCONSISTENT')
  } finally { h.dispose() }
})

test('A7', 'subagentCalls cannot exceed subagentResults', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ subagentPolicy: { requireResultVerification: false }, metrics: { subagentCalls: 2 }, subagentResults: [{ critic: 'one', round: 1, verdict: 'complete', verified: true }] }))
    const r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'SUBAGENT_ACCOUNTING_MISMATCH')
  } finally { h.dispose() }
})

test('LR-A01', 'watchdog is scoped to long-run goals and ignores ordinary goals', async () => {
  const h = createHarness()
  try {
    h.goal.objective = 'ordinary goal without long-run marker'
    h.writeState(baseState({ reasoningPolicy: { maxMs: 1000 } }))
    await h.preflight()
    await delay(1600)
    assert.equal(h.goal.phase, 'active')
    assert.equal(h.agent.cancelled, null)
  } finally { h.dispose() }
})

test('LR-A02', 'reasoning stall auto-pivots without leaving a paused/ACTIVE mismatch', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ reasoningPolicy: { maxMs: 1000 } }))
    await h.preflight()
    await delay(1400)
    assert.equal(h.goal.phase, 'active')
    assert.equal(h.readState().status, 'ACTIVE')
    assert.equal(h.readState().metrics.reasoningStalls, 1)
    assert.match(h.readState().nextAction, /AUTO_PIVOT/)
    assert.equal(h.agent.cancelled.reason, 'REASONING_STALL')
  } finally { h.dispose() }
})

test('LR-A03', 'dispose clears captured reasoning timers even for unlisted agents', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ reasoningPolicy: { maxMs: 1000 } }))
    await h.preflight()
    h.dispose({ keepWorkspace: true })
    await delay(1400)
    assert.equal(h.agent.cancelled, null)
    rmSync(h.workspace, { recursive: true, force: true })
  } finally { try { h.dispose() } catch {} }
})

test('LR-A04', 'auto-completion cannot bypass token budget or other canonical gates', async () => {
  const h = createHarness()
  try {
    h.writeState(readyState({ budget: { tokenBudget: 1, maxRounds: 30, freshnessHorizon: 5 }, metrics: { tokenUsage: 999 } }))
    const r = await h.preflight()
    assert.equal(h.goal.phase, 'active')
    assert.equal(nextActionCode(r.text), 'BUDGET_EXCEEDED')
  } finally { h.dispose() }
})

test('LR-A05', 'update_goal complete cannot bypass schema, freshness, or route gates', async () => {
  const h = createHarness()
  try {
    h.writeState(readyState({ schemaVersion: 2 }))
    let g = h.guard('update_goal', { action: 'complete' })
    assert.match(g.reason, /LEGACY_SCHEMA/)
    h.writeState(readyState({ budget: { freshnessHorizon: 1, maxRounds: 30 }, methodFreshness: { round: -10, checkedAt: '2026-01-01T00:00:00Z', sources: ['https://example.test/old'] } }))
    g = h.guard('update_goal', { action: 'complete' })
    assert.equal(g.info.code, 'CAMPAIGN_NOT_COMPLETE')
    assert.match(g.reason, /ROUTE_RECOVERY_REQUIRED|FRESHNESS_REQUIRED|freshness/)
  } finally { h.dispose() }
})

test('LR-A06', 'pre-completion audit is non-vacuous before the goal becomes complete', async () => {
  const state = readyState({ criteriaEvidence: {} })
  const goal = { phase: 'active', roundsStarted: 0, maxGoalRounds: 30, id: 'goal-1', objective: '[long-run:demo] x' }
  const problems = preCompletionAuditProblems(state, goal)
  assert.ok(problems.some(p => p.includes('acceptance criteria lack criteriaEvidence')))
  assert.ok(completionAuditProblems(state, goal).length === 0)
})

test('LR-A07', 'leading roundLog gaps and invalid baseline values are rejected', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ roundLogBaselineRound: 1, roundLog: [roundEntry(2, { skillsUsed: [] }), roundEntry(3, { skillsUsed: [] })] }))
    let r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'ROUNDLOG_INTEGRITY_REQUIRED')
    assert.match(r.text, /roundLog missing leading rounds 1\.\.1/)
    h.writeState(baseState({ roundLogBaselineRound: 'not-a-number', roundLog: [roundEntry(1, { skillsUsed: [] })] }))
    r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'ROUNDLOG_INTEGRITY_REQUIRED')
    assert.match(r.text, /roundLogBaselineRound must be a finite positive integer/)
  } finally { h.dispose() }
})

test('LR-A08', 'legacy criteria evidence shapes cannot satisfy objective progress', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ criteriaEvidence: { 'AC-1': ['legacy'] }, roundLog: [roundEntry(1, { objectiveCriterionAdvanced: true, objectiveCriterionIds: ['AC-1'], skillsUsed: [] })] }))
    const r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'OBJECTIVE_EVIDENCE_REQUIRED')
  } finally { h.dispose() }
})

test('LR-A09', 'stale parallelPlan.round is rejected by wait_agent', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ parallelPlan: { round: 0, tasks: ['V-1'], parentWork: null, parentWorkDone: true, joinPolicy: 'after-parent-work' } }))
    const g = h.guard('wait_agent', { timeout_ms: 1000 })
    assert.ok(g)
    assert.equal(g.info.code, 'PARALLEL_PLAN_STALE')
  } finally { h.dispose() }
})

test('LR-A10', 'freshness horizon has one default and rejects local-only sources', async () => {
  const h = createHarness()
  try {
    h.goal.roundsStarted = 2
    h.writeState(makeState({
      round: 3,
      budget: { freshnessHorizon: 1, maxRounds: 30 },
      methodFreshness: { round: 1, checkedAt: '2026-01-01T00:00:00Z', sources: ['https://example.test/method'] },
      roundLog: [roundEntry(1, { skillsUsed: [] }), roundEntry(2, { skillsUsed: [] }), roundEntry(3, { skillsUsed: [] })],
    }))
    const r = await h.preflight()
    assert.ok(['ROUTE_RECOVERY_REQUIRED', 'FRESHNESS_REQUIRED'].includes(nextActionCode(r.text)))
    assert.match(r.text, /FRESHNESS_REQUIRED/)
  } finally { h.dispose() }
})

test('LR-A11', 'park/pivot resume requires a genuinely new root-cause family', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ criticReviews: [internalPark({ verdict: 'pivot', scope: 'campaign' })], criticResumeGrant: { reviewRound: 1 }, approaches: [makeApproach({ rootCauseFamily: 'family-a' })] }))
    let r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'NEW_ROOT_CAUSE_FAMILY_REQUIRED')
    h.writeState(baseState({ criticReviews: [internalPark({ verdict: 'pivot', scope: 'campaign' })], criticResumeGrant: { reviewRound: 1 }, approaches: [makeApproach({ id: 'V-2', rootCauseFamily: 'family-new', createdAtRound: 2 })] }))
    r = await h.preflight()
    assert.notEqual(nextActionCode(r.text), 'NEW_ROOT_CAUSE_FAMILY_REQUIRED')
  } finally { h.dispose() }
})

test('LR-A12', 'migration does not fabricate proof and validator rejects duplicate matrix rows', async () => {
  const old = { schemaVersion: 2, campaignId: 'legacy', status: 'DONE', round: 3, approaches: [{ id: 'A-1', status: 'active' }], criticReviews: [], roundLog: [], methodFreshness: { round: 1, sources: ['old'] } }
  const out = migrateV2ToV3(old)
  assert.equal(out.roundLog.length, 0)
  assert.equal(out.criticReviews.length, 0)
  assert.ok(out.orderMatrix.every(row => row.status === 'not_verified'))
  const bad = { ...out, orderMatrix: Array.from({ length: 37 }, () => ({ order: 1, status: 'not_verified', evidence: 'x' })), coverageMatrix: Array.from({ length: 37 }, () => ({ order: 1, mechanism: 'controller', status: 'not_verified', evidence: 'x' })) }
  assert.ok(validateV3State(bad).some(p => p.includes('unique orders')))
})

test('LR-A13', 'route recovery clears old completion evidence and rebinds the new cycle', async () => {
  const s = baseState({ status: 'ACTIVE', nextAction: '', completionEvidence: [{ id: 'old', cycleId: 'cycle-1', artifact: 'x', summary: 'old' }], completionEvidenceCycleId: 'cycle-1' })
  const next = prepareRouteRecovery(s, { phase: 'active', roundsStarted: 0 }, 'seed')
  assert.deepEqual(next.completionEvidence, [])
  assert.equal(next.completionEvidenceCycleId, next.cycleId)
  assert.notEqual(next.cycleId, s.cycleId)
})

test('LR-A14', 'maybePauseExhausted cannot pause when canonical evaluation is blocked by a missing gate', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({
      approaches: [makeApproach({ status: 'parked' })],
      nextAction: '',
      orderMatrix: undefined,
      exhaustionReview: { cycleId: 'E-1', startedRound: 1, approachCount: 1, researchChecked: true, criticChecked: true, expansionAttempts: 2, newApproachesFound: 0, unresolvedLeads: [] },
      expansionPolicy: { attempts: 2 },
    }))
    const r = await h.preflight()
    assert.equal(h.goal.phase, 'active')
    assert.ok(['IDEA_EXPANSION_REQUIRED', 'ORDER_AUDIT_INCOMPLETE'].includes(nextActionCode(r.text)))
  } finally { h.dispose() }
})

test('LR-A15', 'subagent_fork and arbitrary approach IDs are accounted', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ approaches: [makeApproach({ id: 'RC-029', owner: 'subagent' })], parallelPlan: { round: 1, tasks: ['RC-029'], parentWork: null, parentWorkDone: true, joinPolicy: 'after-parent-work' } }))
    await h.postExecute('subagent_fork', { description: 'audit RC-029', prompt: 'work on RC-029' })
    assert.equal(h.readState().metrics.subagentCalls, 1)
    const g = h.guard('wait_agent', { timeout_ms: 1000 })
    assert.equal(g, undefined)
  } finally { h.dispose() }
})

test('LR-A16', 'token budget is cumulative and the first oversized preflight is rejected', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ budget: { tokenBudget: 1, maxRounds: 30, freshnessHorizon: 5 }, metrics: { preflightCount: 0 } }))
    let r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'BUDGET_EXCEEDED')
    h.writeState(baseState({ budget: { tokenBudget: 100000, maxRounds: 30, freshnessHorizon: 5 }, metrics: { preflightCount: 1, tokenUsage: 100001 } }))
    r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'BUDGET_EXCEEDED')
  } finally { h.dispose() }
})

test('LR-B01', 'long-run and distiller use the same DSH_KNOWLEDGE_ROOT ledger path', async () => {
  const h = createHarness()
  let disposeDistiller
  const previousSkillsRoot = process.env.DSH_SKILLS_ROOT
  try {
    process.env.DSH_SKILLS_ROOT = path.join(h.workspace, 'skills')
    mkdirSync(process.env.DSH_SKILLS_ROOT, { recursive: true })
    const { apply: applyDistiller } = await import('../dsh-knowledge-distiller/index.js')
    let distillerTool
    const ctx = {
      tools: { register(tool) { if (tool.name === 'knowledge') distillerTool = tool; return () => {} }, guard() { return () => {} } },
      skills: { register() { return () => {} }, async list() { return [] } },
      agents: { list() { return [] } },
      sessionProjections: { async register() { return { dispose: async () => {} } } },
      commands: { register() { return () => {} } },
      on() { return () => {} },
      logger: { warn() {} },
    }
    disposeDistiller = await applyDistiller(ctx)
    await distillerTool.execute({ action: 'distill', name: 'shared-path-skill', description: 'Shared ledger path fixture.', whenToUse: 'When testing shared ledger paths.', content: '# Shared path\n\nbody', evidence: 'fixture' }, {})
    const s = baseState({ skillCalls: [{ round: 1, name: 'long-run-campaign', persistent: true }, { round: 1, name: 'test-live-state' }], roundLog: [roundEntry(1, { skillsUsed: ['test-live-state'], skillOutcome: 'helped' })] })
    h.writeState(s)
    await h.preflight()
    const ledger = JSON.parse(readFileSync(path.join(process.env.DSH_KNOWLEDGE_ROOT, 'ledger.json'), 'utf8'))
    assert.ok(ledger.skills.some(skill => skill.name === 'shared-path-skill'), 'distiller skill must be in the shared ledger')
    assert.ok(Array.isArray(ledger.outcomeLedger) && ledger.outcomeLedger.some(key => key.includes('demo:1:V-1:test-live-state')))
  } finally {
    try { disposeDistiller?.() } catch {}
    if (previousSkillsRoot === undefined) delete process.env.DSH_SKILLS_ROOT
    else process.env.DSH_SKILLS_ROOT = previousSkillsRoot
    h.dispose()
  }
})

test('LR-B02', 'skill outcomes are idempotent and only recorded after ledger success', async () => {
  const h = createHarness()
  const previousFailWrite = process.env.DSH_TEST_FAIL_LEDGER_WRITE
  try {
    const ledgerFile = h.ledgerPath
    h.writeState(baseState({ skillCalls: [{ round: 1, name: 'long-run-campaign', persistent: true }, { round: 1, name: 'test-live-state' }], roundLog: [roundEntry(1, { skillsUsed: ['test-live-state'], skillOutcome: 'helped' })] }))
    process.env.DSH_TEST_FAIL_LEDGER_WRITE = '1'
    await h.preflight()
    assert.equal(h.readState().roundLog[0].outcomeRecorded, undefined)
    assert.equal(h.readLedger().skills.find(skill => skill.name === 'test-live-state').outcomeCounts.helped, 0)
    delete process.env.DSH_TEST_FAIL_LEDGER_WRITE
    await h.preflight()
    const first = h.readLedger().skills.find(skill => skill.name === 'test-live-state').outcomeCounts.helped
    assert.equal(h.readState().roundLog[0].outcomeRecorded, true)
    const s = h.readState(); s.roundLog[0].outcomeRecorded = false; h.writeState(s)
    await h.preflight()
    const second = h.readLedger().skills.find(skill => skill.name === 'test-live-state').outcomeCounts.helped
    assert.equal(first, 1)
    assert.equal(second, 1)
  } finally {
    if (previousFailWrite === undefined) delete process.env.DSH_TEST_FAIL_LEDGER_WRITE
    else process.env.DSH_TEST_FAIL_LEDGER_WRITE = previousFailWrite
    h.dispose()
  }
})

test('LR-B03', 'duplicate skillsUsed in one roundLog entry count once', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ skillCalls: [{ round: 1, name: 'long-run-campaign', persistent: true }, { round: 1, name: 'test-live-state' }], roundLog: [roundEntry(1, { skillsUsed: ['test-live-state', 'test-live-state'], skillOutcome: 'helped' })] }))
    await h.preflight()
    assert.equal(h.readLedger().skills.find(skill => skill.name === 'test-live-state').outcomeCounts.helped, 1)
  } finally { h.dispose() }
})

test('LR-B04', 'unverified skills are not aggregated into outcomes', async () => {
  const ledger = defaultLedger()
  ledger.skills.push({ name: 'ghost-skill', description: 'unverified ghost', whenToUse: 'never', status: 'active', useCount: 0, outcomeCounts: { helped: 0, neutral: 0, harmed: 0 } })
  const h = createHarness({ ledger })
  try {
    h.writeState(baseState({ roundLog: [roundEntry(1, { skillsUsed: ['ghost-skill'], skillOutcome: 'helped' })] }))
    const r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'FAILURE_HARVEST_REQUIRED')
    assert.equal(h.readLedger().skills.find(skill => skill.name === 'test-live-state').outcomeCounts.helped, 0)
    assert.equal(h.readLedger().skills.find(skill => skill.name === 'ghost-skill').outcomeCounts.helped, 0)
  } finally { h.dispose() }
})

test('LR-B05', 'failed tool calls and subagent calls count toward cumulative budgets', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ budget: { tokenBudget: 100000, toolCallBudget: 1, maxRounds: 30, freshnessHorizon: 5 }, metrics: { toolCalls: 0 } }))
    await h.postExecute('read', { path: 'missing' }, true)
    assert.equal(h.readState().metrics.toolCalls, 1)
    await h.postExecute('subagent', { description: 'x', prompt: 'y' }, false)
    assert.equal(h.readState().metrics.toolCalls, 2)
    const r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'BUDGET_EXCEEDED')
  } finally { h.dispose() }
})

test('LR-B06', 'knowledgeAction is verb-validated and the latest round must link concrete knowledge evidence', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ roundLog: [roundEntry(1, { knowledgeAction: 'banana', skillsUsed: [] })] }))
    let r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'FAILURE_HARVEST_REQUIRED')
    h.writeState(baseState({ roundLog: [roundEntry(1, { knowledgeTarget: undefined, knowledgeEvidence: undefined, skillsUsed: [] })] }))
    r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'FAILURE_HARVEST_REQUIRED')
    assert.match(r.text, /knowledgeTarget missing/)
    assert.match(r.text, /knowledgeEvidence missing/)
  } finally { h.dispose() }
})

test('LR-B07', 'zero-overlap high-use skills cannot outrank a lexically relevant skill', async () => {
  const ledger = defaultLedger()
  ledger.skills.push({ name: 'unrelated-skill', description: 'totally unrelated', whenToUse: 'never matches this context', status: 'active', useCount: 999, outcomeCounts: { helped: 999, neutral: 0, harmed: 0 } })
  const h = createHarness({ ledger })
  try {
    h.writeState(baseState())
    const r = await h.preflight()
    assert.match(r.text, /Suggested skills: test-live-state/)
    assert.doesNotMatch(r.text, /Suggested skills:.*unrelated-skill/)
  } finally { h.dispose() }
})

test('P0-2', 'internal park/pivot auto-pivots with a seed and never escalates to the user', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({
      criticReviews: [internalPark({ verdict: 'pivot', scope: 'campaign', nextApproachSeed: 'test the canonical round clock' })],
      strategyReview: { ...makeState().strategyReview, nextApproachSeed: 'test the canonical round clock' },
      approaches: [makeApproach({ id: 'V-2', rootCauseFamily: 'round-clock', createdAtRound: 2 })],
    }))
    const r = await h.preflight()
    assert.equal(h.goal.phase, 'active')
    assert.notEqual(nextActionCode(r.text), 'PAUSED')
    assert.match(r.text, /AUTO_PIVOT_SEED: test the canonical round clock/)
    assert.match(r.text, /Internal novelty\/pivot decisions are never escalated to the user/)
  } finally { h.dispose() }
})

test('P1-2', 'novelty is a soft metric, not a hard completion gate', async () => {
  const h = createHarness()
  try {
    h.writeState(baseState({ approaches: [makeApproach({ rootCauseFamily: 'only-family' })] }))
    const r = await h.preflight()
    assert.equal(nextActionCode(r.text), 'CONTINUE')
    assert.equal(h.readState().metrics.noveltyFamilies, 1)
    assert.doesNotMatch(r.text, /novelty.*required/i)
    h.writeState(baseState({ approaches: [makeApproach({ rootCauseFamily: 'only-family' })], noveltyPolicy: { hardGate: true } }))
    const hard = await h.preflight()
    assert.equal(nextActionCode(hard.text), 'NOVELTY_QUOTA_REQUIRED')
  } finally { h.dispose() }
})

const only = process.env.ONLY_ID
const selected = only ? tests.filter(item => item.id === only) : tests
if (selected.length === 0) throw new Error('No tests for ONLY_ID=' + only)
let failed = 0
for (const item of selected) {
  try {
    await item.fn()
    if (only) console.log('PASS ' + item.id + ' ' + item.name)
  } catch (error) {
    failed++
    console.error('FAIL ' + item.id + ' ' + item.name)
    throw error
  }
}
if (failed > 0) process.exitCode = 1
else console.log('long-run-campaign tests OK (' + selected.length + ' tests)')
