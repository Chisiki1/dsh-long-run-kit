#!/usr/bin/env node
// Repository hygiene gate: no personal paths, no session/capture ids, no
// runtime state, and all required OSS files present. Run in CI and before release.
//
// Usage: node tools/check-repo-hygiene.mjs [--forbid <regex>]...
//   --forbid adds a case-insensitive pattern for terms that must not appear in
//   this repository (for example, names of private campaigns or domains).

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const skipDirs = new Set(['.git', 'node_modules', '.pnpm-store', 'coverage', '.tmp', 'tmp'])
const textExtensions = new Set(['.md', '.js', '.mjs', '.cjs', '.json', '.yml', '.yaml', '.txt', '.svg', '.cmd', '.ps1', '.sh'])

const extraForbid = []
const argv = process.argv.slice(2)
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--forbid') {
    const source = argv[++i]
    if (!source) throw new Error('--forbid needs a regular expression')
    extraForbid.push({ name: 'forbidden term', pattern: new RegExp(source, 'i') })
  } else if (argv[i] === '--help' || argv[i] === '-h') {
    console.log('Usage: node tools/check-repo-hygiene.mjs [--forbid <regex>]...')
    process.exit(0)
  } else {
    throw new Error('Unknown argument: ' + argv[i])
  }
}

const rules = [
  { name: 'personal path (drive letter)', pattern: /[A-Za-z]:[\\/]Users[\\/]/ },
  { name: 'session/capture UUID', pattern: /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/ },
  { name: 'local home path', pattern: /\/home\/[a-z0-9._-]+\/(?:Documents|projects|src)\b/i },
  ...extraForbid,
]

const required = [
  'README.md',
  'README.ja.md',
  'LICENSE',
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'CODE_OF_CONDUCT.md',
  'SECURITY.md',
  '.gitignore',
  '.github/workflows/ci.yml',
  '.github/ISSUE_TEMPLATE/bug_report.yml',
  '.github/ISSUE_TEMPLATE/feature_request.yml',
  '.github/PULL_REQUEST_TEMPLATE.md',
  'docs/INSTALL.md',
  'docs/USAGE.md',
  'docs/ARCHITECTURE.md',
  'docs/SKILL-LAYERS.md',
  'docs/COMPATIBILITY.md',
  'docs/TROUBLESHOOTING.md',
  'docs/ja/INSTALL.md',
  'docs/ja/USAGE.md',
  'docs/ja/ARCHITECTURE.md',
  'docs/ja/SKILL-LAYERS.md',
  'docs/ja/COMPATIBILITY.md',
  'docs/ja/TROUBLESHOOTING.md',
  'tools/adopt-skills.mjs',
  'tools/check-skill-catalog.mjs',
  'tools/check-knowledge-health.mjs',
  'tools/check-repo-hygiene.mjs',
  'examples/smoke/BRIEF.md',
  'examples/briefs/research-question.md',
  'examples/briefs/implementation.md',
  'bundles/dsh-long-run-campaign/package.json',
  'bundles/dsh-knowledge-distiller/package.json',
  'bundles/dsh-goal-max-tokens-recovery/package.json',
]

const problems = []
const files = []
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name)) continue
      walk(path.join(dir, entry.name))
    } else {
      files.push(path.join(dir, entry.name))
    }
  }
}
walk(repoRoot)

for (const file of files) {
  const rel = path.relative(repoRoot, file).replaceAll('\\', '/')
  if (/(^|\/)(\.dsh|knowledge)(\/|$)/.test(rel)) problems.push(`${rel}: runtime state directory must not be committed`)
  if (/\.bak/i.test(rel)) problems.push(`${rel}: backup file must not be committed`)
  if (/RUNSTATE/i.test(rel)) problems.push(`${rel}: RUNSTATE file must not be committed`)
  if (/\.token$|\.local\.json$/i.test(rel)) problems.push(`${rel}: secret-like file must not be committed`)
  if (rel === 'validation' || rel.startsWith('validation/')) problems.push(`${rel}: workspace-only validation folder must not be committed`)

  const ext = path.extname(file).toLowerCase()
  if (ext === '.json') {
    try { JSON.parse(fs.readFileSync(file, 'utf8')) } catch (error) { problems.push(`${rel}: invalid JSON (${error.message})`) }
  }
  if (!textExtensions.has(ext)) continue
  // This file defines the patterns and therefore contains them literally.
  if (rel === 'tools/check-repo-hygiene.mjs') continue
  const text = fs.readFileSync(file, 'utf8')
  const lines = text.split(/\r?\n/)
  for (const rule of rules) {
    lines.forEach((line, index) => {
      if (rule.pattern.test(line)) problems.push(`${rel}:${index + 1}: ${rule.name}: ${line.trim().slice(0, 120)}`)
    })
  }
}

for (const rel of required) {
  if (!fs.existsSync(path.join(repoRoot, rel))) problems.push(`${rel}: required file missing`)
}

const ok = problems.length === 0
console.log(JSON.stringify({ kind: 'repo-hygiene', at: new Date().toISOString(), ok, files: files.length, problems }, null, 2))
if (!ok) process.exitCode = 1
