import assert from 'node:assert/strict'
import { apply } from './index.js'

function makeHarness(assistantContent = [{ type: 'reasoning', text: 'still thinking' }], goalOverrides = {}) {
  const listeners = new Map()
  const followups = []
  const resumes = []
  const goal = {
    id: 'goal-1',
    revision: 1,
    phase: 'active',
    activation: 'disarmed',
    roundsStarted: 0,
    maxGoalRounds: 30,
    ...goalOverrides,
  }
  const assistant = {
    type: 'assistant/message',
    data: { message: { content: assistantContent }, usage: { outputTokens: 131072 } },
  }
  const session = {
    id: 'session-1',
    surface: { nodes: [1] },
    snapshotEvents() { return [assistant] },
  }
  const agent = {
    session,
    followup(message) { followups.push(message) },
  }
  const ctx = {
    logger: { info() {}, warn() {} },
    agents: { get(id) { return id === session.id ? agent : undefined } },
    goals: {
      get(a) { return a === agent ? goal : undefined },
      resume(a, ref) {
        assert.equal(a, agent)
        assert.deepEqual(ref, { id: goal.id, revision: goal.revision })
        resumes.push(ref)
        goal.activation = 'armed'
        goal.revision += 1
        return goal
      },
    },
    on(name, listener) {
      listeners.set(name, listener)
      return () => listeners.delete(name)
    },
  }
  const dispose = apply(ctx)
  const fire = (event) => listeners.get('session/event')?.(session, event)
  return { dispose, fire, followups, resumes, goal, session, assistant }
}

const maxTokens = { type: 'turn/end', data: { reason: { kind: 'max-tokens' } } }

{
  const h = makeHarness()
  h.fire(maxTokens)
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(h.followups.length, 1)
  assert.equal(h.resumes.length, 1)
  assert.equal(h.goal.activation, 'armed')
  assert.match(h.followups[0].content[0].text, /Do not repeat the previous analysis/)

  h.goal.activation = 'disarmed'
  h.fire(maxTokens)
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(h.followups.length, 1)
  assert.equal(h.resumes.length, 1)
  h.dispose()
}

{
  const h = makeHarness([{ type: 'reasoning', text: 'thinking' }, { type: 'text', text: 'A complete answer.' }])
  h.fire(maxTokens)
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(h.followups.length, 1)
  h.dispose()
}

{
  const h = makeHarness([{ type: 'reasoning', text: 'thinking' }, { type: 'tool-call', name: 'read' }])
  h.fire(maxTokens)
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(h.followups.length, 1)
  h.dispose()
}

{
  const h = makeHarness()
  h.fire({ type: 'turn/end', data: { reason: { kind: 'completed' } } })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(h.followups.length, 0)
  h.dispose()
}

{
  const h = makeHarness([{ type: 'reasoning', text: 'thinking' }], { roundsStarted: 30, maxGoalRounds: 30 })
  h.fire(maxTokens)
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(h.followups.length, 0)
  h.dispose()
}

console.log('goal-max-tokens-recovery tests OK')
