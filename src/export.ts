import { writeMidi, type MidiEvent } from 'midi-file'
import type { Score } from './types'
// MIDI pitch-wheel conversion and exact half ticks follow Python's round-to-even.
function nearest(n: number) {
  const lo = Math.floor(n)
  if (n - lo === 0.5) return lo % 2 === 0 ? lo : lo + 1
  return Math.round(n)
}
const channels: Record<string, number> = { drums: 9, bass: 1, piano: 0, other: 2, vocals: 3, double: 4 }
type EventPlan = { time: number; order: number; value: number; pitch: number }
export function midi(score: Score, part?: string) {
  const bpm = score.bpm || 120,
    ppq = 480
  const separate = score.mode === 'separate'
  const tempo = nearest(60000000 / bpm)
  const perSecond = (ppq * 1_000_000) / tempo
  const ticks = (time: number) =>
    separate ? nearest(time * perSecond) : Math.round(((time * bpm) / 60) * ppq)
  const parts = score.tracks.filter((t) => t.notes.length && (!part || t.id === part))
  const tracks: MidiEvent[][] = [
    [
      { type: 'setTempo', microsecondsPerBeat: tempo, deltaTime: 0 },
      { type: 'timeSignature', numerator: 4, denominator: 4, metronome: 24, thirtyseconds: 8, deltaTime: 0 },
      { type: 'endOfTrack', deltaTime: ticks(score.duration) },
    ],
  ]
  const programs: Record<string, number> = {
    lead: 10,
    piano: separate ? 0 : 4,
    arp: 98,
    bass: separate ? 33 : 38,
    vocals: 53,
    double: 53,
  }
  parts.forEach((part, i) => {
    const channel = separate ? (channels[part.id] ?? i) : part.id === 'drums' ? 9 : i
    const events: MidiEvent[] = [{ type: 'trackName', text: part.id, deltaTime: 0 }]
    if (!separate || part.id !== 'drums')
      events.push({ type: 'programChange', channel, programNumber: programs[part.id] ?? 0, deltaTime: 0 })
    const notes: EventPlan[] = []
    for (const n of part.notes) {
      const start = ticks(n.time),
        end = Math.max(start + 1, ticks(n.time + n.duration))
      const value = Math.max(1, Math.min(127, (separate ? nearest : Math.round)(127 * n.velocity)))
      notes.push(
        { time: start, order: 3, value, pitch: n.midi },
        { time: end, order: 0, value: 0, pitch: n.midi },
      )
      if ((part.id !== 'vocals' && part.id !== 'double') || !n.bend?.length) continue
      const wheels = new Map<number, number>()
      let previous = 0
      for (const [pos, cents] of n.bend) {
        if (
          !Number.isFinite(pos) ||
          !Number.isFinite(cents) ||
          pos < previous ||
          pos > 1 ||
          Math.abs(cents) > 190
        )
          throw new Error('人声弯音的时间或音分超出范围')
        previous = pos
        wheels.set(Math.min(end - 1, ticks(n.time + n.duration * pos)), nearest((cents * 8192) / 200))
      }
      for (const [time, value] of wheels) notes.push({ time, order: 2, value, pitch: 0 })
      notes.push({ time: end, order: 1, value: 0, pitch: 0 })
    }
    notes.sort((a, b) => a.time - b.time || a.order - b.order || a.value - b.value || a.pitch - b.pitch)
    let prev = 0
    for (const { time, order, value, pitch } of notes) {
      if (order === 1 || order === 2)
        events.push({ type: 'pitchBend', channel, value, deltaTime: time - prev })
      else
        events.push({
          type: order === 3 ? 'noteOn' : 'noteOff',
          deltaTime: time - prev,
          channel,
          noteNumber: pitch,
          velocity: value,
        })
      prev = time
    }
    // As in the DAW package, each separated part ends immediately after its final event.
    // The conductor track retains the full timeline, including silence after the last note.
    events.push({ type: 'endOfTrack', deltaTime: separate ? 0 : Math.max(0, ticks(score.duration) - prev) })
    tracks.push(events)
  })
  return Uint8Array.from(
    writeMidi({ header: { format: 1, ticksPerBeat: ppq, numTracks: tracks.length }, tracks }),
  )
}
export function save(name: string, blob: Blob) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name.replace(/[<>:"/\\|?*]/g, '_')
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
