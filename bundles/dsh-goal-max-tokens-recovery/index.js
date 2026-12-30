import { randomUUID } from 'node:crypto'

export const inject = ['agents', 'goals']

const MAX_RECOVERIES_PER_GOAL = 1

function recoveryMessage() {
  return {
    id: randomUUID(),
    role: 'user',
    content: [{
      type: 'text',
      text: 'You hit the output limit (max-tokens). Do not repeat the previous analysis. Continue the active goal: choose one concrete next action, call the relevant tool, and verify the result. If no action is possible, write a short status and stop.',
    }],
    source: {
      kind: 'goal-max-tokens-recovery',
      form: 'notice',
      summary: 'max-tokens recovery',
    },
  }
}

export function apply(ctx) {
  const timers = new Set()
  const recoveries = new Map()

  const schedule = (agent, goalId, attempt = 0) => {
    const timer = setTimeout(() => {
      timers.delete(timer)
      const goal = ctx.goals.get(agent)
      if (goal === undefined || goal.id !== goalId || goal.phase !== 'active') return
      if (goal.roundsStarted >= goal.maxGoalRounds) return
      if (goal.activation === 'armed') {
        if (attempt < 4) schedule(agent, goalId, attempt + 1)
        return
      }
      const used = recoveries.get(goal.id) ?? 0
      if (used >= MAX_RECOVERIES_PER_GOAL) {
        ctx.logger?.warn?.(`goal-max-tokens-recovery: recovery limit reached for ${goal.id}`)
        return
      }
      recoveries.set(goal.id, used + 1)
      try {
        agent.followup(recoveryMessage())
        ctx.goals.resume(agent, { id: goal.id, revision: goal.revision })
        ctx.logger?.info?.(`goal-max-tokens-recovery: re-armed ${goal.id} after max-tokens`)
      } catch (error) {
        recoveries.set(goal.id, used)
        ctx.logger?.warn?.(`goal-max-tokens-recovery: failed for ${goal.id}: ${String(error)}`)
      }
    }, attempt === 0 ? 0 : 25)
    timers.add(timer)
  }

  const disposeEvent = ctx.on('session/event', (session, event) => {
    if (event.type !== 'turn/end' || event.data?.reason?.kind !== 'max-tokens') return
    const agent = ctx.agents.get(session.id)
    if (agent === undefined || agent.session !== session) return
    const goal = ctx.goals.get(agent)
    if (goal === undefined || goal.phase !== 'active') return
    if ((recoveries.get(goal.id) ?? 0) >= MAX_RECOVERIES_PER_GOAL) {
      ctx.logger?.warn?.(`goal-max-tokens-recovery: recovery limit reached for ${goal.id}`)
      return
    }
    schedule(agent, goal.id)
  })

  return () => {
    disposeEvent()
    for (const timer of timers) clearTimeout(timer)
    timers.clear()
  }
}
