import { createSimulation, stepSimulation, type SimState } from './simulate'

type StartMsg = {
  type: 'start'
  ids: string[]
  degrees: number[]
  edges: { source: string; target: string; kind: 'link' | 'version' }[]
  xy: number[]
}

type PinMsg = { type: 'pin'; index: number; x: number; y: number }
type ReleaseMsg = { type: 'release'; index: number; vx: number; vy: number }
type StopMsg = { type: 'stop' }

type InMsg = StartMsg | PinMsg | ReleaseMsg | StopMsg

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<InMsg>) => void) | null
  postMessage: (data: unknown, transfer?: Transferable[]) => void
}

let state: SimState | null = null
let running = false
let stopped = false
let steps = 0
let budget = 0

function isSettled(energy: number, stepsTaken: number, cap: number, pinned: boolean) {
  return !pinned && (energy < 0.05 || stepsTaken >= cap)
}

function schedule() {
  if (running || stopped || !state) return
  running = true
  const run = () => {
    if (stopped || !state) {
      running = false
      return
    }
    let energy = 0
    for (let i = 0; i < 2; i += 1) energy = stepSimulation(state)
    steps += 2
    const xy = new Float32Array(state.bodies.length * 2)
    for (let i = 0; i < state.bodies.length; i += 1) {
      xy[i * 2] = state.bodies[i].x
      xy[i * 2 + 1] = state.bodies[i].y
    }
    const pinned = state.bodies.some((body) => body.pin)
    const settled = isSettled(energy, steps, budget, pinned)
    scope.postMessage({ type: 'tick', xy, energy, settled }, [xy.buffer])
    if (settled) {
      running = false
      return
    }
    setTimeout(run, 16)
  }
  setTimeout(run, 0)
}

scope.onmessage = (event) => {
  const msg = event.data
  if (!msg) return
  if (msg.type === 'stop') {
    stopped = true
    state = null
    return
  }
  if (msg.type === 'start') {
    stopped = false
    steps = 0
    budget = 460
    const nodes = msg.ids.map((id, index) => ({ id, degree: msg.degrees[index] || 0 }))
    state = createSimulation(nodes, msg.edges, msg.xy)
    schedule()
    return
  }
  if (!state) return
  if (msg.type === 'pin') {
    const body = state.bodies[msg.index]
    if (!body) return
    body.pin = true
    body.x = msg.x
    body.y = msg.y
    body.vx = 0
    body.vy = 0
    budget = Math.max(budget, steps + 180)
    schedule()
    return
  }
  if (msg.type === 'release') {
    const body = state.bodies[msg.index]
    if (!body) return
    body.pin = false
    body.vx = msg.vx
    body.vy = msg.vy
    budget = Math.max(budget, steps + 180)
    schedule()
  }
}
