#!/usr/bin/env node
// Audit the two-layer skill catalog.
//
// Repository audit (default):
//   node tools/check-skill-catalog.mjs [--ledger <file>]
//   Validates every layered skill shipped in this repository: frontmatter,
//   metadata.layer, size budgets, reference metadata and reference links.
//   With --ledger, also verifies managed ledger entries (version, hash, history).
//
// Installed audit:
//   node tools/check-skill-catalog.mjs --installed [--skills-dir <dir>] [--ledger <file>]
//   Validates the user-managed skills in the DSH skills directory against the
//   knowledge-distiller ledger.

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const MAX_MAIN_CHARS = 15000
const EMERGENCY_CHARS = 20000
const REQUIRED_REF_META = ['trigger', 'scope', 'source', 'lastVerified', 'supersedes', 'owner']

function parseArgs(argv) {
  const args = { installed: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--installed') args.installed = true
    else if (a === '--skills-dir') args.skillsDir = argv[++i]
    else if (a === '--ledger') args.ledger = argv[++i]
    else if (a === '--help' || a === '-h') args.help = true
    else throw new Error('Unknown argument: ' + a)
  }
  return args
}

function dshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
}

function defaultSkillsDir() {
  return process.env.DSH_SKILLS_ROOT || path.join(dshHome(), 'skills')
}

function defaultLedgerPath() {
  const root = process.env.DSH_KNOWLEDGE_ROOT || path.join(dshHome(), 'knowledge')
  return path.join(root, 'ledger.json')
}

function parseFrontmatter(text) {
  const match = String(text ?? '').match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!match) return {}
  const out = {}
  let block
  for (const line of match[1].split(/\r?\n/)) {
    if (/^\s+/.test(line) && block) {
      const pair = line.trim().match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
      if (pair) out[block][pair[1]] = pair[2].replace(/^"|"$/g, '')
      continue
    }
    const pair = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (!pair) continue
    block = undefined
    if (pair[2].trim() === '') { block = pair[1]; out[pair[1]] = {} }
    else out[pair[1]] = pair[2].replace(/^"|"$/g, '')
  }
  return out
}

function frontmatterProblems(text, { requireSkillKeys = true } = {}) {
  const out = []
  const match = String(text ?? '').match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!match) return ['missing YAML frontmatter']
  const lines = match[1].split(/\r?\n/)
  const top = new Set()
  let block = null
  const nested = new Map()
  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    if (/^\s+/.test(line)) {
      const pair = line.trim().match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
      if (pair && block) {
        if (!nested.has(block)) nested.set(block, new Set())
        if (nested.get(block).has(pair[1])) out.push(`duplicate key ${block}.${pair[1]}`)
        nested.get(block).add(pair[1])
        const value = pair[2].trim()
        if (value && !/^["']/.test(value) && /:\s/.test(value)) out.push(`unquoted colon in ${block}.${pair[1]}`)
      }
      continue
    }
    const pair = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (!pair) continue
    if (top.has(pair[1])) out.push(`duplicate top-level key ${pair[1]}`)
    top.add(pair[1])
    block = pair[2].trim() === '' ? pair[1] : null
    const value = pair[2].trim()
    if (value && !/^["']/.test(value) && /:\s/.test(value)) out.push(`unquoted colon in ${pair[1]}`)
  }
  if (requireSkillKeys) {
    for (const key of ['name', 'description', 'whenToUse']) if (!top.has(key)) out.push(`missing ${key}`)
  }
  return out
}

function auditSkill({ name, mainPath, requireReference, ledger }) {
  const item = { name, mainPath, mainChars: null, referenceFiles: [], ledger: null, problems: [] }
  const add = problem => { item.problems.push(problem) }
  if (!fs.existsSync(mainPath)) {
    add('main skill file missing')
    return item
  }
  const text = fs.readFileSync(mainPath, 'utf8')
  const meta = parseFrontmatter(text)
  item.mainChars = text.length
  for (const problem of frontmatterProblems(text)) add(`frontmatter: ${problem}`)
  if (meta.name !== name) add(`frontmatter name must be ${name}`)
  if (meta.metadata?.layer !== 'main') add('metadata.layer must be main')
  if (text.length > EMERGENCY_CHARS) add(`main exceeds emergency ceiling ${EMERGENCY_CHARS}: ${text.length}`)
  if (text.length > MAX_MAIN_CHARS) add(`main exceeds soft threshold ${MAX_MAIN_CHARS}: ${text.length}`)

  const refDir = path.join(path.dirname(mainPath), 'references')
  const refFiles = fs.existsSync(refDir) ? fs.readdirSync(refDir).filter(file => file.endsWith('.md')) : []
  for (const file of refFiles) {
    const full = path.join(refDir, file)
    const refText = fs.readFileSync(full, 'utf8')
    const refMeta = parseFrontmatter(refText)
    item.referenceFiles.push({ file, chars: refText.length, layer: refMeta.metadata?.layer ?? null })
    for (const problem of frontmatterProblems(refText, { requireSkillKeys: false })) add(`reference ${file} frontmatter: ${problem}`)
    if (refMeta.metadata?.layer !== 'reference') add(`reference ${file}: metadata.layer must be reference`)
    for (const key of REQUIRED_REF_META) {
      if (typeof refMeta[key] !== 'string' || refMeta[key].trim().length === 0) add(`reference ${file}: missing ${key}`)
    }
    if (!text.includes(`references/${file}`)) add(`main does not link references/${file}`)
  }
  if (requireReference && refFiles.length === 0) add('requires at least one reference file')

  if (ledger) {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(mainPath)).digest('hex')
    const entry = (ledger.skills || []).find(skill => skill.name === name)
    if (!entry) {
      item.ledger = null
      add('ledger entry missing')
    } else {
      item.ledger = {
        status: entry.status,
        managed: entry.managed,
        version: entry.version ?? null,
        lastChangeHash: entry.lastChangeHash ?? null,
        changeHistory: Array.isArray(entry.changeHistory) ? entry.changeHistory.length : 0,
        hashMatches: entry.lastChangeHash === hash,
        fileHash: hash,
      }
      if (entry.status !== 'active') add('ledger status must be active')
      if (entry.managed !== true) add('ledger managed must be true')
      if (!Number.isInteger(entry.version) || entry.version < 1) add('ledger version must be a positive integer')
      if (entry.lastChangeHash !== hash) add('ledger lastChangeHash does not match current main skill file')
      if (!Array.isArray(entry.changeHistory) || entry.changeHistory.length === 0) add('ledger changeHistory missing')
    }
  }
  return item
}

const args = parseArgs(process.argv.slice(2))
if (args.help) {
  console.log('Usage: node tools/check-skill-catalog.mjs [--installed] [--skills-dir <dir>] [--ledger <file>]')
  process.exit(0)
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
let ledger
const ledgerPath = path.resolve(args.ledger || defaultLedgerPath())
if (args.ledger || args.installed) {
  if (fs.existsSync(ledgerPath)) ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'))
  else if (args.installed) throw new Error('ledger not found: ' + ledgerPath + ' (enable dsh-knowledge-distiller first)')
}

const report = []
if (args.installed) {
  const skillsDir = path.resolve(args.skillsDir || defaultSkillsDir())
  const names = new Set()
  if (fs.existsSync(skillsDir)) {
    for (const dirent of fs.readdirSync(skillsDir, { withFileTypes: true })) {
      if (dirent.isDirectory() && fs.existsSync(path.join(skillsDir, dirent.name, 'SKILL.md'))) names.add(dirent.name)
    }
  }
  for (const name of [...names].sort()) {
    const entry = (ledger.skills || []).find(skill => skill.name === name)
    if (entry && entry.status !== 'active') continue
    report.push(auditSkill({ name, mainPath: path.join(skillsDir, name, 'SKILL.md'), requireReference: false, ledger }))
  }
} else {
  const skillsDir = path.join(repoRoot, 'skills')
  const names = fs.existsSync(skillsDir)
    ? fs.readdirSync(skillsDir, { withFileTypes: true }).filter(d => d.isDirectory() && fs.existsSync(path.join(skillsDir, d.name, 'SKILL.md'))).map(d => d.name).sort()
    : []
  for (const name of names) {
    report.push(auditSkill({ name, mainPath: path.join(skillsDir, name, 'SKILL.md'), requireReference: false, ledger }))
  }
  report.push(auditSkill({
    name: 'long-run-campaign',
    mainPath: path.join(repoRoot, 'bundles', 'dsh-long-run-campaign', 'skills', 'long-run-campaign.md'),
    requireReference: true,
    ledger,
  }))
}

const problems = []
for (const item of report) for (const problem of item.problems) problems.push(`${item.name}: ${problem}`)
const ok = problems.length === 0
console.log(JSON.stringify({ kind: 'skill-catalog-audit', at: new Date().toISOString(), mode: args.installed ? 'installed' : 'repo', ok, audited: report.length, skills: report, problems }, null, 2))
if (!ok) process.exitCode = 1
