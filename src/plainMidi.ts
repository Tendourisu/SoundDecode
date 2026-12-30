import type { Note } from './types'

type Voice = {
  wave: number[]
  gain: number
  attack: number
  sustain: number
  decay: number
  release: number
}

// A different harmonic balance for each role keeps unisons separable. These
// are timbre definitions only; all pitches and timings come from the score.
const voices: Record<string, Voice> = {
  bass: {
    wave: [1, 0.48, 0.28, 0.115, 0.061, 0.03],
    gain: 0.26,
    attack: 0.004,
    sustain: 0.52,
    decay: 0.28,
    release: 0.045,
  },
  piano: {
    wave: [1, 0.48, 0.21, 0.09, 0.14, 0.031, 0.026],
    gain: 0.178,
    attack: 0.003,
    sustain: 0.27,
    decay: 0.37,
    release: 0.075,
  },
  other: {
    wave: [1, 0.29, 0.19, 0.034, 0.052],
    gain: 0.115,
    attack: 0.008,
    sustain: 0.29,
    decay: 0.35,
    release: 0.066,
  },
  vocals: {
    wave: [1, 0.17, 0.31, 0.13, 0.043, 0.02],
    gain: 0.141,
    attack: 0.009,
    sustain: 0.83,
    decay: 0.12,
    release: 0.027,
  },
  tone: {
    wave: [1, 0.35, 0.195, 0.063],
    gain: 0.16,
    attack: 0.003,
    sustain: 0.12,
    decay: 0.085,
    release: 0.04,
  },
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const tau = 2 * Math.PI

/** A one-shot GM kit, synthesized locally from damped modes and filtered noise. */
function makeDrum(ac: BaseAudioContext, key: number) {
  let seed = 44473 + key * 377
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2147483648 - 1
  }
  const kick = key === 35 || key === 36
  const snare = key === 38 || key === 40
  const tom = [41, 43, 45, 47, 48, 50].includes(key)
  const crash = key === 49 || key === 52 || key === 55 || key === 57
  const ride = key === 51 || key === 53 || key === 59
  const rim = key === 37 || key === 76 || key === 77
  const seconds = crash
    ? 1.35
    : ride
      ? 0.77
      : kick || tom || key === 46
        ? 0.38
        : snare || key === 39
          ? 0.24
          : 0.14
  const buffer = ac.createBuffer(1, Math.ceil(seconds * ac.sampleRate), ac.sampleRate)
  const data = buffer.getChannelData(0)
  let previous = 0,
    mid = 0,
    low = 0
  for (let i = 0; i < data.length; i++) {
    const t = i / ac.sampleRate
    const white = random()
    const high = (white - previous) * 0.7
    previous = white
    mid += 0.59 * (white - mid)
    low += 0.109 * (white - low)
    const noise = mid - low
    const mode = (freq: number, tauInv: number) => Math.sin(tau * freq * t) * Math.exp(-tauInv * t)
    let v
    if (kick || tom) {
      const hz = kick ? (key === 35 ? 47 : 54) : 86 * 2 ** ((key - 41) / 12)
      const pitch = tau * (hz * t + (kick ? 2.28 : 1.38) * (1 - Math.exp(-t * 68)))
      v =
        (kick ? 0.425 : 0.27) * Math.sin(pitch) * Math.exp(-t * (kick ? 12.8 : 14)) +
        0.072 * mode(hz * 1.59, 23) +
        0.165 * noise * Math.exp(-t * 106)
    } else if (snare) {
      const hz = key === 38 ? 188 : 207
      v =
        0.225 * mode(hz, 29) + 0.097 * mode(hz * 1.59, 38) + (0.31 * noise + 0.12 * high) * Math.exp(-t * 19)
    } else if (key === 39) {
      const burst = (d: number) => (t < d ? 0 : Math.exp(-(t - d) * 175))
      v = noise * (0.28 * (burst(0) + burst(0.01) + burst(0.021)) + 0.19 * Math.exp(-t * 17))
    } else if (rim) {
      const hz = key === 37 ? 476 : key === 76 ? 812 : 614
      v = 0.245 * mode(hz, 56) + 0.114 * mode(hz * 2.19, 74) + 0.135 * noise * Math.exp(-t * 120)
    } else {
      const decay = crash ? 4.2 : ride ? 7.7 : key === 46 ? 15 : key === 70 ? 35 : 54
      const fizz = 0.84 * high + 0.12 * noise + 0.074 * Math.sin(tau * 5933 * t) * Math.sin(tau * 3482 * t)
      v = (crash ? 0.139 : ride ? 0.092 : key === 70 ? 0.161 : 0.136) * fizz * Math.exp(-t * decay)
      if (ride) v += 0.046 * mode(718, 16) + 0.057 * mode(3171, 13)
    }
    data[i] = 1.12 * v * Math.min(1, i / 16, (data.length - 1 - i) / 150)
  }
  return buffer
}

function applyBends(
  p: AudioParam,
  points: NonNullable<Note['bend']>,
  start: number,
  skip: number,
  duration: number,
  speed: number,
) {
  let prev = 0,
    cents = 0
  const progress = skip / duration
  let anchored = false
  for (const [raw, offset] of points) {
    if (!Number.isFinite(raw) || !Number.isFinite(offset) || raw < prev) continue
    const t = clamp(raw, 0, 1),
      v = clamp(offset, -190, 190)
    if (t > progress) {
      if (!anchored) {
        const pos = (progress - prev) / (t - prev)
        p.setValueAtTime(cents + (v - cents) * pos, start)
        anchored = true
      }
      p.linearRampToValueAtTime(v, start + (duration * t - skip) / speed)
    }
    prev = t
    cents = v
  }
  if (!anchored) p.setValueAtTime(cents, start)
}

/** The reference player can run with no sample bank or source audio at all. */
export class PlainMidi {
  private waves = new Map<string, PeriodicWave>()
  private kit = new Map<number, AudioBuffer>()
  constructor(private ac: BaseAudioContext) {}

  private partials(id: string, voice: Voice) {
    let wave = this.waves.get(id)
    if (!wave) {
      const imaginary = Float32Array.from([0, ...voice.wave])
      wave = this.ac.createPeriodicWave(new Float32Array(imaginary.length), imaginary)
      this.waves.set(id, wave)
    }
    return wave
  }

  schedule(
    id: string,
    n: Note,
    start: number,
    skip: number,
    speed: number,
    gain: GainNode,
    preview: boolean,
    allowBend = true,
  ) {
    const velocity = clamp(n.velocity, 0.01, 1)
    const remaining = (n.duration - skip) / speed
    if (id === 'drums') {
      let sample = this.kit.get(n.midi)
      if (!sample) {
        sample = makeDrum(this.ac, n.midi)
        this.kit.set(n.midi, sample)
      }
      const offset = skip / speed
      if (offset >= sample.duration) return
      const hit = this.ac.createBufferSource()
      hit.buffer = sample
      gain.gain.setValueAtTime(offset > 0 ? 0 : velocity, start)
      if (offset > 0) gain.gain.linearRampToValueAtTime(velocity, start + 0.002)
      hit.start(start, offset)
      return hit
    }
    if (remaining <= 0.001) return
    const timbre = preview ? 'tone' : id === 'double' ? 'vocals' : voices[id] ? id : 'piano'
    const voice = voices[timbre]!
    const osc = this.ac.createOscillator()
    osc.setPeriodicWave(this.partials(timbre, voice))
    osc.frequency.value = 440 * 2 ** ((n.midi - 69) / 12)
    if (allowBend && !preview && (id === 'vocals' || id === 'double') && n.bend?.length)
      applyBends(osc.detune, n.bend, start, skip, n.duration, speed)
    const level = velocity * voice.gain
    const tail = voice.release
    const peak = start + Math.min(skip > 0 ? 0.002 : voice.attack, remaining * 0.28)
    const shut = start + remaining
    const sustain = level * voice.sustain
    const env = (elapsed: number) => sustain + (level - sustain) * Math.exp(-elapsed / voice.decay)
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(env(skip / speed), peak)
    gain.gain.setTargetAtTime(sustain, peak, voice.decay)
    gain.gain.setValueAtTime(env(skip / speed + shut - peak), shut)
    gain.gain.exponentialRampToValueAtTime(0.00001, shut + tail)
    osc.start(start)
    osc.stop(shut + tail + 0.001)
    return osc
  }
}
