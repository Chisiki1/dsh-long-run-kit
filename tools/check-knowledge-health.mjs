#!/usr/bin/env node
// Measure the retrieval health of a two-layer skill.
//
// Usage:
//   node tools/check-knowledge-health.mjs [--state <RUNSTATE.json>]
//        [--main <main-skill.md>] [--references <references-dir>] [--ledger <file>]
//
// Defaults:
//   main       = bundles/dsh-long-run-campaign/skills/long-run-campaign.md
//   references = bundles/dsh-long-run-campaign/skills/references
//   state      = optional; without it the retrieval metrics are empty
//   ledger     = $DSH_KNOWLEDGE_ROOT/ledger.json || $DSH_HOME/knowledge/ledger.json

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { evaluateKnowledgeHealth } from './lib/knowledge-health.mjs'

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--state') args.state = argv[++i]
    else if (a === '--main') args.main = argv[++i]
    else if (a === '--references') args.references = argv[++i]
    else if (a === '--ledger') args.ledger = argv[++i]
    else if (a === '--help' || a === '-h') args.help = true
    else throw new Error('Unknown argument: ' + a)
  }
  return args
}

function dshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
}

const args = parseArgs(process.argv.slice(2))
if (args.help) {
  console.log('Usage: node tools/check-knowledge-health.mjs [--state <RUNSTATE.json>] [--main <main-skill.md>] [--references <references-dir>] [--ledger <file>]')
  process.exit(0)
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const mainSkillPath = path.resolve(args.main || path.join(repoRoot, 'bundles', 'dsh-long-run-campaign', 'skills', 'long-run-campaign.md'))
const referencesDir = path.resolve(args.references || path.join(path.dirname(mainSkillPath), 'references'))

let roundLog = []
if (args.state) {
  const state = JSON.parse(fs.readFileSync(args.state, 'utf8'))
  roundLog = Array.isArray(state.roundLog) ? state.roundLog : []
}

let ledger
const ledgerPath = path.resolve(args.ledger || path.join(process.env.DSH_KNOWLEDGE_ROOT || path.join(dshHome(), 'knowledge'), 'ledger.json'))
if (fs.existsSync(ledgerPath)) {
  try { ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8')) } catch { ledger = undefined }
}

const result = evaluateKnowledgeHealth({ mainSkillPath, referencesDir, roundLog, ledger })
console.log(JSON.stringify({ kind: 'knowledge-health', at: new Date().toISOString(), ...result }, null, 2))
if (!result.ok) process.exitCode = 1
