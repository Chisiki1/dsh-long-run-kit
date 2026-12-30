import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

const { apply, reconcileSkills } = await import('./index.js')
const tests = []
const test = (id, name, fn) => tests.push({ id, name, fn })
const sha256 = text => crypto.createHash('sha256').update(text).digest('hex')

async function setup() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'dsh-distiller-test-'))
  const knowledgeRoot = path.join(root, 'knowledge')
  const skillsRoot = path.join(root, 'skills')
  mkdirSync(knowledgeRoot, { recursive: true })
  mkdirSync(skillsRoot, { recursive: true })
  process.env.DSH_KNOWLEDGE_ROOT = knowledgeRoot
  process.env.DSH_SKILLS_ROOT = skillsRoot
  let tools = []
  let guards = []
  let commands = []
  let projections = []
  let registeredSkills = []
  const handlers = new Map()
  const ctx = {
    tools: { register(tool) { tools.push(tool); return () => {} }, guard(fn) { guards.push(fn); return () => {} } },
    skills: {
      register(skill) { registeredSkills.push(skill); return () => {} },
      async list() { return registeredSkills.map(skill => ({ name: skill.name, description: skill.description, whenToUse: skill.whenToUse, source: 'runtime', path: undefined })) },
    },
    agents: { list() { return [] } },
    sessionProjections: { async register(definition) { projections.push(definition); return { dispose: async () => {} } } },
    commands: { register(command) { commands.push(command); return () => {} } },
    on(name, handler) { const list = handlers.get(name) ?? []; list.push(handler); handlers.set(name, list); return () => {} },
    logger: { warn() {} },
  }
  const dispose = await apply(ctx)
  const tool = tools.find(item => item.name === 'knowledge')
  const command = name => commands.find(item => item.name === name)
  const call = (args, agent) => tool.execute({ action: args.action, ...args }, { agent })
  const postExecute = async (execution, result = { isError: false, content: [] }) => {
    let value
    for (const handler of handlers.get('tools/post-execute') ?? []) {
      value = await handler(execution, result, async () => ({}))
    }
    return value
  }
  const preStep = async (agent, messages) => {
    let value
    for (const handler of handlers.get('agent/pre-step') ?? []) {
      value = await handler({ agent, messages }, async () => ({ kind: 'enter', messages: [] }))
    }
    return value
  }
  const turnStopping = (agent, turn) => {
    for (const handler of handlers.get('agent/turn-stopping') ?? []) handler({ agent, turn })
  }
  const ledger = () => JSON.parse(readFileSync(path.join(knowledgeRoot, 'ledger.json'), 'utf8'))
  const writeLedger = value => writeFileSync(path.join(knowledgeRoot, 'ledger.json'), JSON.stringify(value, null, 2))
  const skillFile = name => path.join(skillsRoot, name, 'SKILL.md')
  const cleanup = () => { try { dispose() } catch {} ; rmSync(root, { recursive: true, force: true }) }
  return { root, knowledgeRoot, skillsRoot, tool, commands, command, guards, projections, handlers, call, postExecute, preStep, turnStopping, ledger, writeLedger, skillFile, reconcile: () => reconcileSkills(ctx), cleanup }
}

test('KD-01', 'skill writes are restricted to configured skillsRoot/<name>/SKILL.md', async () => {
  const env = await setup()
  try {
    const outside = path.join(env.root, 'outside.md')
    writeFileSync(outside, '---\nname: outside\ndescription: "x"\n---\n\n# Outside\n\nbody\n')
    const ledger = env.ledger()
    ledger.skills.push({ name: 'outside', description: 'x', whenToUse: 'x', status: 'active', lifecycle: 'keep-using', source: outside, evidence: [] })
    env.writeLedger(ledger)
    await assert.rejects(() => env.call({ action: 'curate', name: 'outside', lifecycle: 'strengthen', append: 'changed', reason: 'test' }), /Cannot update skill without a writable skill file/)
    assert.match(readFileSync(outside, 'utf8'), /# Outside/)
  } finally { env.cleanup() }
})

test('KD-02', 'concurrent skill uses and reconciliation serialize without losing ledger updates', async () => {
  const env = await setup()
  try {
    const agent = { id: 'concurrent-agent', steer() {} }
    await Promise.all(Array.from({ length: 30 }, () => env.postExecute({ agent, name: 'skill', arguments: { name: 'knowledge-distiller' }, parent: undefined }, { isError: false, content: [] })))
    let entry = env.ledger().skills.find(skill => skill.name === 'knowledge-distiller')
    assert.equal(entry.useCount, 30)
    await Promise.all([env.reconcile(), env.reconcile(), env.reconcile()])
    entry = env.ledger().skills.find(skill => skill.name === 'knowledge-distiller')
    assert.equal(entry.useCount, 30)
  } finally { env.cleanup() }
})

test('KD-03', 'curate and distill roll back skill files when the ledger write fails', async () => {
  const env = await setup()
  const previousFailWrite = process.env.DSH_TEST_FAIL_LEDGER_WRITE
  try {
    await env.call({ action: 'distill', name: 'rollback-skill', description: 'Rollback fixture.', whenToUse: 'When testing rollback.', content: '# Rollback\n\nBody paragraph.', evidence: 'fixture' })
    const file = env.skillFile('rollback-skill')
    const before = readFileSync(file, 'utf8')
    const ledgerFile = path.join(env.knowledgeRoot, 'ledger.json')
    const ledgerBefore = readFileSync(ledgerFile, 'utf8')
    process.env.DSH_TEST_FAIL_LEDGER_WRITE = '1'
    let failed = false
    try { await env.call({ action: 'curate', name: 'rollback-skill', lifecycle: 'strengthen', append: 'should roll back', reason: 'rollback test' }) } catch { failed = true }
    assert.equal(failed, true)
    assert.equal(readFileSync(file, 'utf8'), before)
    assert.equal(readFileSync(ledgerFile, 'utf8'), ledgerBefore)
    const beforeDistill = readFileSync(file, 'utf8')
    failed = false
    try { await env.call({ action: 'distill', name: 'rollback-skill', description: 'Rollback fixture.', whenToUse: 'When testing rollback.', content: '# Rollback\n\nBody paragraph.', evidence: 'fixture again' }) } catch { failed = true }
    assert.equal(failed, true)
    assert.equal(readFileSync(file, 'utf8'), beforeDistill)
    assert.equal(readFileSync(ledgerFile, 'utf8'), ledgerBefore)
  } finally {
    if (previousFailWrite === undefined) delete process.env.DSH_TEST_FAIL_LEDGER_WRITE
    else process.env.DSH_TEST_FAIL_LEDGER_WRITE = previousFailWrite
    env.cleanup()
  }
})

test('KD-04', 'corrupt or future-version ledger fails closed without resetting history', async () => {
  const env = await setup()
  try {
    const ledgerFile = path.join(env.knowledgeRoot, 'ledger.json')
    const backup = readFileSync(ledgerFile, 'utf8')
    writeFileSync(ledgerFile, '{ not json')
    await assert.rejects(() => env.call({ action: 'distill', name: 'corrupt-probe', description: 'x', whenToUse: 'x', content: '# Corrupt\n\nbody', evidence: 'x' }), /corrupt|refusing/)
    assert.equal(readFileSync(ledgerFile, 'utf8'), '{ not json')
    writeFileSync(ledgerFile, JSON.stringify({ version: 99, skills: [] }))
    await assert.rejects(() => env.call({ action: 'distill', name: 'future-probe', description: 'x', whenToUse: 'x', content: '# Future\n\nbody', evidence: 'x' }), /invalid shape\/version|refusing/)
    assert.match(readFileSync(ledgerFile, 'utf8'), /"version":99/)
    writeFileSync(ledgerFile, backup)
  } finally { env.cleanup() }
})

test('KD-05', 'distill rejects unmanaged overwrite, heading loss and duplicate headings', async () => {
  const env = await setup()
  try {
    mkdirSync(path.dirname(env.skillFile('unmanaged')), { recursive: true })
    writeFileSync(env.skillFile('unmanaged'), '# Unmanaged\n\noriginal body\n')
    await assert.rejects(() => env.call({ action: 'distill', name: 'unmanaged' }), /Invalid knowledge action|distill requires/)
    await assert.rejects(() => env.call({ action: 'distill', name: 'unmanaged', description: 'x', whenToUse: 'x', content: '# Unmanaged\n\nnew body', evidence: 'x' }), /unmanaged skill file/)
    await env.call({ action: 'distill', name: 'managed-skill', description: 'Managed fixture.', whenToUse: 'When testing managed distill.', content: '# One\n\nparagraph\n\n## Two\n\nmore', evidence: 'fixture' })
    await assert.rejects(() => env.call({ action: 'distill', name: 'managed-skill', description: 'Managed fixture.', whenToUse: 'When testing managed distill.', content: '# One\n\nchanged only', evidence: 'fixture' }), /context-collapse risk/)
    await assert.rejects(() => env.call({ action: 'distill', name: 'managed-skill', description: 'Managed fixture.', whenToUse: 'When testing managed distill.', content: '# One\n\n# One\n\n## Two\n\nmore', evidence: 'fixture' }), /duplicate headings/)
    const entry = env.ledger().skills.find(skill => skill.name === 'managed-skill')
    assert.equal(entry.version, 1)
    assert.ok(entry.lastChangeHash)
  } finally { env.cleanup() }
})

test('KD-06', 'distill normalizes a legacy ledger entry without evidence before writing', async () => {
  const env = await setup()
  try {
    await env.call({ action: 'distill', name: 'legacy-entry', description: 'Legacy fixture.', whenToUse: 'When testing legacy entries.', content: '# Legacy\n\nbody', evidence: 'initial' })
    const ledger = env.ledger()
    const entry = ledger.skills.find(skill => skill.name === 'legacy-entry')
    delete entry.evidence
    env.writeLedger(ledger)
    await env.call({ action: 'distill', name: 'legacy-entry', description: 'Legacy fixture.', whenToUse: 'When testing legacy entries.', content: '# Legacy\n\nbody', evidence: 'second' })
    const evidence = env.ledger().skills.find(skill => skill.name === 'legacy-entry').evidence
    assert.ok(Array.isArray(evidence) && evidence.includes('second'))
  } finally { env.cleanup() }
})

test('KD-07', 'YAML scalar quoting prevents frontmatter injection', async () => {
  const env = await setup()
  try {
    await env.call({ action: 'distill', name: 'yaml-skill', description: 'line1\ninjected: yes', whenToUse: 'when: #quote', content: '# YAML\n\nbody', evidence: 'fixture' })
    const text = readFileSync(env.skillFile('yaml-skill'), 'utf8')
    assert.match(text, /^description: "line1\\ninjected: yes"$/m)
    assert.match(text, /^whenToUse: "when: #quote"$/m)
    assert.doesNotMatch(text, /^injected:/m)
  } finally { env.cleanup() }
})

test('KD-08', 'metadata lifecycle updates preserve sibling fields and inline metadata', async () => {
  const env = await setup()
  try {
    await env.call({ action: 'distill', name: 'metadata-skill', description: 'Metadata fixture.', whenToUse: 'When testing metadata.', content: '# Metadata\n\nbody', evidence: 'fixture' })
    const file = env.skillFile('metadata-skill')
    let text = readFileSync(file, 'utf8').replace('metadata:\n  lifecycle: keep-using', 'metadata:\n  lifecycle: keep-using\n  owner: fixture-owner\n  layer: reference')
    writeFileSync(file, text)
    await env.call({ action: 'curate', name: 'metadata-skill', lifecycle: 'strengthen', append: 'more', reason: 'metadata test' })
    text = readFileSync(file, 'utf8')
    assert.match(text, /owner: fixture-owner/)
    assert.match(text, /layer: reference/)
    assert.match(text, /lifecycle: strengthen/)
    writeFileSync(file, text.replace(/metadata:\n(?:  .*\n)+/, 'metadata: { owner: fixture-owner, lifecycle: strengthen }\n'))
    await env.call({ action: 'curate', name: 'metadata-skill', lifecycle: 'improve', append: 'even more', reason: 'inline metadata test' })
    text = readFileSync(file, 'utf8')
    assert.equal((text.match(/^metadata:/gm) ?? []).length, 1)
    assert.match(text, /owner: fixture-owner/)
    assert.match(text, /lifecycle: improve/)
  } finally { env.cleanup() }
})

test('KD-09', 'CRLF frontmatter is retired without duplicating frontmatter', async () => {
  const env = await setup()
  try {
    await env.call({ action: 'distill', name: 'crlf-skill', description: 'CRLF fixture.', whenToUse: 'When testing CRLF.', content: '# CRLF\n\nbody', evidence: 'fixture' })
    const file = env.skillFile('crlf-skill')
    writeFileSync(file, readFileSync(file, 'utf8').replace(/\n/g, '\r\n'))
    await env.call({ action: 'curate', name: 'crlf-skill', lifecycle: 'retire', reason: 'CRLF test', reasonCode: 'obsolete', evidence: 'fixture' })
    const text = readFileSync(file, 'utf8')
    assert.equal((text.match(/^---\s*$/gm) ?? []).length, 2)
    assert.match(text, /disable-model-invocation: true/)
    assert.match(text, /# CRLF/)
  } finally { env.cleanup() }
})

test('KD-10', 'second retire is rejected as a no-op instead of recording a fake change', async () => {
  const env = await setup()
  try {
    await env.call({ action: 'distill', name: 'retire-twice', description: 'Retire fixture.', whenToUse: 'When testing retire twice.', content: '# Retire\n\nbody', evidence: 'fixture' })
    await env.call({ action: 'curate', name: 'retire-twice', lifecycle: 'retire', reason: 'first', reasonCode: 'obsolete', evidence: 'fixture' })
    const version = env.ledger().skills.find(skill => skill.name === 'retire-twice').version
    await assert.rejects(() => env.call({ action: 'curate', name: 'retire-twice', lifecycle: 'retire', reason: 'second', reasonCode: 'obsolete', evidence: 'fixture' }), /Retire did not change/)
    assert.equal(env.ledger().skills.find(skill => skill.name === 'retire-twice').version, version)
  } finally { env.cleanup() }
})

test('KD-11', 'reactivating a retired skill clears disabled flags and retirement metadata', async () => {
  const env = await setup()
  try {
    await env.call({ action: 'distill', name: 'reactivate-skill', description: 'Reactivate fixture.', whenToUse: 'When testing reactivation.', content: '# Reactivate\n\nbody', evidence: 'fixture' })
    await env.call({ action: 'curate', name: 'reactivate-skill', lifecycle: 'retire', reason: 'retire', reasonCode: 'obsolete', evidence: 'fixture' })
    await env.call({ action: 'curate', name: 'reactivate-skill', lifecycle: 'strengthen', append: 'reactivated note', reason: 'reactivate' })
    const text = readFileSync(env.skillFile('reactivate-skill'), 'utf8')
    assert.doesNotMatch(text, /disable-model-invocation: true/)
    assert.doesNotMatch(text, /user-invocable: false/)
    const entry = env.ledger().skills.find(skill => skill.name === 'reactivate-skill')
    assert.equal(entry.status, 'active')
    assert.equal(entry.retiredAt, undefined)
    assert.equal(entry.retirementReview, undefined)
    assert.equal(entry.supersededBy, undefined)
  } finally { env.cleanup() }
})

test('KD-12', 'distill revival clears retirement markers and missing-review warnings', async () => {
  const env = await setup()
  try {
    await env.call({ action: 'distill', name: 'revive-skill', description: 'Revive fixture.', whenToUse: 'When testing revive.', content: '# Revive\n\nbody', evidence: 'fixture' })
    await env.call({ action: 'curate', name: 'revive-skill', lifecycle: 'retire', reason: 'retire', reasonCode: 'obsolete', evidence: 'fixture' })
    const ledger = env.ledger(); const entry = ledger.skills.find(skill => skill.name === 'revive-skill'); entry.retirementReviewMissing = true; entry.retirementReviewIssue = 'legacy'; env.writeLedger(ledger)
    await env.call({ action: 'distill', name: 'revive-skill', description: 'Revive fixture.', whenToUse: 'When testing revive.', content: '# Revive\n\nbody', evidence: 'revived' })
    const after = env.ledger().skills.find(skill => skill.name === 'revive-skill')
    assert.equal(after.status, 'active')
    assert.equal(after.retiredAt, undefined)
    assert.equal(after.retirementReview, undefined)
    assert.equal(after.retirementReviewMissing, undefined)
  } finally { env.cleanup() }
})

test('KD-13', 'consolidate validates targets, merges content/evidence, and retire validates supersededBy', async () => {
  const env = await setup()
  try {
    await env.call({ action: 'distill', name: 'target-skill', description: 'Target fixture.', whenToUse: 'When testing consolidation targets.', content: '# Target\n\ntarget body', evidence: 'target evidence' })
    await env.call({ action: 'distill', name: 'retired-target', description: 'Retired target fixture.', whenToUse: 'When testing inactive consolidation targets.', content: '# Retired target\n\nretired body', evidence: 'retired target' })
    await env.call({ action: 'curate', name: 'retired-target', lifecycle: 'retire', reason: 'retire target fixture', reasonCode: 'obsolete', evidence: 'retired target' })
    await env.call({ action: 'distill', name: 'source-skill', description: 'Source fixture.', whenToUse: 'When testing consolidation sources.', content: '# Source\n\nsource body', evidence: 'source evidence' })
    await assert.rejects(() => env.call({ action: 'curate', name: 'source-skill', lifecycle: 'consolidate', supersededBy: 'source-skill', reason: 'self', reasonCode: 'duplicate', evidence: 'x' }), /must differ/)
    await assert.rejects(() => env.call({ action: 'curate', name: 'source-skill', lifecycle: 'consolidate', supersededBy: 'missing-target', reason: 'unknown', reasonCode: 'duplicate', evidence: 'x' }), /Unknown superseding skill/)
    await assert.rejects(() => env.call({ action: 'curate', name: 'source-skill', lifecycle: 'consolidate', supersededBy: 'retired-target', reason: 'inactive', reasonCode: 'duplicate', evidence: 'x' }), /must be active/)
    await assert.rejects(() => env.call({ action: 'curate', name: 'source-skill', lifecycle: 'consolidate', supersededBy: 'target-skill', reason: 'no code', evidence: 'x' }), /requires reasonCode/)
    await env.call({ action: 'curate', name: 'source-skill', lifecycle: 'consolidate', supersededBy: 'target-skill', reason: 'merge', reasonCode: 'duplicate', evidence: 'merged evidence' })
    const targetText = readFileSync(env.skillFile('target-skill'), 'utf8')
    assert.match(targetText, /Consolidated from source-skill/)
    assert.match(targetText, /source body/)
    const targetEntry = env.ledger().skills.find(skill => skill.name === 'target-skill')
    assert.ok(targetEntry.evidence.includes('source evidence'))
    await assert.rejects(() => env.call({ action: 'curate', name: 'target-skill', lifecycle: 'retire', supersededBy: 'target-skill', reason: 'x', reasonCode: 'replaced', evidence: 'x' }), /must differ/)
    await assert.rejects(() => env.call({ action: 'curate', name: 'target-skill', lifecycle: 'retire', supersededBy: 'missing', reason: 'x', reasonCode: 'replaced', evidence: 'x' }), /Unknown superseding skill/)
  } finally { env.cleanup() }
})

test('KD-14', 'retire and consolidate reject content/metadata updates', async () => {
  const env = await setup()
  try {
    await env.call({ action: 'distill', name: 'reject-updates', description: 'Fixture.', whenToUse: 'When testing rejection.', content: '# Reject\n\nbody', evidence: 'fixture' })
    for (const extra of [{ content: '# X' }, { append: 'x' }, { description: 'x' }, { whenToUse: 'x' }]) {
      await assert.rejects(() => env.call({ action: 'curate', name: 'reject-updates', lifecycle: 'retire', reason: 'x', reasonCode: 'obsolete', evidence: 'x', ...extra }), /does not accept content/)
    }
  } finally { env.cleanup() }
})

test('KD-15', 'content replacement cannot drop non-heading paragraphs and content+append is rejected', async () => {
  const env = await setup()
  try {
    await env.call({ action: 'distill', name: 'paragraph-skill', description: 'Paragraph fixture.', whenToUse: 'When testing paragraphs.', content: '# Heading\n\nkeep this paragraph\n\nsecond paragraph', evidence: 'fixture' })
    await assert.rejects(() => env.call({ action: 'curate', name: 'paragraph-skill', lifecycle: 'strengthen', content: '# Heading\n\nsecond paragraph', reason: 'drop paragraph' }), /non-heading paragraphs/)
    await assert.rejects(() => env.call({ action: 'curate', name: 'paragraph-skill', lifecycle: 'strengthen', content: '# Heading\n\nkeep this paragraph\n\nsecond paragraph', append: 'more', reason: 'both' }), /mutually exclusive/)
  } finally { env.cleanup() }
})

test('KD-16', 'no-op organize and keep-using do not advance verification', async () => {
  const env = await setup()
  try {
    await env.call({ action: 'distill', name: 'noop-skill', description: 'No-op fixture.', whenToUse: 'When testing no-ops.', content: '# Noop\n\nbody', evidence: 'fixture' })
    const before = env.ledger().skills.find(skill => skill.name === 'noop-skill').lastVerifiedAt
    await assert.rejects(() => env.call({ action: 'curate', name: 'noop-skill', lifecycle: 'organize', reason: 'no changes' }), /requires content/)
    await assert.rejects(() => env.call({ action: 'curate', name: 'noop-skill', lifecycle: 'keep-using', reason: 'no changes' }), /requires content/)
    assert.equal(env.ledger().skills.find(skill => skill.name === 'noop-skill').lastVerifiedAt, before)
  } finally { env.cleanup() }
})

test('KD-17', 'invalid freshness dates and incomplete research are rejected', async () => {
  const env = await setup()
  try {
    await env.call({ action: 'distill', name: 'research-skill', description: 'Research fixture.', whenToUse: 'When testing research.', content: '# Research\n\nbody', evidence: 'fixture' })
    let result = await env.command('knowledge-freshness').handler({ rawInput: JSON.stringify({ name: 'research-skill', checkedAt: 'not-a-date', sources: ['https://example.test'] }) })
    assert.equal(result.kind, 'error')
    result = await env.command('knowledge-freshness').handler({ rawInput: JSON.stringify({ name: 'research-skill', checkedAt: '2099-01-01', sources: ['https://example.test'] }) })
    assert.equal(result.kind, 'error')
    result = await env.command('knowledge-research').handler({ rawInput: JSON.stringify({ name: 'research-skill', queries: [], sources: ['https://example.test'], findings: ['f'], applicability: 'x', decision: 'resolve' }) })
    assert.equal(result.kind, 'error')
    assert.match(result.text, /queries, sources and findings/)
    result = await env.command('knowledge-research').handler({ rawInput: JSON.stringify({ name: 'research-skill', queries: ['q'], sources: ['https://example.test'], findings: ['f'], applicability: '', decision: 'resolve' }) })
    assert.equal(result.kind, 'error')
    assert.match(result.text, /applicability/)
  } finally { env.cleanup() }
})

test('KD-18', 'retirement candidates include eval-harmful and freshness.outdated', async () => {
  const env = await setup()
  try {
    await env.call({ action: 'distill', name: 'eval-harmful-skill', description: 'Eval fixture.', whenToUse: 'When testing eval candidates.', content: '# Eval\n\nbody', evidence: 'fixture' })
    const ledger = env.ledger()
    const entry = ledger.skills.find(skill => skill.name === 'eval-harmful-skill')
    entry.evals = [{ suite: 'with-skill', heldOut: true, passed: false, score: 0 }, { suite: 'without-skill', heldOut: true, passed: true, score: 1 }]
    entry.freshness = { checkedAt: new Date().toISOString(), sources: ['https://example.test'], outdated: ['old API'] }
    env.writeLedger(ledger)
    const snapshot = JSON.parse((await env.command('knowledge-status').handler({})).text)
    const candidates = snapshot.skills.find(skill => skill.name === 'eval-harmful-skill').retirementCandidates ?? snapshot.skills.find(skill => skill.name === 'eval-harmful-skill').retirementCandidates
    assert.ok(candidates.some(item => item.code === 'eval-harmful'))
    assert.ok(candidates.some(item => item.code === 'obsolete'))
  } finally { env.cleanup() }
})

test('KD-19', 'reconcile refreshes catalog metadata and detects disk hash drift', async () => {
  const env = await setup()
  try {
    await env.call({ action: 'distill', name: 'drift-skill', description: 'Old description.', whenToUse: 'Old trigger.', content: '# Drift\n\nbody', evidence: 'fixture' })
    const file = env.skillFile('drift-skill')
    writeFileSync(file, readFileSync(file, 'utf8') + '\nexternal edit\n')
    await env.reconcile()
    const entry = env.ledger().skills.find(skill => skill.name === 'drift-skill')
    assert.ok(entry.hashDrift)
    assert.notEqual(entry.hashDrift.expected, entry.hashDrift.actual)
  } finally { env.cleanup() }
})

test('KD-20', 'reconcile marks legacy retired entries as missing review instead of fabricating one', async () => {
  const env = await setup()
  try {
    await env.call({ action: 'distill', name: 'legacy-retired', description: 'Legacy retired.', whenToUse: 'When testing legacy retirement.', content: '# Legacy\n\nbody', evidence: 'fixture' })
    const ledger = env.ledger(); const entry = ledger.skills.find(skill => skill.name === 'legacy-retired'); entry.status = 'retired'; entry.lifecycle = 'retire'; delete entry.retirementReview; env.writeLedger(ledger)
    await env.reconcile()
    const after = env.ledger().skills.find(skill => skill.name === 'legacy-retired')
    assert.equal(after.retirementReview, undefined)
    assert.equal(after.retirementReviewMissing, true)
  } finally { env.cleanup() }
})

test('KD-21', 'manual captures enter the pending candidate gate and three captures trigger a decision', async () => {
  const env = await setup()
  try {
    const agent = { id: 'capture-agent', steered: [], steer(message) { this.steered.push(message) } }
    for (let i = 0; i < 3; i++) {
      await env.call({ action: 'capture', kind: 'insight', trigger: 'manual trigger ' + i, content: 'manual content ' + i, evidence: 'manual evidence ' + i }, agent)
    }
    env.turnStopping(agent, 1)
    assert.equal(agent.steered.length, 1)
    assert.match(agent.steered[0].content[0].text, /3 new candidate\(s\) were auto-captured/)
  } finally { env.cleanup() }
})

test('KD-22', 'failed steer preserves pending candidates for retry', async () => {
  const env = await setup()
  try {
    const agent = { id: 'steer-fail-agent', steered: [], fail: true, steer(message) { if (this.fail) { this.fail = false; throw new Error('steer failed') } this.steered.push(message) } }
    for (let i = 0; i < 3; i++) await env.call({ action: 'capture', kind: 'insight', trigger: 'retry trigger ' + i, content: 'retry content ' + i, evidence: 'retry evidence ' + i }, agent)
    env.turnStopping(agent, 1)
    assert.equal(agent.steered.length, 0)
    env.turnStopping(agent, 1)
    assert.equal(agent.steered.length, 1)
  } finally { env.cleanup() }
})

test('KD-23', 'inbox append failure preserves retry for automatic failure and user correction captures', async () => {
  const env = await setup()
  try {
    const agent = { id: 'retry-agent', steered: [], steer(message) { this.steered.push(message) } }
    const goodRoot = process.env.DSH_KNOWLEDGE_ROOT
    const badRoot = path.join(env.root, 'not-a-directory')
    writeFileSync(badRoot, 'file')
    process.env.DSH_KNOWLEDGE_ROOT = badRoot
    const execution = { agent, name: 'read', arguments: { path: 'missing-1.txt' }, parent: undefined }
    const failure = { isError: true, error: { message: 'file not found' }, content: [] }
    await env.postExecute(execution, failure)
    process.env.DSH_KNOWLEDGE_ROOT = goodRoot
    await env.postExecute(execution, failure)
    const inbox = readFileSync(path.join(goodRoot, 'inbox.jsonl'), 'utf8').split(/\r?\n/).filter(Boolean)
    assert.equal(inbox.length, 1)
    process.env.DSH_KNOWLEDGE_ROOT = badRoot
    const message = { id: 'correction-1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '違う、そうじゃない' }] }
    await env.preStep(agent, [message])
    process.env.DSH_KNOWLEDGE_ROOT = goodRoot
    await env.preStep(agent, [message])
    const inbox2 = readFileSync(path.join(goodRoot, 'inbox.jsonl'), 'utf8').split(/\r?\n/).filter(Boolean)
    assert.equal(inbox2.length, 2)
  } finally { env.cleanup() }
})

test('KD-24', 'success clears only the matching execution signature, preserving other repeated-failure blocks', async () => {
  const env = await setup()
  try {
    const agent = { id: 'sig-agent', steer() {} }
    const failA = { agent, name: 'read', arguments: { path: 'a.txt' }, parent: undefined }
    const failB = { agent, name: 'read', arguments: { path: 'b.txt' }, parent: undefined }
    const failure = { isError: true, error: { message: 'file not found' }, content: [] }
    await env.postExecute(failA, failure)
    await env.postExecute(failA, failure)
    await env.postExecute(failB, failure)
    await env.postExecute(failB, failure)
    assert.ok(env.guards[0](failA)?.info?.code === 'REPEATED_FAILED_CALL' || env.guards[0](failA)?.info?.code === 'REPEATED_FAILED_CALL')
    await env.postExecute(failA, { isError: false, content: [] })
    assert.equal(env.guards[0](failA), undefined)
    assert.equal(env.guards[0](failB)?.info?.code, 'REPEATED_FAILED_CALL')
  } finally { env.cleanup() }
})

test('KD-25', 'client refresh retains previous skills on error and reloads on projection changes', async () => {
  const source = readFileSync(new URL('./client.js', import.meta.url), 'utf8')
  assert.match(source, /setLedgerState\(previous => \(\{ status: 'error', skills: previous\.skills \?\? \[\], message: String\(error\) \}\)\)/)
  assert.match(source, /\[refresh, state\]/)
})

test('KD-26', 'LifecycleBadge renders retired styling for retired and consolidate status without TDZ error', async () => {
  const source = readFileSync(new URL('./client.js', import.meta.url), 'utf8')
  const match = source.match(/function LifecycleBadge\([^)]*\) \{[\s\S]*?\n    \}/)
  assert.ok(match, 'LifecycleBadge not found')
  const h = (type, props, ...children) => ({ type, props, children })
  const t = key => key
  const fn = new Function('h', 't', `${match[0]}; return LifecycleBadge`)
  const LifecycleBadge = fn(h, t)
  const active = LifecycleBadge({ lifecycle: 'keep-using', retired: false, t })
  const retired = LifecycleBadge({ lifecycle: 'consolidate', retired: true, t })
  assert.notEqual(active.props.style.color, retired.props.style.color)
})

test('P2-13', 'lifecycle routes duplicates through consolidate, summarize, and evidence-backed retirement', async () => {
  const env = await setup()
  try {
    await env.call({ action: 'distill', name: 'life-a', description: 'Lifecycle duplicate fixture.', whenToUse: 'When testing lifecycle routing.', content: '# Life A\n\nparagraph A\n\nsecond paragraph', evidence: 'fixture' })
    await assert.rejects(() => env.call({ action: 'distill', name: 'life-b', description: 'Lifecycle duplicate fixture.', whenToUse: 'When testing lifecycle routing.', content: '# Life B\n\nbody', evidence: 'fixture' }), /Admission gate/)
    await env.call({ action: 'distill', name: 'life-target', description: 'Lifecycle target fixture.', whenToUse: 'When testing consolidation targets.', content: '# Life target\n\ntarget body', evidence: 'target' })
    await env.call({ action: 'curate', name: 'life-a', lifecycle: 'consolidate', supersededBy: 'life-target', reason: 'merge duplicate', reasonCode: 'duplicate', evidence: 'merged fixture' })
    assert.match(readFileSync(env.skillFile('life-target'), 'utf8'), /Consolidated from life-a/)
    await env.call({ action: 'distill', name: 'life-summary', description: 'Lifecycle summary fixture.', whenToUse: 'When testing summarize.', content: '# Summary\n\nlong body\n\nsecond paragraph', evidence: 'fixture' })
    await env.call({ action: 'curate', name: 'life-summary', lifecycle: 'organize', content: '# Summary\n\nshort summary', reason: 'summarize duplicate detail' })
    assert.match(readFileSync(env.skillFile('life-summary'), 'utf8'), /short summary/)
    await env.call({ action: 'curate', name: 'life-summary', lifecycle: 'retire', reason: 'archive obsolete summary', reasonCode: 'obsolete', evidence: 'archive fixture' })
    assert.match(readFileSync(env.skillFile('life-summary'), 'utf8'), /disable-model-invocation: true/)
  } finally { env.cleanup() }
})

test('P2-14', 'main-layer skills reject operational incident prose at write time and route it to references', async () => {
  const env = await setup()
  try {
    const dir = path.join(env.skillsRoot, 'main-layer-skill')
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: main-layer-skill\ndescription: "Main layer fixture."\nwhenToUse: "When testing main-layer routing."\nmetadata:\n  lifecycle: keep-using\n  layer: main\n---\n\n# Main layer\n\nCross-incident invariant.\n')
    const ledger = env.ledger()
    ledger.skills.push({ name: 'main-layer-skill', description: 'Main layer fixture.', whenToUse: 'When testing main-layer routing.', status: 'active', lifecycle: 'keep-using', managed: true, evidence: [], version: 1 })
    env.writeLedger(ledger)
    await assert.rejects(() => env.call({ action: 'curate', name: 'main-layer-skill', lifecycle: 'strengthen', append: 'Evidence: Round 44 failed validation/test.mjs:42', reason: 'incident detail' }), /ROUTE_TO_REFERENCE/)
    await env.call({ action: 'curate', name: 'main-layer-skill', lifecycle: 'strengthen', append: 'Keep one canonical state machine for every transition.', reason: 'cross-incident invariant' })
    assert.match(readFileSync(path.join(dir, 'SKILL.md'), 'utf8'), /canonical state machine/)
  } finally { env.cleanup() }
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
else console.log('knowledge-distiller tests OK (' + selected.length + ' tests)')
