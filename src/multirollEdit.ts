import type { Note, Score, Track } from './types'

// Keep note identities across sort, undo and overlapping unisons on different tracks.
export type Frame = { score: Score; selected: Set<Note> }
export type Clip = { id: string; note: Note }[]
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
export const snap = (time: number, grid: number) => (grid > 0 ? Math.round(time / grid) * grid : time)
const byTime = (a: Note, b: Note) => a.time - b.time || a.midi - b.midi
export const minLength = 0.015

// Reuse a nearby articulation on the same instrument when drawing. Percussion
// key numbers designate different sounds, so transposing those would be wrong.
export function withSample(note: Note, track?: Track): Note {
  if (!track) return note
  let best: Note['sample']
  let distance = Infinity
  for (const candidate of track.notes) {
    const sample = candidate.sample
    if (!sample) continue
    const pitch = Math.abs(sample[2] - note.midi)
    if (pitch > (track.id === 'drums' ? 0 : 3)) continue
    const score =
      4 * pitch +
      Math.min(1, Math.abs(candidate.time - note.time) / 8) +
      Math.abs(sample[3] - note.velocity) +
      Math.min(1, Math.abs(note.duration - sample[1] / 22050))
    if (score < distance) {
      distance = score
      best = sample
    }
  }
  return best ? { ...note, sample: best } : note
}

export function transform(frame: Frame, update: (note: Note) => Note | null): Frame {
  const selected = new Set<Note>()
  const tracks = frame.score.tracks.map((track) => {
    if (!track.notes.some((note) => frame.selected.has(note))) return track
    const notes: Note[] = []
    for (const note of track.notes) {
      if (!frame.selected.has(note)) notes.push(note)
      else {
        const next = update(note)
        if (next) {
          notes.push(next)
          selected.add(next)
        }
      }
    }
    return { ...track, notes: notes.sort(byTime) }
  })
  return { score: { ...frame.score, tracks }, selected }
}

// Limit the whole selection at once so a chord retains its voicing and timing.
export function move(frame: Frame, seconds: number, semitones: number): Frame {
  for (const n of frame.selected) {
    seconds = clamp(seconds, -n.time, Math.max(0, frame.score.duration - n.time - n.duration))
    semitones = clamp(semitones, -n.midi, 127 - n.midi)
  }
  if (!seconds && !semitones) return frame
  return transform(frame, (n) => ({ ...n, time: n.time + seconds, midi: n.midi + semitones }))
}

export function stretch(frame: Frame, delta: number): Frame {
  for (const n of frame.selected) {
    delta = clamp(
      delta,
      Math.min(0, minLength - n.duration),
      Math.max(0, frame.score.duration - n.time - n.duration),
    )
  }
  if (!delta) return frame
  return transform(frame, (n) => ({ ...n, duration: n.duration + delta }))
}

export function quantize(frame: Frame, grid: number): Frame {
  if (!grid) return frame
  return transform(frame, (n) => ({
    ...n,
    time: clamp(snap(n.time, grid), 0, frame.score.duration - n.duration),
  }))
}

export function copy(frame: Frame): Clip {
  return frame.score.tracks.flatMap(({ id, notes }) =>
    notes.filter((n) => frame.selected.has(n)).map((note) => ({ id, note })),
  )
}

export function paste(frame: Frame, clip: Clip, start: number): Frame {
  if (!clip.length) return frame
  const first = Math.min(...clip.map((c) => c.note.time))
  const end = Math.max(...clip.map((c) => c.note.time + c.note.duration))
  const offset = clamp(start - first, -first, frame.score.duration - end)
  const selected = new Set<Note>()
  const tracks = frame.score.tracks.map((track) => {
    const incoming = clip
      .filter((c) => c.id === track.id)
      .map(({ note }) => {
        const next = { ...note, time: note.time + offset }
        selected.add(next)
        return next
      })
    if (!incoming.length) return track
    return { ...track, notes: [...track.notes, ...incoming].sort(byTime) }
  })
  return selected.size ? { score: { ...frame.score, tracks }, selected } : frame
}
