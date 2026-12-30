import { createHash, randomUUID } from 'node:crypto'
import { access, mkdir, readFile, writeFile, appendFile, rename, unlink, open } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const inject = ['tools', 'skills', 'sessionProjections', 'agents', 'commands']

const LIFECYCLE_ACTIONS = [
  'keep-using',
  'improve',
  'strengthen',
  'consolidate',
  'organize',
  'retire',
]

const RETIREMENT_REASON_CODES = ['duplicate', 'replaced', 'obsolete', 'incorrect', 'harmful', 'eval-harmful', 'value-below-cost']

const CAPTURE_KINDS = [
  'insight',
  'blocker',
  'success',
  'outdated-method',
]

const KNOWLEDGE_ACTIONS = ['capture', 'distill', 'curate']
let ledgerMutationQueue = Promise.resolve()
async function acquireLedgerFileLock() {
  const lockPath = path.join(knowledgeRoot(), 'ledger.lock')
  await mkdir(path.dirname(lockPath), { recursive: true })
  const deadline = Date.now() + 10000
  while (true) {
    try {
      const handle = await open(lockPath, 'wx')
      await handle.writeFile(JSON.stringify({ pid: process.pid, at: new Date().toISOString() }))
      return async () => { try { await handle.close() } catch {} ; try { await unlink(lockPath) } catch {} }
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error
      if (Date.now() > deadline) throw new Error('ledger lock timeout: ' + lockPath)
      await new Promise(resolve => setTimeout(resolve, 25))
    }
  }
}
function withLedgerLock(fn) {
  const run = ledgerMutationQueue.then(async () => {
    const release = await acquireLedgerFileLock()
    try { return await fn() } finally { await release() }
  }, async () => {
    const release = await acquireLedgerFileLock()
    try { return await fn() } finally { await release() }
  })
  ledgerMutationQueue = run.catch(() => {})
  return run
}
const FAILURE_THRESHOLD = 2
const FAILURE_TTL_MS = 30 * 60 * 1000
const MAX_TEXT_CHARS = 600

const failureState = new WeakMap()
const capturedFailures = new WeakMap()
const capturedUserMessages = new WeakMap()
const pendingCandidates = new WeakMap()
const lastUsedSkill = new WeakMap()
const turnActivity = new WeakMap()
const handledTurns = new WeakMap()
let lastKnowledgeAgent

const projectionStateSchema = {
  parse(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('Invalid knowledgeDistiller projection state')
    }
    for (const key of ['errors', 'corrections', 'knowledgeActions']) {
      if (!Number.isFinite(value[key]) || value[key] < 0) {
        throw new Error('Invalid knowledgeDistiller projection state')
      }
    }
    if (!Array.isArray(value.skills)) throw new Error('Invalid knowledgeDistiller projection state')
    for (const skill of value.skills) {
      if (
        skill === null
        || typeof skill !== 'object'
        || typeof skill.name !== 'string'
        || typeof skill.lifecycle !== 'string'
        || typeof skill.status !== 'string'
      ) {
        throw new Error('Invalid knowledgeDistiller projection state')
      }
    }
    if (value.pending === null || typeof value.pending !== 'object' || Array.isArray(value.pending)) {
      throw new Error('Invalid knowledgeDistiller projection state')
    }
    return value
  },
}

function dshHome() {
  return process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh')
}

function knowledgeRoot() {
  return process.env.DSH_KNOWLEDGE_ROOT ?? path.join(dshHome(), 'knowledge')
}

function skillsRoot() {
  return process.env.DSH_SKILLS_ROOT ?? path.join(dshHome(), 'skills')
}

function inboxPath() {
  return path.join(knowledgeRoot(), 'inbox.jsonl')
}

function ledgerPath() {
  return path.join(knowledgeRoot(), 'ledger.json')
}

function skillPath(name) {
  return path.join(skillsRoot(), name, 'SKILL.md')
}

function isSkillName(name) {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)
}

async function ensureKnowledgeRoot() {
  await mkdir(knowledgeRoot(), { recursive: true })
}

async function ensureSkillDir(name) {
  await mkdir(path.join(skillsRoot(), name), { recursive: true })
}

async function readLedger() {
  await ensureKnowledgeRoot()
  let text
  try { text = await readFile(ledgerPath(), 'utf8') }
  catch (error) { if (error?.code === 'ENOENT') return { version: 1, skills: [] }; throw new Error('knowledge ledger unreadable; refusing to reset: ' + String(error?.message ?? error)) }
  let value
  try { value = JSON.parse(text) } catch { throw new Error('knowledge ledger is corrupt; refusing to reset. Restore a backup before retrying.') }
  if (value?.version !== 1 || !Array.isArray(value.skills)) throw new Error('knowledge ledger has invalid shape/version; refusing to reset')
  return value
}

async function writeLedger(ledger) {
  // Test-only fault injection used by the rollback tests. It lets them fail the
  // ledger write on every platform (and under root) without relying on chmod
  // semantics. Never set this in normal use.
  if (process.env.DSH_TEST_FAIL_LEDGER_WRITE === '1') throw new Error('injected ledger write failure (DSH_TEST_FAIL_LEDGER_WRITE=1)')
  await ensureKnowledgeRoot()
  const target = ledgerPath()
  const temp = target + '.tmp-' + process.pid + '-' + Date.now() + '-' + Math.random().toString(16).slice(2)
  await writeFile(temp, `${JSON.stringify(ledger, null, 2)}\n`, 'utf8')
  try { await rename(temp, target) } catch (error) { try { await unlink(temp) } catch {} ; throw error }
}

async function appendInbox(record) {
  await ensureKnowledgeRoot()
  await appendFile(inboxPath(), `${JSON.stringify(record)}\n`, 'utf8')
}

function yamlScalar(value) {
  return JSON.stringify(String(value ?? ''))
}

async function writeSkillFile(input, lifecycle) {
  await ensureSkillDir(input.name)
  const frontmatter = [
    '---',
    `name: ${input.name}`,
    `description: ${yamlScalar(input.description)}`,
    `whenToUse: ${yamlScalar(input.whenToUse)}`,
    'metadata:',
    `  lifecycle: ${lifecycle}`,
    '---',
    '',
  ].join('\n')
  await writeFile(skillPath(input.name), `${frontmatter}${input.content.trim()}\n`, 'utf8')
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex')
}

async function fileExists(file) {
  try { await access(file); return true } catch { return false }
}

function isWritableSkillFile(file) {
  const root = path.resolve(skillsRoot())
  const resolved = path.resolve(String(file))
  return resolved === root || resolved.startsWith(root + path.sep)
}

function isImmutableSkillPath(file) {
  return String(file).toLowerCase().includes('app.asar') || !isWritableSkillFile(file)
}

async function resolveSkillFile(entry) {
  const userFile = skillPath(entry.name)
  if (await fileExists(userFile) && isWritableSkillFile(userFile)) return userFile
  return undefined
}

function setFrontmatterField(lines, key, value) {
  const prefix = new RegExp('^' + key + ':')
  const index = lines.findIndex(line => prefix.test(line))
  if (index >= 0) lines[index] = key + ': ' + yamlScalar(value)
  else lines.push(key + ': ' + yamlScalar(value))
}

function setMetadataLifecycle(lines, lifecycle) {
  const inline = lines.findIndex(line => /^metadata:\s*\{.*\}\s*$/.test(line))
  if (inline >= 0) {
    const inner = lines[inline].replace(/^metadata:\s*\{/, '').replace(/\}\s*$/, '')
    const pairs = inner.split(',').map(part => part.trim()).filter(Boolean)
    const map = new Map()
    for (const pair of pairs) {
      const at = pair.indexOf(':')
      if (at > 0) map.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim())
    }
    map.set('lifecycle', lifecycle)
    lines[inline] = 'metadata: { ' + [...map.entries()].map(([key, value]) => `${key}: ${value}`).join(', ') + ' }'
    return lines
  }
  let index = lines.findIndex(line => /^metadata:\s*$/.test(line) || /^metadata:\s*\{\}\s*$/.test(line))
  if (index < 0) { lines.push('metadata:', '  lifecycle: ' + lifecycle); return lines }
  if (/^metadata:\s*\{\}\s*$/.test(lines[index])) lines[index] = 'metadata:'
  let end = index + 1
  while (end < lines.length && /^\s+/.test(lines[end])) end++
  let found = false
  for (let i = index + 1; i < end; i++) if (/^\s+lifecycle:/.test(lines[i])) { lines[i] = '  lifecycle: ' + lifecycle; found = true }
  if (!found) lines.splice(end, 0, '  lifecycle: ' + lifecycle)
  return lines
}

function headingTexts(text) {
  return (String(text).match(/^#{1,6}\s+.+$/gm) ?? []).map(line => line.trim())
}

function duplicateHeadingTexts(text) {
  const seen = new Set()
  const duplicates = new Set()
  for (const heading of headingTexts(text)) {
    if (seen.has(heading)) duplicates.add(heading)
    seen.add(heading)
  }
  return [...duplicates]
}

function skillLayerFromText(text) {
  const block = String(text ?? '').match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!block) return undefined
  const inline = block[1].match(/^metadata:\s*\{([^}]*)\}\s*$/m)
  if (inline) {
    const match = inline[1].match(/(?:^|,)\s*layer:\s*([a-z-]+)/i)
    return match ? match[1].toLowerCase() : undefined
  }
  const layer = block[1].match(/^\s+layer:\s*([a-z-]+)\s*$/mi)
  return layer ? layer[1].toLowerCase() : undefined
}

function writeTimeRoutingProblem(text, args, action) {
  if (skillLayerFromText(text) !== 'main') return undefined
  const candidate = args.append ?? args.content
  if (typeof candidate !== 'string' || candidate.trim().length === 0) return undefined
  const operational = /(^|\n)\s*(Evidence:|Incident:|Round\s+\d+)|test\.mjs:\d+|validation\/[a-z0-9-]+\.txt/i.test(candidate)
  if (operational || candidate.length > 3000) {
    return `ROUTE_TO_REFERENCE: ${action} cannot append operational/incident detail or oversized prose to a main-layer skill. Put the detail in an on-demand reference and keep only the cross-incident invariant in main.`
  }
  return undefined
}

async function updateSkillFile(file, updates) {
  const before = await readFile(file, 'utf8')
  const beforeHash = sha256(before)
  const match = before.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  if (!match) throw new Error('Skill file has no frontmatter: ' + file)
  let lines = match[1].split(/\r?\n/)
  if (updates.description !== undefined) setFrontmatterField(lines, 'description', updates.description)
  if (updates.whenToUse !== undefined) setFrontmatterField(lines, 'whenToUse', updates.whenToUse)
  if (updates.lifecycle !== undefined) lines = setMetadataLifecycle(lines, updates.lifecycle)
  if (updates.lifecycle !== undefined && !['retire', 'consolidate'].includes(updates.lifecycle)) {
    lines = lines.filter(line => !/^disable-model-invocation:/.test(line) && !/^user-invocable:/.test(line))
  }
  const baseBody = updates.content !== undefined ? updates.content.trim() : match[2].trim()
  const body = updates.append !== undefined ? (baseBody.length > 0 ? baseBody + '\n\n' + updates.append.trim() : updates.append.trim()) : baseBody
  const next = '---\n' + lines.join('\n') + '\n---\n\n' + body + '\n'
  if (next === before) return { file, beforeHash, afterHash: beforeHash, changed: false }
  await writeFile(file, next, 'utf8')
  const after = await readFile(file, 'utf8')
  return { file, beforeHash, afterHash: sha256(after), changed: true }
}

async function retireSkillFile(file, name) {
  let text = await readFile(file, 'utf8')
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/)
  if (match) {
    let lines = match[1].split(/\r?\n/)
      .filter(line => !/^disable-model-invocation:/.test(line))
      .filter(line => !/^user-invocable:/.test(line))
    lines = setMetadataLifecycle(lines, 'retire')
    lines.push('disable-model-invocation: true', 'user-invocable: false')
    text = '---\n' + lines.join('\n') + '\n---\n' + match[2]
  } else {
    text = '---\nname: ' + name + '\ndescription: retired\ndisable-model-invocation: true\nuser-invocable: false\nmetadata:\n  lifecycle: retire\n---\n\n' + text
  }
  await writeFile(file, text, 'utf8')
}

function textBlock(text) {
  return [{ type: 'text', text }]
}

function noticeMessage(text, summary) {
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: {
      kind: 'knowledge-distiller',
      form: 'notice',
      summary,
    },
  }
}

function knowledgeDecisionMessage(records) {
  const lines = records.slice(0, 5).map(record => {
    const trigger = String(record.trigger ?? '').replace(/\s+/g, ' ').slice(0, 100)
    const content = String(record.content ?? '').replace(/\s+/g, ' ').slice(0, 160)
    const related = record.relatedSkill ? ` [after skill: ${record.relatedSkill}]` : ''
    return `- [${record.kind}]${related} ${trigger} — ${content}`
  })
  if (records.length > 5) lines.push(`- ...and ${records.length - 5} more candidate(s) in the inbox`)
  const text = [
    `Knowledge distiller: ${records.length} new candidate(s) were auto-captured this turn.`,
    ...lines,
    'Decide: distill a new skill, improve/strengthen/consolidate/organize/retire an existing skill, or keep the candidates pending. Use the knowledge tool for the chosen action. A single weak or one-off candidate should stay pending. The six-verb lifecycle is 使用 / 改良 / 強化 / 統合 / 整理 / 退役.',
  ].join('\n')
  return noticeMessage(text, `${records.length} knowledge candidate${records.length === 1 ? '' : 's'}`)
}

function objectParameters(properties) {
  const required = Object.entries(properties)
    .filter(([, property]) => property.required === true)
    .map(([name]) => name)
  const schemaProperties = Object.fromEntries(
    Object.entries(properties).map(([name, property]) => {
      const { required: _required, ...schema } = property
      return [name, schema]
    }),
  )
  return {
    type: 'object',
    properties: schemaProperties,
    ...(required.length > 0 ? { required } : {}),
  }
}

function requireArgs(args, fields, action) {
  const missing = fields.filter(field => typeof args[field] !== 'string' || args[field].trim() === '')
  if (missing.length > 0) throw new Error(`${action} requires: ${missing.join(', ')}`)
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
}

function signatureOf(execution) {
  return `${execution.name}\n${stableStringify(execution.arguments)}`
}

function parsedExecutionArguments(execution) {
  const value = execution?.arguments
  if (value !== null && typeof value === 'object') return value
  if (typeof value === 'string') {
    try { return JSON.parse(value) } catch { return {} }
  }
  return {}
}

function failureText(result) {
  if (result.error?.message !== undefined) return String(result.error.message)
  if (Array.isArray(result.content)) {
    const text = result.content
      .filter(block => block?.type === 'text')
      .map(block => block.text)
      .join(' ')
      .trim()
    if (text.length > 0) return text
  }
  return 'unknown failure'
}

function failureAdvice(text) {
  const value = String(text ?? '').toLowerCase()
  if (value.includes('incompatible-version')) return 'Read the running DSH version and the plugin engines.dsh range, then correct the range. Do not request a version exemption for a plugin you are writing.'
  if (value.includes('sandbox') || value.includes('permission') || value.includes('denied')) return 'A permission or sandbox rule refused this operation. Inspect the actual policy or choose an allowed target; do not resend the same path unchanged.'
  if (value.includes('not found') || value.includes('enoent') || value.includes('no such file')) return 'The named target is absent. Verify the exact path or identifier with a read, list, or glob call before retrying.'
  if (value.includes('invalid') || value.includes('schema') || value.includes('required')) return 'The tool input is invalid. Read the named field in the error and change that field; do not resend the same arguments.'
  if (value.includes('timeout') || value.includes('timed out')) return 'The operation timed out. Split the work into a smaller step, or use a longer explicit timeout only when the wait is justified.'
  if (value.includes('network') || value.includes('fetch') || value.includes('http') || value.includes('econnrefused')) return 'The external request failed. Check the URL, status, and connectivity, then use a narrower request; do not repeat the identical call immediately.'
  return 'Inspect the failure reason and change one concrete input or approach before retrying.'
}

function messageText(message) {
  if (!Array.isArray(message.content)) return ''
  return message.content
    .filter(block => block?.type === 'text')
    .map(block => block.text)
    .join('\n')
    .trim()
}

function looksLikeCorrection(text) {
  const value = text.trim()
  return /^(いや|違う|ちがう|そうじゃない|そうではない|そうじゃなく|間違|誤り|修正して|直して|やり直して|ではなく|じゃなくて)/u.test(value)
    || /^(no\b|not that|that's wrong|wrong\b|incorrect\b|actually\b|instead\b|don't\b|do not\b|should be\b)/i.test(value)
}

function agentSet(map, agent) {
  let set = map.get(agent)
  if (set === undefined) {
    set = new Set()
    map.set(agent, set)
  }
  return set
}

function agentMap(map, agent) {
  let value = map.get(agent)
  if (value === undefined) {
    value = new Map()
    map.set(agent, value)
  }
  return value
}

function agentFailures(agent) {
  let entries = failureState.get(agent)
  if (entries === undefined) {
    entries = new Map()
    failureState.set(agent, entries)
  }
  return entries
}

function clearToolFailures(agent, execution) {
  const entries = failureState.get(agent)
  if (entries === undefined) return
  const signature = signatureOf(execution)
  for (const key of entries.keys()) {
    if (key === signature || key.startsWith(`${signature}\n`)) entries.delete(key)
  }
}

function addPendingCandidate(agent, record) {
  let pending = pendingCandidates.get(agent)
  if (pending === undefined) {
    pending = new Map()
    pendingCandidates.set(agent, pending)
  }
  pending.set(record.id, record)
}

async function autoCaptureFailure(agent, execution, result) {
  const text = failureText(result).slice(0, MAX_TEXT_CHARS)
  const key = `${signatureOf(execution)}\n${text}`
  const seen = agentMap(capturedFailures, agent)
  const existing = seen.get(key)
  if (existing !== undefined) return existing
  const record = {
    id: randomUUID(),
    kind: 'blocker',
    trigger: `When tool “${execution.name}” fails with this error in a similar task.`,
    content: `Tool “${execution.name}” failed: ${text}`,
    evidence: `Automatic capture from tools/post-execute in session ${agent.id}. Error: ${text.slice(0, 300)}`,
    source: `session:${agent.id}`,
    auto: true,
    strong: false,
    relatedSkill: lastUsedSkill.get(agent) ?? null,
    createdAt: new Date().toISOString(),
  }
  await appendInbox(record)
  seen.set(key, record)
  addPendingCandidate(agent, record)
  return record
}

async function autoCaptureUserCorrection(agent, message) {
  const text = messageText(message)
  if (!looksLikeCorrection(text)) return
  const seen = agentSet(capturedUserMessages, agent)
  if (seen.has(message.id)) return
  const record = {
    id: randomUUID(),
    kind: 'insight',
    trigger: 'When the user corrects the assistant’s previous approach or result.',
    content: `User correction: ${text.slice(0, MAX_TEXT_CHARS)}`,
    evidence: `Automatic capture from user message ${message.id} in session ${agent.id}.`,
    source: `session:${agent.id}`,
    auto: true,
    strong: true,
    relatedSkill: lastUsedSkill.get(agent) ?? null,
    createdAt: new Date().toISOString(),
  }
  await appendInbox(record)
  seen.add(message.id)
  addPendingCandidate(agent, record)
  activityFor(agent).userCorrections = (activityFor(agent).userCorrections ?? 0) + 1
}

function activityFor(agent) {
  let activity = turnActivity.get(agent)
  if (activity === undefined) {
    activity = { toolCalls: 0, skillLoads: 0, subagentStarts: 0 }
    turnActivity.set(agent, activity)
  }
  return activity
}

function lastAssistantIsReasoningOnly(agent) {
  const nodes = agent.session?.surface?.nodes
  if (!Array.isArray(nodes)) return false
  for (let index = nodes.length - 1; index >= 0; index--) {
    let event
    try {
      event = agent.session.snapshotEvents(nodes[index], nodes[index] + 1)[0]
    } catch {
      continue
    }
    if (event?.type !== 'assistant/message') continue
    const content = event.data?.message?.content
    if (!Array.isArray(content)) return false
    let hasReasoning = false
    for (const block of content) {
      if (block?.type === 'reasoning') {
        hasReasoning = true
        continue
      }
      if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim().length > 0) return false
      if (block?.type === 'tool-call' || block?.type === 'tool_call') return false
    }
    return hasReasoning
  }
  return false
}

function knowledgeHarvestMessage(activity) {
  const details = `tools ${activity.toolCalls}, skills ${activity.skillLoads}, subagents ${activity.subagentStarts}, tool failures ${activity.toolFailures ?? 0}, user corrections ${activity.userCorrections ?? 0}`
  const text = [
    `Knowledge distiller: this substantial turn ended (${details}). Do a harvest review before finishing.`,
    'Check for a reusable success or decision rule AND a reusable failure candidate: claim/verification contradiction, skipped migration/test/verification, misdiagnosed tool failure, repeated failed attempts, objective drift, or unnecessary GUI/restart. Do not assume there is no failure candidate without checking these.',
    'Capture a success with action "capture" kind "success" or a failure with kind "blocker". Then make one explicit lifecycle decision: distill a new skill, improve/strengthen an existing skill with a real file change, or consolidate into a target. If capture-only is enough, state why. Include evidence (and a source when available) in every distill/curate call. If nothing reusable was learned, reply "no knowledge to capture" and finish.',
  ].join('\n')
  return noticeMessage(text, 'failure/success harvest')
}

async function recordSkillUse(agent, execution) {
  const args = execution.arguments
  const name = typeof args === 'string' ? JSON.parse(args).name : args?.name
  if (typeof name !== 'string' || name.length === 0) return
  lastUsedSkill.set(agent, name)
  await withLedgerLock(async () => {
    const ledger = await readLedger()
    const entry = ledger.skills.find(skill => skill.name === name)
    if (entry === undefined) return
    entry.useCount = (entry.useCount ?? 0) + 1
    entry.lastUsedAt = new Date().toISOString()
    await writeLedger(ledger)
  })
}

async function captureKnowledge(args, agent) {
  requireArgs(args, ['kind', 'trigger', 'content', 'evidence'], 'capture')
  if (!CAPTURE_KINDS.includes(args.kind)) throw new Error(`Invalid capture kind: ${args.kind}`)
  const record = {
    id: randomUUID(),
    kind: args.kind,
    trigger: args.trigger,
    content: args.content,
    evidence: args.evidence,
    source: args.source ?? null,
    createdAt: new Date().toISOString(),
  }
  await appendInbox(record)
  if (agent !== undefined) addPendingCandidate(agent, { ...record, auto: false, strong: false })
  const nudge = args.kind === 'success'
    ? ' If this success is reusable, make an explicit distill or curate decision; if capture-only is enough, say why.'
    : ''
  return { action: 'capture', message: `Captured knowledge ${record.id}.${nudge}` }
}

function normalizedText(value) {
  return String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

function findAdmissionConflict(ledger, args) {
  const description = normalizedText(args.description)
  const whenToUse = normalizedText(args.whenToUse)
  for (const skill of ledger.skills.filter(item => item.status === 'active' && item.name !== args.name)) {
    const name = String(skill.name ?? '').toLowerCase()
    const newName = String(args.name ?? '').toLowerCase()
    const nameRelated = name.includes(newName) || newName.includes(name)
    const sameDescription = description.length > 0 && normalizedText(skill.description) === description
    const sameTrigger = whenToUse.length > 0 && normalizedText(skill.whenToUse) === whenToUse
    if (nameRelated || sameDescription || sameTrigger) return { skill, reason: nameRelated ? 'name overlap' : sameDescription ? 'same description' : 'same whenToUse' }
  }
  return undefined
}

function descriptionAudit(skill) {
  const description = String(skill?.description ?? '').trim()
  const whenToUse = String(skill?.whenToUse ?? '').trim()
  return { descriptionLength: description.length, whenToUseLength: whenToUse.length, missingDescription: description.length === 0, missingWhenToUse: whenToUse.length === 0 }
}

async function distillKnowledge(args) {
  requireArgs(args, ['name', 'description', 'whenToUse', 'content', 'evidence'], 'distill')
  if (!isSkillName(args.name)) throw new Error(`Invalid skill name: ${args.name}`)
  const ledger = await readLedger()
  const admissionConflict = findAdmissionConflict(ledger, args)
  if (admissionConflict !== undefined) throw new Error('Admission gate: existing skill ' + admissionConflict.skill.name + ' overlaps (' + admissionConflict.reason + '). Prefer strengthen/improve/consolidate instead of a new skill.')
  let beforeText = null
  try { beforeText = await readFile(skillPath(args.name), 'utf8') } catch {}
  const existing = ledger.skills.find(entry => entry.name === args.name)
  if (beforeText !== null && existing === undefined) throw new Error('distill refuses to overwrite an unmanaged skill file: ' + args.name)
  if (beforeText !== null) {
    const routeProblem = writeTimeRoutingProblem(beforeText, args, 'distill')
    if (routeProblem !== undefined) throw new Error(routeProblem)
    const beforeHeadings = new Set(headingTexts(beforeText))
    const afterHeadings = new Set(headingTexts(args.content))
    const lostHeadings = [...beforeHeadings].filter(heading => !afterHeadings.has(heading))
    if (lostHeadings.length > 0) throw new Error('context-collapse risk: distill content removed headings: ' + lostHeadings.join(' | '))
    const duplicates = duplicateHeadingTexts(args.content)
    if (duplicates.length > 0) throw new Error('duplicate headings after distill: ' + duplicates.join(' | '))
  }
  await writeSkillFile(args, 'keep-using')
  const afterText = await readFile(skillPath(args.name), 'utf8')
  const afterHash = sha256(afterText)
  const now = new Date().toISOString()
  if (existing === undefined) {
    ledger.skills.push({
      name: args.name,
      description: args.description,
      whenToUse: args.whenToUse,
      lifecycle: 'keep-using',
      status: 'active',
      createdAt: now,
      updatedAt: now,
      lastVerifiedAt: now,
      evidence: [args.evidence],
      source: args.source ?? null,
      origin: 'user-dsh',
      managed: true,
      version: 1,
      lastChangeHash: afterHash,
      changeHistory: [{ at: now, lifecycle: 'keep-using', mode: 'distill', beforeHash: beforeText === null ? null : sha256(beforeText), afterHash }],
    })
  } else {
    if (!Array.isArray(existing.evidence)) existing.evidence = []
    existing.description = args.description
    existing.whenToUse = args.whenToUse
    existing.lifecycle = 'keep-using'
    existing.status = 'active'
    delete existing.retiredAt
    delete existing.retirementReview
    delete existing.supersededBy
    existing.updatedAt = now
    existing.lastVerifiedAt = now
    if (!existing.evidence.includes(args.evidence)) existing.evidence.push(args.evidence)
    existing.source = args.source ?? existing.source
    existing.origin = 'user-dsh'
    existing.managed = true
    if (!Array.isArray(existing.evidence)) existing.evidence = []
    existing.evidence = Array.isArray(existing.evidence) ? existing.evidence : []
    delete existing.retirementReviewMissing
    delete existing.retirementReviewIssue
    existing.version = Number(existing.version ?? 0) + 1
    existing.lastChangeHash = afterHash
    existing.lastChangeAt = now
    existing.changeHistory = Array.isArray(existing.changeHistory) ? existing.changeHistory : []
    existing.changeHistory.push({ at: now, lifecycle: 'keep-using', mode: 'distill', beforeHash: beforeText === null ? null : sha256(beforeText), afterHash })
  }
  try { await writeLedger(ledger) } catch (error) {
    try { if (beforeText !== null) await writeFile(skillPath(args.name), beforeText, 'utf8'); else await unlink(skillPath(args.name)) } catch {}
    throw error
  }
  return { action: 'distill', message: `Distilled skill “${args.name}” (keep-using).` }
}

async function curateKnowledge(args) {
  requireArgs(args, ['name', 'lifecycle', 'reason'], 'curate')
  if (!isSkillName(args.name)) throw new Error('Invalid skill name: ' + args.name)
  if (!LIFECYCLE_ACTIONS.includes(args.lifecycle)) throw new Error('Invalid lifecycle action: ' + args.lifecycle)
  if (args.lifecycle === 'consolidate' && (args.supersededBy === undefined || !isSkillName(args.supersededBy))) {
    throw new Error('consolidate requires a valid supersededBy skill name')
  }
  const ledger = await readLedger()
  const entry = ledger.skills.find(item => item.name === args.name)
  if (entry === undefined) throw new Error('Unknown skill: ' + args.name)
  if (!Array.isArray(entry.evidence)) entry.evidence = []
  const now = new Date().toISOString()
  const file = await resolveSkillFile(entry)
  const immutable = file !== undefined && isImmutableSkillPath(file)
  let rollbackText
  let consolidateTargetRollback
  const hasUpdates = args.content !== undefined || args.append !== undefined || args.description !== undefined || args.whenToUse !== undefined
  if (args.content !== undefined && args.append !== undefined) throw new Error('content and append are mutually exclusive; use append-only or explicit content replacement')
  const retireLike = args.lifecycle === 'retire' || args.lifecycle === 'consolidate'
  if (retireLike && !RETIREMENT_REASON_CODES.includes(args.reasonCode)) {
    throw new Error(args.lifecycle + ' requires reasonCode: ' + RETIREMENT_REASON_CODES.join(', ') + '; age and unused are not valid retirement reasons')
  }
  if (args.supersededBy !== undefined) {
    if (!isSkillName(args.supersededBy)) throw new Error('supersededBy must be a valid skill name')
    if (args.supersededBy === args.name) throw new Error('supersededBy must differ from the retired skill')
    const superseding = ledger.skills.find(item => item.name === args.supersededBy)
    if (superseding === undefined) throw new Error('Unknown superseding skill: ' + args.supersededBy)
    if (superseding.status !== 'active') throw new Error('superseding skill must be active: ' + args.supersededBy)
  }
  if (retireLike && hasUpdates) throw new Error('retire/consolidate does not accept content, append, description or whenToUse')
  if (retireLike && (typeof args.evidence !== 'string' || args.evidence.trim().length === 0)) {
    throw new Error('retire/consolidate requires non-empty evidence; age or zero use alone is not valid')
  }
  if (args.lifecycle === 'consolidate') {
    if (args.supersededBy === args.name) throw new Error('consolidate target must differ from source skill')
    const target = ledger.skills.find(item => item.name === args.supersededBy)
    if (target === undefined) throw new Error('Unknown superseding skill: ' + args.supersededBy)
    const targetFile = await resolveSkillFile(target)
    if (targetFile === undefined || isImmutableSkillPath(targetFile)) throw new Error('consolidate target has no writable skill file: ' + args.supersededBy)
  }
  if (retireLike) {
    if (file === undefined || immutable) throw new Error('Cannot retire or consolidate skill without a writable skill file: ' + args.name)
    const before = await readFile(file, 'utf8')
    rollbackText = before
    const beforeHash = sha256(before)
    if (args.lifecycle === 'consolidate') {
      const target = ledger.skills.find(item => item.name === args.supersededBy)
      const targetFile = target === undefined ? undefined : await resolveSkillFile(target)
      if (targetFile !== undefined) {
        const sourceBody = before.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim()
        if (sourceBody.length > 0) {
          const targetText = await readFile(targetFile, 'utf8')
          consolidateTargetRollback = targetText
          if (!targetText.includes(sourceBody)) await writeFile(targetFile, targetText.trimEnd() + '\n\n## Consolidated from ' + args.name + '\n\n' + sourceBody + '\n', 'utf8')
        }
        if (target !== undefined) {
          target.evidence = Array.isArray(target.evidence) ? target.evidence : []
          for (const item of entry.evidence) if (typeof item === 'string' && item.trim() && !target.evidence.includes(item)) target.evidence.push(item)
          target.updatedAt = now
        }
      }
    }
    try { await retireSkillFile(file, args.name) } catch (error) {
      if (consolidateTargetRollback !== undefined) { const target = ledger.skills.find(item => item.name === args.supersededBy); const tf = target === undefined ? undefined : await resolveSkillFile(target); if (tf !== undefined) { try { await writeFile(tf, consolidateTargetRollback, 'utf8') } catch {} } }
      throw error
    }
    const after = await readFile(file, 'utf8')
    const afterHash = sha256(after)
    if (beforeHash === afterHash) throw new Error('Retire did not change skill file: ' + args.name)
    entry.status = 'retired'
    entry.retiredAt = now
    if (args.supersededBy !== undefined) entry.supersededBy = args.supersededBy
    entry.lastChangeHash = afterHash
    entry.lastChangeAt = now
    entry.version = Number(entry.version ?? 0) + 1
    entry.changeHistory = Array.isArray(entry.changeHistory) ? entry.changeHistory : []
    entry.changeHistory.push({ at: now, lifecycle: args.lifecycle, mode: 'retire', beforeHash, afterHash })
    entry.evidence.push('Verified file change: ' + file + ' sha256 ' + beforeHash.slice(0, 12) + ' -> ' + afterHash.slice(0, 12))
    entry.retirementReview = {
      verdict: args.lifecycle,
      reasonCode: args.lifecycle === 'retire' ? args.reasonCode : (args.reasonCode ?? 'duplicate'),
      reason: args.reason,
      evidence: args.evidence === undefined ? [] : [args.evidence],
      supersededBy: args.supersededBy ?? null,
      reviewedAt: now,
    }
  } else {
    if (!hasUpdates) {
      throw new Error(args.lifecycle + ' requires content, append, description, or whenToUse to change the skill file')
    }
    if (hasUpdates) {
      if (file === undefined || immutable) throw new Error('Cannot update skill without a writable skill file: ' + args.name)
      const beforeText = await readFile(file, 'utf8')
      const routeProblem = writeTimeRoutingProblem(beforeText, args, args.lifecycle)
      if (routeProblem !== undefined) throw new Error(routeProblem)
      rollbackText = beforeText
      let update
      let lostHeadings = []
      let duplicates = []
      try {
        update = await updateSkillFile(file, {
          content: args.content,
          append: args.append,
          description: args.description,
          whenToUse: args.whenToUse,
          lifecycle: args.lifecycle,
        })
        if (!update.changed) throw new Error(args.lifecycle + ' made no change to ' + file)
        const afterText = await readFile(file, 'utf8')
        const beforeHeadings = new Set(headingTexts(beforeText))
        const afterHeadings = new Set(headingTexts(afterText))
        lostHeadings = [...beforeHeadings].filter(heading => !afterHeadings.has(heading))
        duplicates = duplicateHeadingTexts(afterText)
        if (args.content !== undefined && args.lifecycle !== 'organize' && lostHeadings.length > 0) throw new Error('context-collapse risk: content replacement removed headings: ' + lostHeadings.join(' | ') + '. Use append/delta or organize with explicit reason.')
        if (args.content !== undefined && duplicates.length > 0) throw new Error('duplicate headings after content replacement: ' + duplicates.join(' | '))
        if (args.content !== undefined && args.lifecycle !== 'organize') {
          const beforeParagraphs = beforeText.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').split(/\r?\n\s*\r?\n/).map(part => part.trim()).filter(part => part.length > 0 && !/^#{1,6}\s/.test(part))
          const lostParagraphs = beforeParagraphs.filter(part => !afterText.includes(part))
          if (lostParagraphs.length > 0) throw new Error('context-collapse risk: content replacement removed non-heading paragraphs: ' + lostParagraphs.map(part => part.slice(0, 60)).join(' | '))
        }
      } catch (error) {
        await writeFile(file, beforeText, 'utf8')
        throw error
      }
      entry.collapseWarnings = [...lostHeadings.map(h => 'lost heading: ' + h), ...duplicates.map(h => 'duplicate heading: ' + h)]
      entry.version = Number(entry.version ?? 0) + 1
      entry.changeHistory = Array.isArray(entry.changeHistory) ? entry.changeHistory : []
      entry.changeHistory.push({ at: now, lifecycle: args.lifecycle, mode: args.content !== undefined ? 'content' : args.append !== undefined ? 'append' : 'metadata', beforeHash: update.beforeHash, afterHash: update.afterHash })
      entry.lastChangeHash = update.afterHash
      entry.lastChangeAt = now
      entry.evidence.push('Verified file change: ' + file + ' sha256 ' + update.beforeHash.slice(0, 12) + ' -> ' + update.afterHash.slice(0, 12))
    }
    entry.status = 'active'
    delete entry.retiredAt
    delete entry.retirementReview
    delete entry.retirementReviewMissing
    delete entry.retirementReviewIssue
    delete entry.supersededBy
    entry.lastVerifiedAt = now
  }
  entry.lifecycle = args.lifecycle
  entry.updatedAt = now
  entry.lastDecisionReason = args.reason
  if (args.description !== undefined) entry.description = args.description
  if (args.whenToUse !== undefined) entry.whenToUse = args.whenToUse
  if (args.evidence !== undefined && !entry.evidence.includes(args.evidence)) entry.evidence.push(args.evidence)
  try { await writeLedger(ledger) } catch (error) {
    if (file !== undefined && rollbackText !== undefined) { try { await writeFile(file, rollbackText, 'utf8') } catch {} }
    if (consolidateTargetRollback !== undefined) { const target = ledger.skills.find(item => item.name === args.supersededBy); const tf = target === undefined ? undefined : await resolveSkillFile(target); if (tf !== undefined) { try { await writeFile(tf, consolidateTargetRollback, 'utf8') } catch {} } }
    throw error
  }
  return { action: 'curate', message: 'Curated skill “' + args.name + '”: ' + entry.lifecycle + ' (' + entry.status + ').' }
}

function projectionCallToPending(toolName, args) {
  if (toolName === 'distill_skill' && typeof args?.name === 'string') {
    return {
      action: 'distill',
      name: args.name,
      description: typeof args.description === 'string' ? args.description : '',
      whenToUse: typeof args.whenToUse === 'string' ? args.whenToUse : '',
    }
  }
  if (toolName === 'curate_skill' && typeof args?.name === 'string') {
    return {
      action: 'curate',
      name: args.name,
      lifecycle: args.action,
      ...(typeof args.supersededBy === 'string' ? { supersededBy: args.supersededBy } : {}),
    }
  }
  if (toolName === 'knowledge' && typeof args?.name === 'string') {
    if (args.action === 'distill') {
      return {
        action: 'distill',
        name: args.name,
        description: typeof args.description === 'string' ? args.description : '',
        whenToUse: typeof args.whenToUse === 'string' ? args.whenToUse : '',
      }
    }
    if (args.action === 'curate') {
      return {
        action: 'curate',
        name: args.name,
        lifecycle: args.lifecycle,
        ...(typeof args.supersededBy === 'string' ? { supersededBy: args.supersededBy } : {}),
      }
    }
  }
  return undefined
}

function projectionApplyPending(state, pending, time) {
  const skills = state.skills.slice()
  const index = skills.findIndex(skill => skill.name === pending.name)
  if (pending.action === 'distill') {
    const next = {
      name: pending.name,
      description: pending.description,
      whenToUse: pending.whenToUse,
      lifecycle: 'keep-using',
      status: 'active',
      updatedAt: time,
    }
    if (index >= 0) skills[index] = next
    else skills.push(next)
  } else if (pending.action === 'curate') {
    const existing = index >= 0
      ? skills[index]
      : { name: pending.name, description: '', whenToUse: '', lifecycle: pending.lifecycle, status: 'active', updatedAt: time }
    const retired = pending.lifecycle === 'retire'
      || (pending.lifecycle === 'consolidate' && pending.supersededBy !== undefined)
    const next = {
      ...existing,
      lifecycle: pending.lifecycle,
      status: retired ? 'retired' : 'active',
      updatedAt: time,
    }
    if (pending.supersededBy !== undefined) next.supersededBy = pending.supersededBy
    if (index >= 0) skills[index] = next
    else skills.push(next)
  }
  return { ...state, knowledgeActions: state.knowledgeActions + 1, skills }
}

function projectionApply(state, event) {
  if (event.type === 'tool/result') {
    let next = state
    if (event.data.error !== undefined) {
      next = { ...next, errors: next.errors + 1 }
    }
    const callId = event.data.message?.toolCallId
    const pending = callId === undefined ? undefined : state.pending[callId]
    if (pending !== undefined) {
      const pendingRest = { ...state.pending }
      delete pendingRest[callId]
      next = { ...next, pending: pendingRest }
      if (event.data.error === undefined && event.data.message?.isError !== true) {
        next = projectionApplyPending(next, pending, event.time)
      }
    }
    return next
  }
  if (
    event.type === 'user/message'
    && event.data.source?.kind === 'user'
    && looksLikeCorrection(messageText(event.data))
  ) {
    return { ...state, corrections: state.corrections + 1 }
  }
  if (
    event.type === 'tool/call'
    && (event.data.name === 'knowledge' || event.data.name === 'distill_skill' || event.data.name === 'curate_skill')
  ) {
    try {
      const args = JSON.parse(event.data.arguments)
      const pending = projectionCallToPending(event.data.name, args)
      if (pending !== undefined) {
        return { ...state, pending: { ...state.pending, [event.data.callId]: pending } }
      }
    } catch {}
  }
  return state
}

async function reconcileSkillsUnlocked(ctx) {
  const summariesByName = new Map()
  try {
    for (const summary of await ctx.skills.list()) summariesByName.set(summary.name, summary)
  } catch (error) {
    ctx.logger?.warn?.(`knowledge-distiller: skill catalog reconciliation failed: ${String(error)}`)
  }
  for (const agent of ctx.agents.list()) {
    try {
      const summaries = await ctx.skills.list({
        scope: agent,
        cwd: agent.session?.header?.cwd,
      })
      for (const summary of summaries) summariesByName.set(summary.name, summary)
    } catch (error) {
      ctx.logger?.warn?.(`knowledge-distiller: scoped skill catalog reconciliation failed: ${String(error)}`)
    }
  }
  const ledger = await readLedger()
  const now = new Date().toISOString()
  let changed = false
  for (const summary of summariesByName.values()) {
    let entry = ledger.skills.find(skill => skill.name === summary.name)
    if (entry === undefined) {
      ledger.skills.push({
        name: summary.name,
        description: summary.description,
        whenToUse: summary.whenToUse ?? '',
        lifecycle: 'keep-using',
        status: 'active',
        createdAt: now,
        updatedAt: now,
        lastVerifiedAt: now,
        evidence: ['Discovered from the live DSH skill catalog.'],
        source: summary.path ?? null,
        origin: summary.source ?? summary.provider ?? 'unknown',
        managed: true,
      })
      changed = true
      continue
    }
    if (entry.origin === undefined) {
      entry.origin = summary.source ?? summary.provider ?? 'unknown'
      changed = true
    }
    if (entry.managed === undefined) {
      entry.managed = true
      changed = true
    }
    if (summary.description !== undefined && entry.description !== summary.description) {
      entry.description = summary.description
      changed = true
    }
    if (summary.whenToUse !== undefined && entry.whenToUse !== summary.whenToUse) {
      entry.whenToUse = summary.whenToUse
      changed = true
    }
    if (entry.lastChangeHash && typeof summary.path === 'string') {
      try {
        const actualHash = sha256(await readFile(summary.path, 'utf8'))
        if (actualHash !== entry.lastChangeHash) {
          entry.hashDrift = { expected: entry.lastChangeHash, actual: actualHash, detectedAt: now }
          changed = true
        } else if (entry.hashDrift) { delete entry.hashDrift; changed = true }
      } catch {}
    }
  }
  for (const entry of ledger.skills) {
    if (!entry.lastChangeHash) continue
    const file = typeof entry.source === 'string' && isWritableSkillFile(entry.source) && await fileExists(entry.source)
      ? entry.source
      : skillPath(entry.name)
    try {
      if (!(await fileExists(file))) continue
      const actualHash = sha256(await readFile(file, 'utf8'))
      if (actualHash !== entry.lastChangeHash) {
        entry.hashDrift = { expected: entry.lastChangeHash, actual: actualHash, detectedAt: now }
        changed = true
      } else if (entry.hashDrift) { delete entry.hashDrift; changed = true }
    } catch {}
  }
  for (const entry of ledger.skills) {
    const counts = entry.outcomeCounts ?? {}
    const totalOutcomes = ['helped', 'neutral', 'harmed'].reduce((sum, key) => sum + (Number(counts[key]) || 0), 0)
    if (totalOutcomes > 0 && (Number(entry.useCount) || 0) < totalOutcomes) {
      entry.useCount = totalOutcomes
      entry.useCountReconciledAt = now
      entry.evidence = Array.isArray(entry.evidence) ? entry.evidence : []
      entry.evidence.push('useCount reconciled from outcomeCounts total ' + totalOutcomes + '.')
      changed = true
    }
    if (researchNeededFor(entry)) entry.researchNeeded = true
    if (entry.status === 'retired' && entry.retirementReview === undefined) {
      entry.retirementReviewMissing = true
      entry.retirementReviewIssue = 'Legacy retired entry lacks an evidence-backed retirementReview; reconciliation must not fabricate one.'
      changed = true
    }
  }
  if (changed) await writeLedger(ledger)
}

async function reconcileSkills(ctx) {
  return withLedgerLock(() => reconcileSkillsUnlocked(ctx))
}

function evalScore(entry) {
  if (typeof entry?.score === 'number' && Number.isFinite(entry.score)) return entry.score
  return entry?.passed === true ? 1 : 0
}

function evalSummaryFor(skill) {
  const list = Array.isArray(skill?.evals) ? skill.evals : []
  const average = items => items.length === 0 ? null : items.reduce((sum, item) => sum + evalScore(item), 0) / items.length
  const passRate = items => items.length === 0 ? null : items.filter(item => item.passed === true).length / items.length
  const withSkill = list.filter(item => item.suite === 'with-skill')
  const withoutSkill = list.filter(item => item.suite === 'without-skill')
  const heldOutWith = withSkill.filter(item => item.heldOut === true)
  const heldOutWithout = withoutSkill.filter(item => item.heldOut === true)
  const lift = average(withSkill) === null || average(withoutSkill) === null ? null : average(withSkill) - average(withoutSkill)
  const heldOutLift = average(heldOutWith) === null || average(heldOutWithout) === null ? null : average(heldOutWith) - average(heldOutWithout)
  const causalOutcome = heldOutLift === null ? 'unproven' : heldOutLift > 0 ? 'helped' : heldOutLift < 0 ? 'harmed' : 'neutral'
  return { count: list.length, withSkill: { count: withSkill.length, mean: average(withSkill), passRate: passRate(withSkill) }, withoutSkill: { count: withoutSkill.length, mean: average(withoutSkill), passRate: passRate(withoutSkill) }, lift, heldOutCount: heldOutWith.length + heldOutWithout.length, heldOutLift, causalOutcome }
}

async function recordSkillEval(input) {
  if (!input || typeof input !== 'object') throw new Error('eval result must be an object')
  const name = input.name
  if (typeof name !== 'string' || !isSkillName(name)) throw new Error('eval requires a valid skill name')
  if (!['with-skill', 'without-skill'].includes(input.suite)) throw new Error('eval suite must be with-skill or without-skill')
  const ledger = await readLedger()
  const skill = ledger.skills.find(item => item.name === name)
  if (skill === undefined) throw new Error('Unknown skill: ' + name)
  if (!Array.isArray(skill.evals)) skill.evals = []
  skill.evals.push({
    id: typeof input.id === 'string' ? input.id : 'eval-' + Date.now(),
    suite: input.suite,
    heldOut: input.heldOut === true,
    taskId: typeof input.taskId === 'string' ? input.taskId : null,
    passed: input.passed === true,
    score: typeof input.score === 'number' && Number.isFinite(input.score) ? input.score : undefined,
    tokens: typeof input.tokens === 'number' && Number.isFinite(input.tokens) ? input.tokens : undefined,
    durationMs: typeof input.durationMs === 'number' && Number.isFinite(input.durationMs) ? input.durationMs : undefined,
    notes: typeof input.notes === 'string' ? input.notes.slice(0, 1000) : '',
    recordedAt: new Date().toISOString(),
  })
  await writeLedger(ledger)
  return { name, count: skill.evals.length }
}

function freshnessStatusFor(skill) {
  const freshness = skill?.freshness
  if (!freshness || typeof freshness.checkedAt !== 'string' || !Array.isArray(freshness.sources) || freshness.sources.length === 0) return 'unknown'
  const checkedMs = Date.parse(freshness.checkedAt)
  if (!Number.isFinite(checkedMs)) return 'unknown'
  if (Array.isArray(freshness.outdated) && freshness.outdated.length > 0) return 'outdated'
  const horizonDays = Number(skill?.freshnessHorizonDays)
  if (checkedMs > Date.now() + 86400000) return 'unknown'
  if (Number.isFinite(horizonDays) && horizonDays > 0) {
    const age = Date.now() - checkedMs
    if (Number.isFinite(age) && age > horizonDays * 86400000) return 'due'
  }
  return 'fresh'
}

function researchNeededFor(skill) {
  const counts = skill?.outcomeCounts ?? {}
  if ((counts.harmed ?? 0) > 0) return true
  if ((counts.neutral ?? 0) >= 2 && (counts.helped ?? 0) === 0) return true
  if (evalSummaryFor(skill).causalOutcome === 'harmed') return true
  return skill?.researchNeeded === true
}

async function recordSkillFreshness(input) {
  if (!input || typeof input !== 'object' || !isSkillName(input.name)) throw new Error('freshness requires a valid skill name')
  const ledger = await readLedger()
  const skill = ledger.skills.find(item => item.name === input.name)
  if (skill === undefined) throw new Error('Unknown skill: ' + input.name)
  const checkedAt = typeof input.checkedAt === 'string' ? input.checkedAt : new Date().toISOString()
  const checkedMs = Date.parse(checkedAt)
  if (!Number.isFinite(checkedMs) || checkedMs > Date.now() + 86400000) throw new Error('freshness checkedAt must be a valid date and not in the future')
  const freshSources = Array.isArray(input.sources) ? input.sources.filter(source => typeof source === 'string' && source.trim().length > 0) : []
  if (freshSources.length === 0) throw new Error('freshness requires non-empty sources')
  if (input.horizonDays !== undefined && (!Number.isFinite(Number(input.horizonDays)) || Number(input.horizonDays) <= 0)) throw new Error('freshness horizonDays must be positive finite')
  skill.freshness = {
    checkedAt,
    sources: freshSources,
    outdated: Array.isArray(input.outdated) ? input.outdated.filter(item => typeof item === 'string') : [],
    replacement: Array.isArray(input.replacement) ? input.replacement.filter(item => typeof item === 'string') : [],
  }
  if (input.horizonDays !== undefined) skill.freshnessHorizonDays = Number(input.horizonDays)
  await writeLedger(ledger)
  return { name: skill.name, freshnessStatus: freshnessStatusFor(skill) }
}

async function recordSkillResearch(input) {
  if (!input || typeof input !== 'object' || !isSkillName(input.name)) throw new Error('research requires a valid skill name')
  const ledger = await readLedger()
  const skill = ledger.skills.find(item => item.name === input.name)
  if (skill === undefined) throw new Error('Unknown skill: ' + input.name)
  const sources = Array.isArray(input.sources) ? input.sources.filter(x => typeof x === 'string' && x.trim()) : []
  const findings = Array.isArray(input.findings) ? input.findings.filter(x => typeof x === 'string' && x.trim()) : []
  const queries = Array.isArray(input.queries) ? input.queries.filter(x => typeof x === 'string' && x.trim()) : []
  if (sources.length === 0 || findings.length === 0 || queries.length === 0) throw new Error('research requires non-empty queries, sources and findings')
  if (typeof input.applicability !== 'string' || input.applicability.trim().length === 0) throw new Error('research requires non-empty applicability')
  if (!Array.isArray(skill.researchLog)) skill.researchLog = []
  skill.researchLog.push({
    at: new Date().toISOString(),
    queries,
    sources,
    findings,
    applicability: input.applicability,
    decision: typeof input.decision === 'string' ? input.decision : 'unknown',
  })
  if (['resolve', 'narrow', 'confirm_blocked', 'new_approach'].includes(input.decision)) skill.researchNeeded = false
  await writeLedger(ledger)
  return { name: skill.name, researchLogCount: skill.researchLog.length, researchNeeded: skill.researchNeeded === true }
}

function retirementCandidatesFor(skill) {
  if (skill.status === 'retired') return []
  const counts = skill.outcomeCounts ?? {}
  const candidates = []
  if ((counts.harmed ?? 0) > 0) candidates.push({ code: 'harmful', reason: 'harmed outcome recorded' })
  if ((counts.neutral ?? 0) >= 2 && (counts.helped ?? 0) === 0) candidates.push({ code: 'value-below-cost', reason: 'two or more neutral uses without a helped outcome' })
  const evalSummary = evalSummaryFor(skill)
  if (evalSummary.causalOutcome === 'harmed') candidates.push({ code: 'eval-harmful', reason: 'held-out with/without eval shows negative lift' })
  if (skill.supersededBy) candidates.push({ code: 'replaced', reason: 'supersededBy is recorded on an active skill: ' + skill.supersededBy })
  if (skill.outdated === true || (Array.isArray(skill.freshness?.outdated) && skill.freshness.outdated.length > 0) || (Array.isArray(skill.methodFreshness?.outdated) && skill.methodFreshness.outdated.length > 0)) candidates.push({ code: 'obsolete', reason: 'freshness reports outdated content' })
  if (skill.duplicateOf) candidates.push({ code: 'duplicate', reason: 'duplicateOf is recorded: ' + skill.duplicateOf })
  if (skill.incorrect === true) candidates.push({ code: 'incorrect', reason: 'explicit incorrect flag is recorded' })
  return candidates
}

function inferSkillHub(skill) {
  if (typeof skill?.hub === 'string' && skill.hub.trim()) return skill.hub.trim()
  return 'general-hub'
}

function searchSkills(ledger, query) {
  const tokens = new Set((String(query ?? '').toLowerCase().match(/[a-z0-9][a-z0-9-]{2,}/g) ?? []))
  return ledger.skills.filter(skill => skill.status !== 'retired').map(skill => {
    const words = new Set((String(skill.name) + ' ' + String(skill.description ?? '') + ' ' + String(skill.whenToUse ?? '') + ' ' + (Array.isArray(skill.tags) ? skill.tags.join(' ') : '')).toLowerCase().match(/[a-z0-9][a-z0-9-]{2,}/g) ?? [])
    let score = 0
    for (const word of words) if (tokens.has(word)) score++
    return { name: skill.name, hub: inferSkillHub(skill), description: skill.description ?? '', score }
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score)
}

function catalogCoverage(ledger) {
  const active = ledger.skills.filter(skill => skill.status !== 'retired')
  const groups = new Map()
  for (const skill of active) {
    const hub = inferSkillHub(skill)
    if (!groups.has(hub)) groups.set(hub, [])
    groups.get(hub).push(skill.name)
  }
  const hubs = [...groups.entries()].map(([name, leaves]) => ({ name, leaves }))
  let tokens = 0
  for (const skill of ledger.skills) tokens += String(skill.name ?? '').length + String(skill.description ?? '').length + 2
  const descCounts = new Map()
  for (const skill of active) { const d = normalizedText(skill.description); if (d) descCounts.set(d, (descCounts.get(d) || 0) + 1) }
  return { hubs, orphanLeaves: active.filter(skill => !skill.hub).map(skill => skill.name), missingWhenToUse: active.filter(skill => descriptionAudit(skill).missingWhenToUse).map(skill => skill.name), duplicateDescriptions: [...descCounts.entries()].filter(([, count]) => count > 1).map(([description]) => description), catalogTokensApprox: Math.ceil(tokens / 4) }
}

async function knowledgeStatusSnapshot() {
  const ledger = await readLedger()
  return {
    version: ledger.version,
    skills: ledger.skills.map(skill => ({
      name: skill.name,
      description: skill.description ?? '',
      whenToUse: skill.whenToUse ?? '',
      lifecycle: skill.lifecycle,
      status: skill.status,
      origin: skill.origin ?? null,
      useCount: skill.useCount ?? 0,
      lastUsedAt: skill.lastUsedAt ?? null,
      updatedAt: skill.updatedAt ?? null,
      supersededBy: skill.supersededBy ?? null,
      outcomeCounts: skill.outcomeCounts ?? null,
      lastUseOutcome: skill.lastUseOutcome ?? null,
      retirementReview: skill.retirementReview ?? null,
      retirementCandidates: retirementCandidatesFor(skill),
      evals: Array.isArray(skill.evals) ? skill.evals : [],
      evalSummary: evalSummaryFor(skill),
      descriptionAudit: descriptionAudit(skill),
      freshness: skill.freshness ?? null,
      freshnessStatus: freshnessStatusFor(skill),
      researchNeeded: researchNeededFor(skill),
      researchLog: Array.isArray(skill.researchLog) ? skill.researchLog : [],
      hub: inferSkillHub(skill),
      tags: Array.isArray(skill.tags) ? skill.tags : [],
      activation: skill.activation ?? 'leaf',
    })),
    catalog: catalogCoverage(ledger),
    retirementCandidateCount: ledger.skills.reduce((count, skill) => count + (retirementCandidatesFor(skill).length > 0 ? 1 : 0), 0),
  }
}

export async function apply(ctx) {
  const disposers = []

  await ctx.sessionProjections.register({
    key: 'knowledgeDistiller',
    stateSchema: projectionStateSchema,
    stateVersion: 2,
    init: () => ({ errors: 0, corrections: 0, knowledgeActions: 0, skills: [], pending: {} }),
    apply: projectionApply,
    wire: {
      viewSchema: projectionStateSchema,
      view: state => state,
      summary: false,
    },
  })

  const knowledgeDistillerBody = await readFile(new URL('./skills/knowledge-distiller.md', import.meta.url), 'utf8')
  const researchFirstBody = await readFile(new URL('./skills/research-first.md', import.meta.url), 'utf8')
  const knowledgeDistillerPath = fileURLToPath(new URL('./skills/knowledge-distiller.md', import.meta.url))
  const researchFirstPath = fileURLToPath(new URL('./skills/research-first.md', import.meta.url))
  const skillsDirectory = path.dirname(knowledgeDistillerPath)

  disposers.push(ctx.skills.register({
    name: 'knowledge-distiller',
    description: 'Capture reusable work knowledge and distill it into a curated skill.',
    whenToUse: 'Use after solving a blocker, finding a better method, or noticing reusable work knowledge.',
    content: knowledgeDistillerBody,
    source: 'bundle:dsh-knowledge-distiller',
    path: knowledgeDistillerPath,
    resourceBase: { kind: 'directory', path: skillsDirectory },
    invocation: { modelInvocable: true, userInvocable: true },
  }))

  disposers.push(ctx.skills.register({
    name: 'research-first',
    description: 'Search for an existing solution before trial-and-error.',
    whenToUse: 'Use when blocked, when a method may be outdated, or before repeating failed attempts.',
    content: researchFirstBody,
    source: 'bundle:dsh-knowledge-distiller',
    path: researchFirstPath,
    resourceBase: { kind: 'directory', path: skillsDirectory },
    invocation: { modelInvocable: true, userInvocable: true },
  }))

  await reconcileSkills(ctx)
  let reconcileChain = Promise.resolve()
  const scheduleReconcile = () => {
    reconcileChain = reconcileChain
      .then(() => reconcileSkills(ctx))
      .catch(error => ctx.logger?.warn?.(`knowledge-distiller: skill catalog reconciliation failed: ${String(error)}`))
  }
  disposers.push(ctx.on('skills/change', () => {
    scheduleReconcile()
  }))
  disposers.push(ctx.on('agent/created', () => {
    scheduleReconcile()
  }))

  disposers.push(ctx.tools.register({
    name: 'knowledge',
    host: 'independent',
    description: 'Capture knowledge, distill a skill, or curate its six-verb lifecycle.',
    parameters: objectParameters({
      action: {
        type: 'string',
        required: true,
        enum: [...KNOWLEDGE_ACTIONS],
        description: 'capture | distill | curate.',
      },
      kind: {
        type: 'string',
        enum: [...CAPTURE_KINDS],
        description: 'capture: insight | blocker | success | outdated-method.',
      },
      trigger: {
        type: 'string',
        description: 'capture: when to reuse.',
      },
      content: {
        type: 'string',
        description: 'capture/distill/curate: knowledge or full replacement skill body.',
      },
      append: {
        type: 'string',
        description: 'curate: optional text appended to the skill body; use for additive strengthening.',
      },
      evidence: {
        type: 'string',
        description: 'Evidence; required for retire/consolidate.',
      },
      source: {
        type: 'string',
        description: 'Optional source URL or path.',
      },
      name: {
        type: 'string',
        description: 'distill/curate: skill name.',
      },
      description: {
        type: 'string',
        description: 'distill/curate: catalog description.',
      },
      whenToUse: {
        type: 'string',
        description: 'distill/curate: when to use.',
      },
      lifecycle: {
        type: 'string',
        enum: [...LIFECYCLE_ACTIONS],
        description: 'curate: Use/Improve/Strengthen/Consolidate/Organize/Retire (wire: keep-using|improve|strengthen|consolidate|organize|retire).',
      },
      reason: {
        type: 'string',
        description: 'curate: why.',
      },
      supersededBy: {
        type: 'string',
        description: 'curate consolidate: replacement skill.',
      },
      reasonCode: {
        type: 'string',
        enum: [...RETIREMENT_REASON_CODES],
        description: 'curate retire: required evidence-based reason code; never age or unused alone.',
      },
    }),
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string' },
          message: { type: 'string' },
        },
        required: ['action', 'message'],
      },
      render: (_args, value) => textBlock(value.message),
    },
    async execute(args, execution) {
      if (!KNOWLEDGE_ACTIONS.includes(args.action)) throw new Error(`Invalid knowledge action: ${args.action}`)
      const agent = execution?.agent ?? lastKnowledgeAgent
      return withLedgerLock(async () => {
        if (args.action === 'capture') return captureKnowledge(args, agent)
        if (args.action === 'distill') return distillKnowledge(args)
        return curateKnowledge(args)
      })
    },
  }))

  disposers.push(ctx.commands.register({
    name: 'knowledge-status',
    description: 'Show all skills managed by knowledge-distiller and their six-verb lifecycle status.',
    async handler() {
      try {
        return { kind: 'success', text: JSON.stringify(await knowledgeStatusSnapshot()) }
      } catch (error) {
        return { kind: 'error', text: String(error) }
      }
    },
  }))

  disposers.push(ctx.commands.register({
    name: 'knowledge-eval',
    description: 'Record a skill eval result (JSON: name, suite, heldOut, passed, score, tokens, durationMs).',
    async handler(invocation) {
      try {
        const parsed = JSON.parse(invocation?.rawInput ?? '')
        const result = await withLedgerLock(() => recordSkillEval(parsed))
        return { kind: 'success', text: JSON.stringify(result) }
      } catch (error) { return { kind: 'error', text: String(error) } }
    },
  }))

  disposers.push(ctx.commands.register({
    name: 'knowledge-freshness',
    description: 'Record a skill freshness check (JSON: name, checkedAt, sources, outdated, replacement, horizonDays).',
    async handler(invocation) {
      try { return { kind: 'success', text: JSON.stringify(await withLedgerLock(() => recordSkillFreshness(JSON.parse(invocation?.rawInput ?? '')))) } } catch (error) { return { kind: 'error', text: String(error) } }
    },
  }))

  disposers.push(ctx.commands.register({
    name: 'knowledge-research',
    description: 'Record a blocker/freshness research result for a skill (JSON: name, queries, sources, findings, applicability, decision).',
    async handler(invocation) {
      try { return { kind: 'success', text: JSON.stringify(await withLedgerLock(() => recordSkillResearch(JSON.parse(invocation?.rawInput ?? '')))) } } catch (error) { return { kind: 'error', text: String(error) } }
    },
  }))

  disposers.push(ctx.commands.register({
    name: 'knowledge-search',
    description: 'Search active skills by task text; returns scored leaf candidates and their hub.',
    async handler(invocation) {
      try {
        const ledger = await readLedger()
        const results = searchSkills(ledger, invocation?.rawInput ?? '')
        return { kind: 'success', text: JSON.stringify({ query: invocation?.rawInput ?? '', results }) }
      } catch (error) { return { kind: 'error', text: String(error) } }
    },
  }))

  disposers.push(ctx.tools.guard(execution => {
    const agent = execution.agent
    if (agent === undefined || execution.parent !== undefined) return undefined
    const entries = failureState.get(agent)
    if (entries === undefined) return undefined
    const key = signatureOf(execution)
    const entry = entries.get(key)
    if (entry === undefined) return undefined
    if (Date.now() - entry.updatedAt > FAILURE_TTL_MS) {
      entries.delete(key)
      return undefined
    }
    if (entry.failures < FAILURE_THRESHOLD) return undefined
    return {
      reason: `Knowledge distiller blocked a third identical failed call to “${execution.name}”. Use research-first or change one input before retrying.`,
      info: {
        name: 'knowledge-distiller',
        code: 'REPEATED_FAILED_CALL',
      },
    }
  }))

  disposers.push(ctx.tools.guard(execution => {
    if (execution.name !== 'plugin_manager') return undefined
    const args = parsedExecutionArguments(execution)
    if (args.action === 'set_bundle' && args.enabled === false) {
      return {
        reason: 'SET_BUNDLE_DISABLE_BLOCKED: Disabling a bundle can remove the active preset and its tools, including plugin_manager. Use plugin_manager set_plugin for a reload. If a bundle really must be disabled, get explicit user approval and verify no active session depends on its preset.',
        info: { name: 'knowledge-distiller', code: 'SET_BUNDLE_DISABLE_BLOCKED' },
      }
    }
    return undefined
  }))

  disposers.push(ctx.tools.guard(execution => {
    if (execution.name !== 'cua_run_code') return undefined
    const args = parsedExecutionArguments(execution)
    const code = typeof args.code === 'string' ? args.code : ''
    if (/\bStop-Process\b|\btaskkill\b|\bschtasks\b/i.test(code) || /Start-Process[^\n]*DeepSeek Harness/i.test(code)) {
      return {
        reason: 'PROCESS_RESTART_BLOCKED: Do not stop or restart the shared DSH process from an agent turn; it interrupts other sessions. Use plugin_manager set_plugin for plugin reload. Process-wide restart requires explicit user approval and a user-operated action.',
        info: { name: 'knowledge-distiller', code: 'PROCESS_RESTART_BLOCKED' },
      }
    }
    return undefined
  }))

  disposers.push(ctx.on('tools/post-execute', async (execution, result, next) => {
    const downstream = await next()
    const agent = execution.agent
    if (agent !== undefined && execution.parent === undefined) {
      const activity = activityFor(agent)
      activity.toolCalls += 1
      if (result.isError) activity.toolFailures = (activity.toolFailures ?? 0) + 1
      if (execution.name === 'skill' && !result.isError) activity.skillLoads += 1
      if (['subagent', 'subagent_fork', 'workflow'].includes(execution.name) && !result.isError) activity.subagentStarts += 1
    }
    if (agent !== undefined && execution.parent === undefined && execution.name === 'skill' && !result.isError) {
      try {
        await recordSkillUse(agent, execution)
      } catch (error) {
        ctx.logger?.warn?.(`knowledge-distiller: skill usage tracking failed: ${String(error)}`)
      }
    }
    if (agent === undefined || execution.parent !== undefined || execution.name === 'knowledge') return downstream
    if (!result.isError) {
      clearToolFailures(agent, execution)
      return downstream
    }
    if (result.error?.info?.code === 'REPEATED_FAILED_CALL') return downstream
    try {
      const captured = await autoCaptureFailure(agent, execution, result)
      const entries = agentFailures(agent)
      const key = signatureOf(execution)
      const previous = entries.get(key)
      const failures = (previous?.failures ?? 0) + 1
      entries.set(key, { failures, updatedAt: Date.now() })
      if (failures >= FAILURE_THRESHOLD && captured !== undefined) captured.strong = true
      if (failures !== FAILURE_THRESHOLD) return downstream
      const text = failureText(result)
      const reminder = noticeMessage(
        `Research-first: “${execution.name}” has failed ${failures} times with the same arguments. ${failureAdvice(text)} Before retrying, search official documentation or issue trackers for this exact error. If a known solution exists, follow it and record the source.`,
        `${execution.name} × ${failures}`,
      )
      return {
        ...downstream,
        additionalContexts: [reminder, ...downstream.additionalContexts ?? []],
      }
    } catch (error) {
      ctx.logger?.warn?.(`knowledge-distiller: automatic capture failed: ${String(error)}`)
      return downstream
    }
  }))

  disposers.push(ctx.on('tools/pre-execute', async (execution, next) => {
    if (execution?.name === 'knowledge') lastKnowledgeAgent = execution.agent
    return next()
  }))

  disposers.push(ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next()
    try {
      for (const message of payload.messages) {
        if (message.source?.kind === 'user') {
          await autoCaptureUserCorrection(payload.agent, message)
        }
      }
    } catch (error) {
      ctx.logger?.warn?.(`knowledge-distiller: user correction capture failed: ${String(error)}`)
    }
    return decision
  }))

  disposers.push(ctx.on('agent/turn-stopping', ({ agent, turn }) => {
    if (handledTurns.get(agent) === turn) return
    if (lastAssistantIsReasoningOnly(agent)) {
      turnActivity.delete(agent)
      return
    }
    const pending = pendingCandidates.get(agent)
    const records = pending === undefined ? [] : [...pending.values()]
    const strong = records.some(record => record.strong === true) || records.length >= 3
    const activity = turnActivity.get(agent)
    turnActivity.delete(agent)
    const substantial = activity !== undefined && (activity.skillLoads > 0 || activity.subagentStarts > 0 || activity.toolCalls >= 20)
    if (strong) {
      try {
        agent.steer(knowledgeDecisionMessage(records))
        if (pending !== undefined) pending.clear()
        handledTurns.set(agent, turn)
      } catch (error) {
        ctx.logger?.warn?.(`knowledge-distiller: milestone decision gate failed: ${String(error)}`)
      }
      return
    }
    if (substantial) {
      handledTurns.set(agent, turn)
      try {
        agent.steer(knowledgeHarvestMessage(activity))
      } catch (error) {
        ctx.logger?.warn?.(`knowledge-distiller: harvest gate failed: ${String(error)}`)
      }
    }
  }))

  return () => {
    for (const dispose of disposers.reverse()) dispose()
  }
}

export { reconcileSkills }
