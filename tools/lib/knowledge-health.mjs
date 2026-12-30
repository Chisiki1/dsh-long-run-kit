import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

export const EMERGENCY_CHAR_CEILING = 20000
export const MAIN_SOFT_TOKEN_ALARM = 4300
export const REFERENCE_STALE_DAYS = 30

export function parseFrontmatter(text) {
  const match = String(text ?? '').match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!match) return {}
  const result = {}
  let currentBlock
  for (const line of match[1].split(/\r?\n/)) {
    if (/^\s+/.test(line) && currentBlock) {
      const pair = line.trim().match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
      if (pair) result[currentBlock][pair[1]] = pair[2].replace(/^"|"$/g, '')
      continue
    }
    const pair = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (!pair) continue
    currentBlock = undefined
    if (pair[2].trim() === '') {
      currentBlock = pair[1]
      result[currentBlock] = {}
    } else {
      result[pair[1]] = pair[2].replace(/^"|"$/g, '')
    }
  }
  return result
}

export function evaluateKnowledgeHealth({ mainSkillPath, referencesDir, roundLog = [], ledger = undefined, now = new Date() }) {
  const mainText = readFileSync(mainSkillPath, 'utf8')
  const headings = mainText.split(/\r?\n/).filter(line => /^#{1,6}\s/.test(line)).map(line => line.trim())
  const duplicateHeadings = [...new Set(headings.filter((heading, index) => headings.indexOf(heading) !== index))]
  const mainChars = mainText.length
  const mainTokensApprox = Math.ceil(mainChars / 3.5)
  const softAlarms = []
  if (mainChars > 15000 || mainTokensApprox > MAIN_SOFT_TOKEN_ALARM) softAlarms.push('main skill above soft budget; consider moving incident detail to a reference')
  const emergencyProblems = []
  if (mainChars > EMERGENCY_CHAR_CEILING) emergencyProblems.push(`main skill exceeds emergency ceiling ${EMERGENCY_CHAR_CEILING}: ${mainChars}`)
  if (duplicateHeadings.length > 0) emergencyProblems.push('duplicate main headings: ' + duplicateHeadings.join(', '))

  const referenceFiles = readdirSync(referencesDir).filter(name => name.endsWith('.md'))
  const references = []
  const missingMetadata = []
  const missingReferenceLinks = []
  const staleReferences = []
  for (const file of referenceFiles) {
    const full = path.join(referencesDir, file)
    const text = readFileSync(full, 'utf8')
    const meta = parseFrontmatter(text)
    for (const key of ['trigger', 'scope', 'source', 'lastVerified', 'supersedes', 'owner']) {
      if (typeof meta[key] !== 'string' || meta[key].trim().length === 0) missingMetadata.push(`${file}:${key}`)
    }
    if (meta.metadata?.layer !== 'reference') missingMetadata.push(`${file}:metadata.layer`)
    if (!mainText.includes(`references/${file}`)) missingReferenceLinks.push(file)
    const verified = Date.parse(meta.lastVerified)
    const ageDays = Number.isFinite(verified) ? (now.getTime() - verified) / 86400000 : Infinity
    if (!Number.isFinite(ageDays) || ageDays > REFERENCE_STALE_DAYS) staleReferences.push(file)
    references.push({ file, chars: text.length, metadata: meta, ageDays: Number.isFinite(ageDays) ? Math.round(ageDays * 10) / 10 : null })
  }
  const triggerCounts = new Map()
  for (const ref of references) {
    const trigger = String(ref.metadata.trigger ?? '').trim().toLowerCase()
    if (trigger) triggerCounts.set(trigger, (triggerCounts.get(trigger) ?? 0) + 1)
  }
  const duplicateReferenceTriggers = [...triggerCounts.entries()].filter(([, count]) => count > 1).map(([trigger]) => trigger)

  const entries = Array.isArray(roundLog) ? roundLog : []
  const mainLoadRounds = entries.filter(entry => Array.isArray(entry?.skillsUsed) && entry.skillsUsed.includes('long-run-campaign')).length
  const hitRounds = entries.filter(entry => {
    const text = `${entry?.progressEvidence ?? ''} ${(Array.isArray(entry?.newEvidence) ? entry.newEvidence : []).join(' ')}`
    return referenceFiles.some(file => text.includes(file))
  }).length
  const hitRate = entries.length === 0 ? null : hitRounds / entries.length
  const fingerprints = new Map()
  let duplicateEvidenceCount = 0
  for (const entry of entries) {
    const fp = JSON.stringify({ result: entry?.result, progressEvidence: entry?.progressEvidence, newEvidence: entry?.newEvidence })
    if (fingerprints.has(fp)) duplicateEvidenceCount++
    else fingerprints.set(fp, entry)
  }
  const duplicateEvidenceRate = entries.length === 0 ? 0 : duplicateEvidenceCount / entries.length
  const contractProblems = []
  if (missingMetadata.length > 0) contractProblems.push('reference metadata missing: ' + missingMetadata.join(', '))
  if (missingReferenceLinks.length > 0) contractProblems.push('references not reachable from main skill: ' + missingReferenceLinks.join(', '))
  if (duplicateReferenceTriggers.length > 0) contractProblems.push('duplicate reference triggers: ' + duplicateReferenceTriggers.join(', '))
  if (references.length === 0) contractProblems.push('no on-demand references found')
  return {
    ok: emergencyProblems.length === 0 && contractProblems.length === 0,
    main: { chars: mainChars, tokensApprox: mainTokensApprox, headings: headings.length, duplicateHeadings, emergencyCeiling: EMERGENCY_CHAR_CEILING, softTokenAlarm: MAIN_SOFT_TOKEN_ALARM },
    references,
    softAlarms,
    emergencyProblems,
    contractProblems,
    retrieval: {
      decisions: entries.length,
      mainLoadRounds,
      mainTokensLoadedTotal: mainLoadRounds * mainTokensApprox,
      mainTokensPerDecision: mainLoadRounds === 0 ? 0 : mainTokensApprox,
      referenceHits: hitRounds,
      referenceHitRate: hitRate,
      missingReferenceRate: hitRate === null ? null : 1 - hitRate,
      duplicateEvidenceRate,
      staleReferenceRate: references.length === 0 ? null : staleReferences.length / references.length,
      staleReferences,
      recurrenceAfterFixes: duplicateEvidenceCount,
    },
    ledgerSkillCount: Array.isArray(ledger?.skills) ? ledger.skills.length : null,
  }
}
