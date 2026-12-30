#!/usr/bin/env node
// Adopt installed skills into the knowledge-distiller ledger so that every
// layered skill has a version, a current file hash and a change-history entry.
//
// Usage:
//   node tools/adopt-skills.mjs [--skills-dir <dir>] [--ledger <file>]
//                               [--bundle-skill <name>=<file>]... [--dry-run]
//
// Defaults:
//   skills-dir = $DSH_SKILLS_ROOT || $DSH_HOME/skills || ~/.dsh/skills
//   ledger     = $DSH_KNOWLEDGE_ROOT/ledger.json || $DSH_HOME/knowledge/ledger.json

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

function parseArgs(argv) {
  const args = { bundleSkills: [], dryRun: false, includeBundleSkill: true }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--skills-dir') args.skillsDir = argv[++i]
    else if (a === '--ledger') args.ledger = argv[++i]
    else if (a === '--bundle-skill') args.bundleSkills.push(argv[++i])
    else if (a === '--dry-run') args.dryRun = true
    else if (a === '--no-bundle-skill') args.includeBundleSkill = false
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

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex')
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
    if (pair[2].trim() === '') { block = pair[1]; out[block] = {} }
    else out[pair[1]] = pair[2].replace(/^"|"$/g, '')
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
if (args.help) {
  console.log('Usage: node tools/adopt-skills.mjs [--skills-dir <dir>] [--ledger <file>] [--bundle-skill <name>=<file>]... [--dry-run]')
  process.exit(0)
}

const skillsDir = path.resolve(args.skillsDir || defaultSkillsDir())
const ledgerPath = path.resolve(args.ledger || defaultLedgerPath())
const now = new Date().toISOString()

let ledger
if (fs.existsSync(ledgerPath)) {
  ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'))
  if (ledger?.version !== 1 || !Array.isArray(ledger.skills)) {
    throw new Error(`Ledger at ${ledgerPath} has an invalid shape/version; refusing to modify it.`)
  }
} else {
  ledger = { version: 1, skills: [] }
}

const targets = []
if (fs.existsSync(skillsDir)) {
  for (const dirent of fs.readdirSync(skillsDir, { withFileTypes: true })) {
    if (!dirent.isDirectory()) continue
    const file = path.join(skillsDir, dirent.name, 'SKILL.md')
    if (!fs.existsSync(file)) continue
    targets.push({ name: dirent.name, file })
  }
} else {
  console.error(`skills directory not found: ${skillsDir}`)
}
for (const spec of args.bundleSkills) {
  const index = spec.indexOf('=')
  if (index <= 0) throw new Error('--bundle-skill expects <name>=<file>: ' + spec)
  const name = spec.slice(0, index)
  const file = path.resolve(spec.slice(index + 1))
  if (!fs.existsSync(file)) throw new Error('bundle skill not found: ' + file)
  targets.push({ name, file })
}
if (args.includeBundleSkill) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const bundleSkill = path.join(repoRoot, 'bundles', 'dsh-long-run-campaign', 'skills', 'long-run-campaign.md')
  if (fs.existsSync(bundleSkill) && !targets.some(target => target.name === 'long-run-campaign')) {
    targets.push({ name: 'long-run-campaign', file: bundleSkill })
  }
}

const results = []
for (const target of targets) {
  const text = fs.readFileSync(target.file, 'utf8')
  const meta = parseFrontmatter(text)
  const hash = sha256(text)
  let entry = ledger.skills.find(skill => skill.name === target.name)
  const beforeHash = entry?.lastChangeHash ?? null
  const alreadyManaged = entry
    && entry.status === 'active'
    && entry.managed === true
    && Number.isInteger(entry.version)
    && entry.lastChangeHash === hash
    && Array.isArray(entry.changeHistory)
    && entry.changeHistory.length > 0
  if (alreadyManaged) {
    results.push({ name: target.name, action: 'unchanged', version: entry.version, hash: hash.slice(0, 12) })
    continue
  }
  if (!entry) {
    entry = {
      name: target.name,
      description: meta.description ?? '',
      whenToUse: meta.whenToUse ?? '',
      lifecycle: 'keep-using',
      status: 'active',
      createdAt: now,
      updatedAt: now,
      lastVerifiedAt: now,
      evidence: [],
      source: target.file,
      origin: 'user-dsh',
      managed: true,
    }
    ledger.skills.push(entry)
  }
  const nextVersion = Number.isInteger(entry.version) ? entry.version + 1 : 1
  entry.description = entry.description || meta.description || ''
  entry.whenToUse = entry.whenToUse || meta.whenToUse || ''
  entry.version = nextVersion
  entry.lastChangeHash = hash
  entry.lastChangeAt = now
  entry.updatedAt = now
  entry.lastVerifiedAt = now
  entry.status = 'active'
  entry.managed = true
  entry.changeHistory = Array.isArray(entry.changeHistory) ? entry.changeHistory : []
  entry.changeHistory.push({
    at: now,
    version: nextVersion,
    lifecycle: 'keep-using',
    mode: 'adopt',
    beforeHash,
    afterHash: hash,
    note: 'Adopted into the managed skill ledger with a current file hash.',
  })
  entry.evidence = Array.isArray(entry.evidence) ? entry.evidence : []
  entry.evidence.push(`Managed skill adoption ${now}: ${beforeHash ? beforeHash.slice(0, 12) : 'new'} -> ${hash.slice(0, 12)}.`)
  results.push({ name: target.name, action: entry.changeHistory.length === 1 ? 'adopted' : 'updated', version: nextVersion, hash: hash.slice(0, 12) })
}

if (!args.dryRun) {
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true })
  const temp = ledgerPath + '.tmp-' + process.pid + '-' + Date.now()
  fs.writeFileSync(temp, JSON.stringify(ledger, null, 2) + '\n', 'utf8')
  fs.renameSync(temp, ledgerPath)
}

console.log(JSON.stringify({ kind: 'adopt-skills', at: now, ledger: ledgerPath, skillsDir, dryRun: args.dryRun, results }, null, 2))
