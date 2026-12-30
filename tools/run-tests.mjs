#!/usr/bin/env node
// Run every bundle test suite in a child process and report a compact summary.

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const suites = [
  'bundles/dsh-long-run-campaign/test.mjs',
  'bundles/dsh-knowledge-distiller/test.mjs',
  'bundles/dsh-goal-max-tokens-recovery/test.mjs',
]

let failed = 0
for (const suite of suites) {
  const started = Date.now()
  const result = spawnSync(process.execPath, [path.join(repoRoot, suite)], { cwd: repoRoot, encoding: 'utf8' })
  const seconds = ((Date.now() - started) / 1000).toFixed(1)
  if (result.status === 0) {
    const lastLine = String(result.stdout ?? '').trim().split(/\r?\n/).filter(Boolean).pop() ?? 'ok'
    console.log(`PASS ${suite} (${seconds}s) — ${lastLine}`)
  } else {
    failed++
    console.error(`FAIL ${suite} (${seconds}s, exit ${result.status})`)
    if (result.stdout) console.error(result.stdout.trim())
    if (result.stderr) console.error(result.stderr.trim())
  }
}

if (failed > 0) {
  console.error(`${failed} of ${suites.length} test suites failed`)
  process.exitCode = 1
} else {
  console.log(`All ${suites.length} test suites passed`)
}
