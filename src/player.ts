import { useEffect, useState, useSyncExternalStore } from 'react'
import { demo, original } from './demo'
import type { Entry, Score, Note, Track } from './types'
import { fileUrl } from './types'

function voice(
  c: AudioContext,
  bus: AudioNode,
  noise: AudioBuffer,
  part: Track,
  n: Note,
  time: number,
  duration: number,
) {
  const freq = 440 * 2 ** ((n.midi - 69) / 12)
  const amp = c.createGain()
  amp.connect(bus)
  const v = n.velocity
  const env = (peak: number, attack: number, decay: number, sustain: number, release: number) => {
    const end = time + Math.max(0.025, duration)
    amp.gain.setValueAtTime(0.0001, time)
    amp.gain.exponentialRampToValueAtTime(Math.max(peak, 0.001), time + Math.min(attack, duration * 0.4))
    amp.gain.exponentialRampToValueAtTime(Math.max(0.0001, sustain * peak), Math.min(time + decay, end))
    amp.gain.exponentialRampToValueAtTime(0.0001, end + release)
  }
  const osc = (wave: OscillatorType, harmonic: number, vol: number, detune = 0) => {
    const o = c.createOscillator(),
      mix = c.createGain()
    o.type = wave
    o.detune.value = detune
    o.frequency.value = freq * harmonic
    mix.gain.value = vol
    o.connect(mix).connect(amp)
    o.start(time)
    o.stop(time + duration + 0.55)
  }
  if (part.instrument === 'drums') {
    const kick = n.midi <= 36,
      snare = n.midi === 38 || n.midi === 40
    const len = kick ? 0.31 : snare ? 0.145 : n.midi === 46 ? 0.155 : 0.056
    amp.gain.setValueAtTime(Math.max(0.001, v * (kick ? 0.66 : snare ? 0.23 : 0.115)), time)
    amp.gain.exponentialRampToValueAtTime(0.0001, time + len)
    if (kick || snare) {
      const body = c.createOscillator()
      body.frequency.setValueAtTime(kick ? 158 : 260, time)
      body.frequency.exponentialRampToValueAtTime(kick ? 45 : 157, time + (kick ? 0.062 : 0.042))
      body.connect(amp)
      body.start(time)
      body.stop(time + len)
    }
    if (!kick) {
      const x = c.createBufferSource(),
        filter = c.createBiquadFilter()
      filter.type = 'highpass'
      filter.frequency.value = snare ? 1100 : 7300
      x.buffer = noise
      x.connect(filter).connect(amp)
      x.start(time)
      x.stop(time + len)
    }
  } else if (part.instrument === 'bass') {
    env(0.27 * v, 0.012, 0.18, 0.72, 0.08)
    osc('sine', 1, 0.92)
    osc('triangle', 2, 0.21)
  } else if (part.instrument === 'piano') {
    env(0.145 * v, 0.013, 0.28, 0.42, 0.26)
    osc('sine', 1, 1)
    osc('triangle', 1, 0.34, 5)
    osc('sine', 2, 0.24)
    osc('sine', 3, 0.07)
  } else {
    env(0.164 * v, 0.01, 0.2, part.id === 'arp' ? 0.16 : 0.48, 0.45)
    osc('triangle', 1, 0.64)
    osc('sine', 1, 0.55, -5)
    osc('sine', 2, 0.18)
    osc('sine', 3, 0.045)
  }
}

class Player {
  song = demo
  score = original
  muted = new Set<string>()
  solo = ''
  source = ''
  volume = 0.72
  speed = 1
  playing = false
  loop = false
  error = ''
  private position = 0
  private started = 0
  private ctx?: AudioContext
  private master?: GainNode
  private feedback?: GainNode
  private noise?: AudioBuffer
  private audio?: HTMLAudioElement
  private timer?: number
  private preview?: { key: string; stopAt: number; muted: Set<string>; solo: string }
  get previewKey() {
    return this.preview?.key
  }
  private version = 0
  private listeners = new Set<() => void>()
  listen = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  snapshot = () => this.version
  private emit() {
    this.version++
    this.listeners.forEach((f) => f())
  }
  get time() {
    if (!this.playing) return this.position
    if (this.audio) return this.audio.currentTime
    return Math.max(
      0,
      Math.min(this.score.duration, this.position + (this.ctx!.currentTime - this.started) * this.speed),
    )
  }
  is(song: Entry) {
    return song.id === this.song.id && song.job?.id === this.song.job?.id
  }
  load(song: Entry, score: Score) {
    if (this.is(song)) return
    this.pause()
    this.song = song
    this.score = score
    this.position = 0
    this.solo = ''
    this.source = ''
    this.muted.clear()
    this.error = ''
    this.emit()
  }
  setVolume(v: number) {
    this.volume = v
    if (this.master) this.master.gain.value = v
    if (this.audio) this.audio.volume = v
    this.emit()
  }
  toggleLoop() {
    this.loop = !this.loop
    this.emit()
  }
  toggle() {
    if (this.playing) this.pause()
    else this.play()
  }
  pause() {
    this.position = this.time
    this.playing = false
    window.clearInterval(this.timer)
    this.master?.disconnect()
    this.master = undefined
    this.feedback?.disconnect()
    this.feedback = undefined
    if (this.audio) {
      this.audio.pause()
      this.audio = undefined
    }
    if (this.preview) {
      this.muted = this.preview.muted
      this.solo = this.preview.solo
      this.preview = undefined
    }
    this.emit()
  }
  private change(update: () => void) {
    const restart = this.playing
    if (restart) this.pause()
    update()
    if (restart) this.play()
    else this.emit()
  }
  seek(time: number) {
    this.change(() => {
      this.position = Math.min(Math.max(time, 0), this.score.duration)
    })
  }
  rate(v: number) {
    if (this.preview) {
      const { key, stopAt } = this.preview
      const on = this.score.tracks.filter((t) => this.enabled(t.id)).map((t) => t.id)
      const at = this.time
      this.pause()
      this.speed = v
      this.previewOriginal(key, at, stopAt, on)
      return
    }
    this.change(() => {
      this.speed = v
    })
  }
  selectSource(file: string) {
    this.change(() => {
      this.source = file
      this.solo = ''
      this.muted.clear()
    })
  }
  compare(at: number, tracks: string[] = []) {
    if (this.playing) this.pause()
    this.source = ''
    this.solo = ''
    this.muted = new Set(
      this.score.tracks.filter((t) => tracks.length && !tracks.includes(t.id)).map((t) => t.id),
    )
    this.play(at)
  }
  previewOriginal(key: string, at: number, stopAt: number, tracks: string[]) {
    const toggleOff = this.previewKey === key
    if (this.playing) this.pause()
    if (toggleOff) return
    this.load(demo, original)
    this.preview = { key, stopAt, muted: this.muted, solo: this.solo }
    this.compare(at, tracks)
  }
  playSource(file: string, at: number) {
    if (this.playing) this.pause()
    this.source = file
    this.solo = ''
    this.muted.clear()
    this.play(at)
  }
  toggleMute(id: string) {
    this.change(() => {
      this.source = ''
      if (this.solo === id) this.solo = ''
      if (this.muted.has(id)) this.muted.delete(id)
      else this.muted.add(id)
    })
  }
  toggleSolo(id: string) {
    this.change(() => {
      this.source = ''
      this.solo = this.solo === id ? '' : id
      this.muted.delete(id)
    })
  }
  enabled(id: string) {
    return this.solo ? this.solo === id : !this.muted.has(id)
  }
  private finish() {
    this.pause()
    this.position = 0
    if (this.loop) this.play()
    else this.emit()
  }
  play(from?: number) {
    if (this.playing) this.pause()
    if (from !== undefined) this.position = from
    if (this.position >= this.score.duration - 0.01) this.position = 0
    this.error = ''
    if (this.source && this.song.job) {
      const audio = (this.audio = new Audio(fileUrl(this.song.job.id, this.source)))
      audio.currentTime = this.position
      audio.volume = this.volume
      audio.playbackRate = this.speed
      audio.onended = () => {
        if (this.audio === audio) this.finish()
      }
      audio.play().catch(() => {
        if (this.audio !== audio) return
        this.error = '浏览器无法播放该音频格式，请切回乐谱演奏或下载试听。'
        this.pause()
      })
      this.playing = true
      this.emit()
      return
    }
    const c = (this.ctx ??= new AudioContext())
    void c.resume()
    const master = (this.master = c.createGain())
    master.gain.value = this.volume
    const limiter = c.createDynamicsCompressor()
    limiter.threshold.value = -13
    limiter.ratio.value = 5
    limiter.attack.value = 0.005
    const echo = c.createDelay(),
      wet = c.createGain(),
      feedback = (this.feedback = c.createGain())
    echo.delayTime.value = 45 / (this.score.bpm || 120) / this.speed
    wet.gain.value = 0.19
    feedback.gain.value = 0.23
    echo.connect(feedback).connect(echo)
    echo.connect(wet).connect(limiter)
    limiter.connect(master).connect(c.destination)
    if (!this.noise) {
      this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate)
      const noise = this.noise.getChannelData(0)
      for (let j = 0; j < noise.length; j++) noise[j] = 2 * Math.random() - 1
    }
    const parts = this.score.tracks
      .filter((t) => this.enabled(t.id))
      .map((part) => {
        const pan = c.createStereoPanner()
        pan.pan.value = part.id === 'arp' ? 0.32 : part.id === 'piano' ? -0.15 : 0
        pan.connect(limiter)
        if (!['drums', 'bass'].includes(part.id)) pan.connect(echo)
        let i = 0
        while (i < part.notes.length && part.notes[i].time + part.notes[i].duration <= this.position) i++
        return { part, pan, i }
      })
    this.playing = true
    this.started = c.currentTime + 0.025
    const tick = () => {
      const elapsed = this.time
      if (this.preview && elapsed >= this.preview.stopAt) {
        this.pause()
        return
      }
      if (elapsed >= this.score.duration) {
        this.finish()
        return
      }
      for (const p of parts) {
        while (p.i < p.part.notes.length) {
          const n = p.part.notes[p.i]
          if (n.time > elapsed + 0.18 * this.speed || (this.preview && n.time >= this.preview.stopAt)) break
          p.i++
          if (n.time + n.duration <= elapsed) continue
          const start = Math.max(c.currentTime, this.started + (n.time - this.position) / this.speed)
          const d = (n.duration - Math.max(0, elapsed - n.time)) / this.speed
          voice(c, p.pan, this.noise!, p.part, n, start, Math.min(14, d))
        }
      }
    }
    this.timer = window.setInterval(tick, 40)
    tick()
    this.emit()
  }
}
export const player = new Player()
export function usePlayer() {
  useSyncExternalStore(player.listen, player.snapshot)
  return player
}
export function useClock() {
  const p = usePlayer()
  const [, update] = useState(0)
  useEffect(() => {
    if (!p.playing) return
    const interval = window.setInterval(() => update((n) => n + 1), 50)
    return () => window.clearInterval(interval)
  }, [p.playing])
  return p.time
}
