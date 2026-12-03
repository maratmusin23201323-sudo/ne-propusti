/**
 * Loud in-app siren made with the Web Audio API (no audio files).
 * Browsers only allow sound after a tap, so unlockAudio() runs on the first touch
 * (the PIN screen counts). iOS web push cannot play custom sounds; this only works
 * while the app is open.
 */

type Running = { stop: () => void }

let ctx: AudioContext | null = null
let running: Running | null = null

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext }
type SessionNavigator = Navigator & { audioSession?: { type: string } }

function context(): AudioContext | null {
  if (typeof window === "undefined") return null
  if (ctx) return ctx
  const Ctor = window.AudioContext || (window as AudioWindow).webkitAudioContext
  if (!Ctor) return null
  // Safari 17+: play even when the ring/silent switch is on silent.
  try {
    const session = (navigator as SessionNavigator).audioSession
    if (session) session.type = "playback"
  } catch {
    /* not supported */
  }
  ctx = new Ctor()
  return ctx
}

export function canSiren(): boolean {
  return typeof window !== "undefined" && Boolean(window.AudioContext || (window as AudioWindow).webkitAudioContext)
}

/** Call from a tap handler. Resumes audio and plays one silent sample so iOS lets later sound through. */
export function unlockAudio() {
  const audio = context()
  if (!audio) return
  try {
    if (audio.state !== "running") void audio.resume()
    const buffer = audio.createBuffer(1, 1, 22050)
    const source = audio.createBufferSource()
    source.buffer = buffer
    source.connect(audio.destination)
    source.start(0)
  } catch {
    /* ignore */
  }
}

export function audioReady(): boolean {
  return ctx?.state === "running"
}

export function sirenPlaying(): boolean {
  return running !== null
}

/** Starts the rising/falling siren at full volume plus vibration. Returns false if sound is still locked. */
export function startSiren(): boolean {
  const audio = context()
  if (!audio) return false
  if (audio.state !== "running") void audio.resume()
  if (running) return audioReady()

  const master = audio.createGain()
  master.gain.value = 1
  const limiter = audio.createDynamicsCompressor()
  master.connect(limiter)
  limiter.connect(audio.destination)

  // Two harsh oscillators swept by a slow LFO: 650 Hz ↔ 1550 Hz, like an air-raid siren.
  const voices = (["sawtooth", "square"] as OscillatorType[]).map((type, index) => {
    const osc = audio.createOscillator()
    osc.type = type
    osc.frequency.value = 1100 + index * 7
    const voiceGain = audio.createGain()
    voiceGain.gain.value = index === 0 ? 0.7 : 0.35
    osc.connect(voiceGain)
    voiceGain.connect(master)
    return osc
  })
  const lfo = audio.createOscillator()
  lfo.type = "triangle"
  lfo.frequency.value = 0.7
  const depth = audio.createGain()
  depth.gain.value = 450
  lfo.connect(depth)
  for (const osc of voices) depth.connect(osc.frequency)
  for (const osc of [...voices, lfo]) osc.start()

  const vibrate = () => {
    try {
      navigator.vibrate?.([900, 250, 900, 250, 900])
    } catch {
      /* iOS has no vibrate API */
    }
  }
  vibrate()
  const timer = window.setInterval(vibrate, 3500)

  let wakeLock: { release: () => Promise<void> } | null = null
  const nav = navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } }
  void nav.wakeLock?.request("screen").then((lock) => {
    wakeLock = lock
  }).catch(() => {})

  running = {
    stop() {
      window.clearInterval(timer)
      try {
        navigator.vibrate?.(0)
      } catch {
        /* ignore */
      }
      for (const osc of [...voices, lfo]) {
        try {
          osc.stop()
          osc.disconnect()
        } catch {
          /* already stopped */
        }
      }
      master.disconnect()
      limiter.disconnect()
      void wakeLock?.release().catch(() => {})
    },
  }
  return audioReady()
}

export function stopSiren() {
  running?.stop()
  running = null
}
