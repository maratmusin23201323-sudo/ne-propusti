import { getDb } from "./db"
import { runTick } from "./tick"

type SchedulerState = {
  started: boolean
  intervalMs: number
  lastTickAt: string | null
  lastError: string | null
  lastSent: number
}

const globalKey = "__nePropustiScheduler"

function state(): SchedulerState {
  const holder = globalThis as typeof globalThis & { [globalKey]?: SchedulerState }
  if (!holder[globalKey]) {
    holder[globalKey] = {
      started: false,
      intervalMs: 15000,
      lastTickAt: null,
      lastError: null,
      lastSent: 0,
    }
  }
  return holder[globalKey]
}

export function schedulerStatus(): SchedulerState {
  return state()
}

let ticking = false

export function startScheduler() {
  if (process.env.SCHEDULER_ENABLED === "false") {
    console.info("[scheduler] disabled")
    return
  }
  const current = state()
  if (current.started) return
  current.started = true
  const requested = Number(process.env.SCHEDULER_INTERVAL_MS || 15000)
  current.intervalMs = Number.isFinite(requested) && requested >= 5000 ? requested : 15000
  console.info(`[scheduler] every ${current.intervalMs}ms`)

  const tick = async () => {
    if (ticking) return
    ticking = true
    try {
      const result = await runTick(await getDb(), { now: new Date() })
      current.lastTickAt = new Date().toISOString()
      current.lastSent = result.sent
      current.lastError = null
    } catch (error) {
      current.lastError = error instanceof Error ? error.message : "tick failed"
      console.error("[scheduler]", current.lastError)
    } finally {
      ticking = false
    }
  }

  setTimeout(() => void tick(), 1500)
  setInterval(() => void tick(), current.intervalMs)
}
