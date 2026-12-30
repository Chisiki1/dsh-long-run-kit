// Behavioral harness for dsh-long-run-campaign.
//
// Mounts the real plugin (apply(ctx)) against an isolated temporary workspace and
// a fake agent/goal/context. Every scenario writes RUNSTATE only inside its own
// mkdtemp directory, so the workspace's .dsh/longrun state files are never read or
// modified by these proofs.

import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from './index.js'

export const CAMPAIGN_ID = 'demo'

export function defaultLedger() {
  return {
    version: 1,
    skills: [{
      name: 'test-live-state',
      description: 'live-state fork test',
      whenToUse: 'run fork test',
      status: 'active',
      useCount: 5,
      outcomeCounts: { helped: 0, neutral: 0, harmed: 0 },
    }],
  }
}

export function makeApproach(overrides = {}) {
  return {
    id: 'V-1',
    bucket: 'objective',
    status: 'active',
    nextAction: 'run objective test',
    hypothesis: 'the objective criterion can be advanced',
    acceptanceCriteria: ['AC-1'],
    derivedFrom: ['test'],
    missingLink: 'one numeric check',
    test: 'run the numeric check',
    objectiveCriterionIds: ['AC-1'],
    rootCauseFamily: 'family-a',
    killCriteria: 'falsify if no loss',
    expectedEvidence: 'numeric',
    domainGates: ['authorized'],
    whyNotKnown: 'not in known issues',
    knowledgeScan: ['test-live-state'],
    cost: 1,
    expectedImpact: 1,
    informationGain: 1,
    negativeRouting: 'closed',
    closureKind: 'invariant',
    closureEvidence: ['tested invariant'],
    closureWhySufficient: 'test evidence',
    ...overrides,
  }
}

export function makeState(overrides = {}) {
  const orders = () => Array.from({ length: 37 }, (_, i) => ({ order: i + 1, status: 'verified', evidence: 'direct behavioral proof' }))
  return {
    version: 1,
    schemaVersion: 3,
    contractVersion: 1,
    cycleId: 'cycle-1',
    completionEvidenceCycleId: 'cycle-1',
    campaignId: CAMPAIGN_ID,
    objective: 'audit the target',
    acceptanceCriteria: [{ id: 'AC-1', statement: 'find a reportable candidate', test: 'numeric proof' }],
    stopConditions: ['candidate found or approaches exhausted'],
    status: 'ACTIVE',
    methodFreshness: { round: 1, checkedAt: '2026-12-27T00:00:00Z', sources: ['https://example.test/method'] },
    round: 1,
    approaches: [makeApproach()],
    nextAction: 'run objective test',
    researchNeeded: false,
    completionEvidence: [],
    criteriaEvidence: { 'AC-1': { status: 'met', evidence: ['numeric proof'] } },
    roundLog: [],
    skillCalls: [{ round: 1, name: 'long-run-campaign', persistent: true }],
    skillCallBindings: [{ name: 'long-run-campaign', fromRound: 1, reason: 'harness fixture skill load' }],
    researchLog: [],
    criticReviews: [{ round: 1, verdict: 'continue', rationale: 'test', recommendedAction: 'continue', strategyFindings: ['test strategy'] }],
    blockers: [],
    stallPolicy: { budget: 10 },
    domainAdapter: {
      impactClasses: ['test-impact'],
      surfaceTaxonomy: ['test-surface'],
      proofRequirements: ['test-proof'],
      escalationMatrix: ['test-escalation'],
      knownDuplicateGate: 'test-gate',
      successCriteria: ['test-success'],
    },
    strategyReview: {
      objectiveGap: 'test gap',
      currentEvidence: ['test evidence'],
      untestedSurfaces: ['test surface'],
      highestLeverageTest: 'test leverage',
      expectedDecisionValue: 'test value',
      killCriteria: 'test kill',
      nextApproachSeed: null,
    },
    orderMatrix: orders(),
    coverageMechanisms: ['controller'],
    coverageMatrix: orders().map(cell => ({ ...cell, mechanism: 'controller' })),
    ...overrides,
  }
}

// A roundLog entry that passes the claim-evidence gate (unique evidence per call).
export function roundEntry(round, overrides = {}) {
  return {
    round,
    approach: 'V-1',
    result: 'partial',
    progressEvidence: 'progress evidence round ' + round,
    newEvidence: ['new evidence round ' + round],
    reflection: 'reflection round ' + round,
    knowledgeAction: 'capture',
    knowledgeTarget: 'validation/test-fixture.md',
    knowledgeEvidence: ['validation/test-fixture.md'],
    objectiveCriterionAdvanced: false,
    ...overrides,
  }
}

// Round log 1..N with unique evidence and no objective progress.
export function roundLogUpTo(round, overrides = {}) {
  return Array.from({ length: round }, (_, i) => roundEntry(i + 1, overrides))
}

export function nextActionCode(text) {
  const match = /NEXT_ACTION: ([A-Z_]+)/.exec(text ?? '')
  return match ? match[1] : undefined
}

export function createHarness({ ledger = defaultLedger() } = {}) {
  const workspace = mkdtempSync(path.join(os.tmpdir(), 'dsh-longrun-behavior-'))
  const stateDir = path.join(workspace, '.dsh', 'longrun')
  mkdirSync(stateDir, { recursive: true })
  const knowledgeRoot = path.join(workspace, 'knowledge')
  mkdirSync(knowledgeRoot, { recursive: true })
  const ledgerPath = path.join(knowledgeRoot, 'ledger.json')
  writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2))
  // apply() captures the ledger path at mount time.
  process.env.DSH_KNOWLEDGE_ROOT = knowledgeRoot

  const agent = {
    id: 'behavior-agent',
    session: { header: { cwd: workspace } },
    cancelled: null,
    cancel(cause) { this.cancelled = cause },
  }
  const goal = {
    id: 'goal-1',
    revision: 1,
    phase: 'active',
    activation: 'armed',
    objective: '[long-run:' + CAMPAIGN_ID + '] behavioral proof',
    roundsStarted: 0,
    maxGoalRounds: 30,
  }
  const calls = { resumed: 0, paused: 0, completed: 0 }
  const logs = []
  const listeners = new Map()
  const skillDefs = []
  const guards = []

  const ctx = {
    logger: {
      warn: (...args) => logs.push(['warn', ...args].join(' ')),
      info: (...args) => logs.push(['info', ...args].join(' ')),
    },
    agents: { get() { return agent }, list() { return [] } },
    goals: {
      get(value) { return value === agent ? goal : undefined },
      resume(value, ref) {
        assert.equal(value, agent)
        assert.equal(ref.id, goal.id)
        goal.phase = 'active'
        goal.activation = 'armed'
        goal.revision += 1
        calls.resumed += 1
        return goal
      },
      pause(value, ref) {
        assert.equal(value, agent)
        assert.equal(ref.id, goal.id)
        goal.phase = 'paused'
        goal.activation = 'disarmed'
        goal.revision += 1
        calls.paused += 1
        return goal
      },
      complete(value, ref) {
        assert.equal(value, agent)
        assert.equal(ref.id, goal.id)
        goal.phase = 'complete'
        goal.activation = 'disarmed'
        goal.revision += 1
        calls.completed += 1
        return goal
      },
    },
    skills: { register(definition) { skillDefs.push(definition); return () => {} } },
    tools: { guard(fn) { guards.push(fn); return () => {} } },
    on(name, listener) { listeners.set(name, listener); return () => {} },
  }

  const disposePlugin = apply(ctx)
  const guardFn = guards[guards.length - 1]
  const postExecute = listeners.get('tools/post-execute')
  const preStep = listeners.get('agent/pre-step')
  const statePath = path.join(stateDir, CAMPAIGN_ID + '.json')

  const goalMessage = () => ({
    role: 'user',
    content: [{ type: 'text', text: 'goal round' }],
    source: { kind: 'goal', round: goal.roundsStarted + 1 },
  })

  return {
    workspace,
    statePath,
    ledgerPath,
    agent,
    goal,
    calls,
    logs,
    skillDefs,
    listeners,
    writeState(state) { writeFileSync(statePath, JSON.stringify(state)) },
    readState() { return JSON.parse(readFileSync(statePath, 'utf8')) },
    readLedger() { return JSON.parse(readFileSync(ledgerPath, 'utf8')) },
    async preflight() {
      const message = goalMessage()
      const decision = await preStep(
        { agent, messages: [message] },
        async () => ({ kind: 'enter', messages: [message] }),
      )
      const notice = decision.messages.find(item => item?.source?.kind === 'long-run-preflight')
      return { decision, text: notice ? notice.content[0].text : null }
    },
    guard(name, args) { return guardFn({ name, agent, arguments: args }) },
    async postExecute(name, args, isError = false) { return postExecute({ agent, name, arguments: args }, { isError }, async () => ({})) },
    dispose(options = {}) {
      disposePlugin()
      if (!options.keepWorkspace) rmSync(workspace, { recursive: true, force: true })
    },
  }
}
