/**
 * Lightweight procedural ambience for Manticore World — wind + occasional birds.
 * Uses Web Audio API; no external assets.
 */

let ctx: AudioContext | null = null
let windGain: GainNode | null = null

function getCtx(): AudioContext {
  if (!ctx) ctx = new AudioContext()
  return ctx
}

function startWind(audio: AudioContext, master: GainNode): void {
  const bufferSize = 2 * audio.sampleRate
  const noise = audio.createBuffer(1, bufferSize, audio.sampleRate)
  const data = noise.getChannelData(0)!
  for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * 0.35

  const src = audio.createBufferSource()
  src.buffer = noise
  src.loop = true

  const filter = audio.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 420

  windGain = audio.createGain()
  windGain.gain.value = 0.018

  src.connect(filter)
  filter.connect(windGain)
  windGain.connect(master)
  src.start()
}

/** Start cosmic habitat ambience (idempotent). */
export async function startCosmicAmbience(): Promise<() => void> {
  if (typeof window === 'undefined') return () => {}
  const audio = getCtx()
  if (audio.state === 'suspended') await audio.resume()

  if (windGain) return () => stopWorldAmbience()

  const master = audio.createGain()
  master.gain.value = 0.75
  master.connect(audio.destination)

  startWind(audio, master)
  const hum = audio.createOscillator()
  const humGain = audio.createGain()
  hum.type = 'sine'
  hum.frequency.value = 42
  humGain.gain.value = 0.012
  hum.connect(humGain)
  humGain.connect(master)
  hum.start()

  return () => stopWorldAmbience()
}

/** @deprecated use startCosmicAmbience */
export const startWorldAmbience = startCosmicAmbience

export function stopWorldAmbience(): void {
  if (windGain) {
    windGain.gain.exponentialRampToValueAtTime(0.001, getCtx().currentTime + 0.4)
    windGain = null
  }
}
