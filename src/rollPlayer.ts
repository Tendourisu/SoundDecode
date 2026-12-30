import type { Note, Score } from './types'
import { PlainMidi } from './plainMidi'

const sampleRate = 22050
type Event = { id: string; note: Note }
export class RollPlayer {
  private ac = new AudioContext()
  private mix = this.ac.createGain()
  private plain = false
  private synth = new PlainMidi(this.ac)
  private samples?: AudioBuffer
  private loading?: Promise<void>
  private controller = new AbortController()
  private tracks = new Map<string, GainNode>()
  private active = new Map<AudioScheduledSourceNode, GainNode>()
  private events: Event[] = []
  private cursor = 0
  private speed = 1
  private offset = 0
  private origin = 0
  private interval = 0
  private muted: string[] = []
  private score?: Score
  get running() {
    return !!this.interval
  }
  get time() {
    return this.offset + (this.running ? Math.max(0, this.ac.currentTime - this.origin) * this.speed : 0)
  }
  constructor(private url: string) {
    const limiter = this.ac.createDynamicsCompressor()
    limiter.threshold.value = -5
    limiter.ratio.value = 12
    limiter.knee.value = 3
    limiter.attack.value = 0.002
    limiter.release.value = 0.14
    this.mix.connect(limiter).connect(this.ac.destination)
  }
  get ready() {
    return this.plain || !!this.samples
  }
  setPlain(plain: boolean) {
    if (this.plain === plain) return
    this.plain = plain
    if (!this.running) return
    if (!plain && !this.samples) {
      // Keep the running MIDI clock while fetching its optional source bank.
      // Never resume a stopped transport after the asynchronous load.
      void this.load()
        .then(() => {
          if (!this.plain && this.running && !this.controller.signal.aborted) this.play(this.time, this.speed)
        })
        .catch(() => {
          /* Continue on the procedural voices if the bank is unavailable. */
        })
    } else this.play(this.time, this.speed)
  }
  async load() {
    await this.ac.resume()
    if (this.plain) return
    this.loading ??= fetch(this.url, { signal: this.controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error('音符采样尚未就绪')
        this.samples = await this.ac.decodeAudioData(await r.arrayBuffer())
      })
      .catch((e) => {
        this.loading = undefined
        throw e
      })
    return this.loading
  }
  mute(ids: string[]) {
    this.muted = ids
    this.tracks.forEach((bus, id) =>
      bus.gain.setTargetAtTime(ids.includes(id) ? 0 : 1, this.ac.currentTime, 0.004),
    )
  }
  volume(value: number) {
    this.mix.gain.setTargetAtTime(value, this.ac.currentTime, 0.008)
  }
  private bus(id: string) {
    let bus = this.tracks.get(id)
    if (!bus) {
      bus = this.ac.createGain()
      bus.gain.value = this.muted.includes(id) ? 0 : 1
      bus.connect(this.mix)
      this.tracks.set(id, bus)
    }
    return bus
  }
  update(score: Score) {
    if (this.score === score) return
    const pos = this.time
    this.score = score
    this.events = score.tracks
      .flatMap((t) => t.notes.map((note) => ({ id: t.id, note })))
      .sort((a, b) => a.note.time - b.note.time)
    if (this.running) this.play(pos, this.speed)
  }
  stop() {
    this.offset = this.time
    clearInterval(this.interval)
    this.interval = 0
    const t = this.ac.currentTime
    for (const [node, volume] of this.active) {
      // An abrupt stop in a bass cycle is audible on mode switches and seeks.
      if (typeof volume.gain.cancelAndHoldAtTime === 'function') volume.gain.cancelAndHoldAtTime(t)
      else volume.gain.cancelScheduledValues(t)
      volume.gain.linearRampToValueAtTime(0, t + 0.008)
      node.stop(t + 0.009)
    }
    this.active.clear()
  }
  dispose() {
    this.controller.abort()
    this.stop()
    void this.ac.close()
  }
  private schedule(id: string, n: Note, delay: number, skip: number, preview = false) {
    const ac = this.ac
    const start = ac.currentTime + delay
    const gain = ac.createGain()
    gain.connect(this.bus(id))
    const sample = n.sample
    const speed = preview ? 1 : this.speed
    let source: AudioScheduledSourceNode
    if (this.plain || preview || !sample || !this.samples) {
      const voice = this.synth.schedule(id, n, start, skip, speed, gain, preview, this.plain)
      if (!voice) {
        gain.disconnect()
        return
      }
      source = voice
    } else {
      const interval = 2 ** ((n.midi - sample[2]) / 12)
      const length = id === 'drums' ? sample[1] / sampleRate / interval : n.duration
      const life = (length - skip) / speed
      if (life <= 0.002) {
        gain.disconnect()
        return
      }
      const audio = ac.createBufferSource()
      audio.buffer = this.samples
      audio.playbackRate.value = interval
      const size = sample[1] / sampleRate
      const from = sample[0] / sampleRate
      const looping = id !== 'drums' && size > 0.08 && (length * interval) / speed > size + 0.01
      const rest = skip * interval
      if (!looping && size <= rest) {
        gain.disconnect()
        return
      }
      if (looping) {
        audio.loop = true
        audio.loopStart = from + size * 0.38
        audio.loopEnd = from + size * 0.91
      }
      const inside =
        looping && rest >= size * 0.91 ? size * 0.38 + ((rest - size * 0.38) % (size * 0.53)) : rest
      if (looping) audio.start(start, from + inside)
      else audio.start(start, from + inside, size - inside)
      source = audio
      const velocity = Math.min(3, n.velocity / Math.max(0.05, sample[3]))
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(velocity, start + Math.min(life / 4, 0.002))
      gain.gain.setValueAtTime(velocity, start + Math.max(life * 0.6, life - 0.012))
      gain.gain.linearRampToValueAtTime(0, start + life)
      source.stop(start + life + 0.001)
    }
    source.connect(gain)
    this.active.set(source, gain)
    source.onended = () => {
      this.active.delete(source)
      gain.disconnect()
      source.disconnect()
    }
  }
  audition(midi: number, id = 'tone', velocity = 0.68) {
    void this.ac.resume()
    if (this.muted.includes(id)) return
    this.schedule(id, { midi, time: 0, velocity, duration: 0.3 }, 0, 0, true)
  }
  play(pos: number, speed: number) {
    this.stop()
    this.speed = speed
    this.offset = pos
    this.origin = this.ac.currentTime + 0.025
    this.cursor = 0
    const schedule = () => {
      const now = (this.ac.currentTime - this.origin) * this.speed + this.offset
      while (this.cursor < this.events.length) {
        const { id, note: n } = this.events[this.cursor]!
        if (n.time > now + 0.22 * speed) break
        this.cursor++
        const tail = id === 'drums' ? (this.plain || !n.sample ? 1.35 * speed : n.sample[1] / sampleRate) : 0
        if (n.time + Math.max(n.duration, tail) <= now) continue
        this.schedule(id, n, Math.max(0, (n.time - now) / speed), Math.max(0, now - n.time))
      }
    }
    this.interval = window.setInterval(schedule, 45)
    schedule()
  }
}
