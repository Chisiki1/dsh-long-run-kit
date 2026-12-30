// Explicit, one-way RUNSTATE migration: schemaVersion 2 -> 3.
// This is not a runtime fallback: callers must write the returned v3 state
// and v3 evaluation must reject any unmigrated state.

const now = () => new Date().toISOString()

const statusMap = {
  ACTIVE: 'ACTIVE',
  PAUSED: 'PAUSED',
  BLOCKED: 'BLOCKED',
  DONE: 'DONE',
  EXHAUSTED: 'EXHAUSTED',
}

export function migrateV2ToV3(input) {
  if (!input || Number(input.schemaVersion) !== 2) {
    throw new Error('migrateV2ToV3 requires schemaVersion 2')
  }
  if (!input.campaignId) throw new Error('campaignId is required')

  const cycleId = `migrated-${input.campaignId}-${input.round ?? 1}`
  const approaches = Array.isArray(input.approaches) ? input.approaches : []
  const openIds = approaches
    .filter(a => !['negative', 'parked', 'promoted', 'closed'].includes(a?.status))
    .map(a => a?.id)
    .filter(Boolean)
  const roundLog = Array.isArray(input.roundLog) ? input.roundLog.slice() : []
  const orderMatrix = Array.from({ length: 37 }, (_, i) => ({
    order: i + 1,
    status: 'not_verified',
    evidence: 'migration requires per-order revalidation',
  }))
  const coverageMatrix = Array.from({ length: 37 }, (_, i) => ({
    order: i + 1,
    mechanism: 'controller',
    status: 'not_verified',
    evidence: 'migration requires per-order coverage revalidation',
  }))
  return {
    ...input,
    schemaVersion: 3,
    contractVersion: 1,
    cycleId,
    status: ['DONE', 'EXHAUSTED'].includes(input.status) ? 'PAUSED' : (statusMap[input.status] ?? 'ACTIVE'),
    pauseReason: ['DONE', 'EXHAUSTED'].includes(input.status) ? 'migration-review-required' : input.pauseReason,
    domainAdapter: null,
    strategyReview: null,
    roundLog,
    criticReviews: Array.isArray(input.criticReviews) ? input.criticReviews : [],
    completionEvidenceCycleId: cycleId,
    orderMatrix,
    coverageMechanisms: ['controller'],
    coverageMatrix,
    requireOrderAudit: true,
    requireCoverageAudit: true,
    methodFreshness: input.methodFreshness ?? {},
    migrationRequiresReview: true,
    migratedFrom: { schemaVersion: 2, at: now(), sourceCampaignId: input.campaignId, originalStatus: input.status ?? null },
    migrationOpenFields: ['domainAdapter', 'strategyReview', 'criticReviews', 'methodFreshness', 'orderMatrix', 'coverageMatrix', 'roundLog', 'completionEvidence'],
  }
}

export function validateV3State(state) {
  const problems = []
  if (Number(state?.schemaVersion) !== 3) problems.push('schemaVersion must be 3')
  if (Number(state?.contractVersion) !== 1) problems.push('contractVersion must be 1')
  if (!state?.cycleId) problems.push('cycleId required')
  if (!state?.domainAdapter?.impactClasses?.length) problems.push('domainAdapter.impactClasses required')
  if (!state?.strategyReview?.objectiveGap) problems.push('strategyReview.objectiveGap required')
  if (!Array.isArray(state?.orderMatrix) || state.orderMatrix.length !== 37) problems.push('orderMatrix must have 37 entries')
  else {
    const orders = state.orderMatrix.map(row => Number(row?.order))
    if (new Set(orders).size !== 37 || ![1,37].every(n => orders.includes(n))) problems.push('orderMatrix must contain unique orders 1..37')
    if (state.orderMatrix.some(row => typeof row?.evidence !== 'string' || row.evidence.trim().length === 0)) problems.push('orderMatrix rows need evidence')
  }
  if (!Array.isArray(state?.coverageMatrix) || state.coverageMatrix.length !== 37) problems.push('coverageMatrix must have 37 entries')
  else {
    const cells = state.coverageMatrix.map(row => `${Number(row?.order)}/${row?.mechanism}`)
    if (new Set(cells).size !== 37) problems.push('coverageMatrix must contain 37 unique order/mechanism cells')
    if (state.coverageMatrix.some(row => typeof row?.evidence !== 'string' || row.evidence.trim().length === 0)) problems.push('coverageMatrix rows need evidence')
  }
  return problems
}
