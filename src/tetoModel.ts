// Each track has its own main group on the same constant-tempo timeline.
// Preserve unknown keys (including takes, database settings, UUIDs and modes) on export.
export const QUARTER = 705_600_000
export const lanes = {
  loudness: { name: '响度', unit: 'dB', min: -12, max: 12, base: 0 },
  pitchDelta: { name: '音高偏差', unit: 'ct', min: -200, max: 200, base: 0 },
  tension: { name: '张力', unit: '', min: -1, max: 1, base: 0 },
  breathiness: { name: '气声', unit: '', min: -1, max: 1, base: 0 },
  voicing: { name: '发声', unit: '', min: 0, max: 1, base: 1 },
  gender: { name: '声线', unit: '', min: -1, max: 1, base: 0 },
  vibratoEnv: { name: '颤音包络', unit: '', min: 0, max: 2, base: 1 },
  toneShift: { name: '音色偏移', unit: 'ct', min: -400, max: 400, base: 0 },
}
export type Lane = keyof typeof lanes
export type SingingNote = {
  onset: number
  duration: number
  pitch: number
  lyrics: string
  phonemes: string
  detune: number
  instantMode: boolean
}
export type VocalGroup = {
  notes: SingingNote[]
  parameters: Record<Lane, { mode: string; points: number[] }>
}
export type Svp = {
  time: { tempo: { position: number; bpm: number }[]; meter: { numerator: number; denominator: number }[] }
  tracks: {
    name?: string
    mainGroup: VocalGroup
    mainRef: { database: { name: string; version: string; language: string }; blickOffset: number }
  }[]
  renderConfig: { filename: string }
}

export function parseTeto(text: string): Svp {
  const project = JSON.parse(text.replace(/^\uFEFF|\0+$/g, '')) as Svp
  const { time, tracks } = project
  if (
    !tracks.length ||
    time.tempo.length !== 1 ||
    time.tempo[0].position ||
    !(time.tempo[0].bpm > 0) ||
    tracks.some(
      (track) =>
        !track.mainRef?.database ||
        track.mainRef.blickOffset ||
        !track.mainGroup?.notes?.length ||
        Object.keys(lanes).some((k) => !Array.isArray(track.mainGroup.parameters?.[k as Lane]?.points)),
    )
  )
    throw new Error('该工程的时间轴或音轨结构暂不支持编辑。')
  return project
}

export function serializeTeto(project: Svp, edits: VocalGroup | VocalGroup[]) {
  const groups = Array.isArray(edits) ? edits : [edits]
  return JSON.stringify({
    ...project,
    tracks: project.tracks.map((track, i) => ({ ...track, mainGroup: groups[i] ?? track.mainGroup })),
    renderConfig: { ...project.renderConfig, filename: 'teto-edited' },
  })
}

export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
export const noteEnd = (note: SingingNote) => note.onset + note.duration
export const noteName = (pitch: number) =>
  ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][pitch % 12] + (Math.floor(pitch / 12) - 1)

// Moving preserves note length. Edge edits share a boundary between adjoining notes.
export function editNote(
  group: VocalGroup,
  index: number,
  patch: Partial<SingingNote>,
  limit: number,
  edge?: 'left' | 'right',
): VocalGroup {
  const note = group.notes[index],
    prev = group.notes[index - 1],
    next = group.notes[index + 1]
  const notes = group.notes.slice()
  const minimum = Math.min(note.duration, QUARTER / 48)
  const floor = prev ? noteEnd(prev) : 0
  const ceiling = next?.onset ?? limit
  const edited = { ...note, ...patch }
  edited.pitch = clamp(Math.round(edited.pitch), 0, 127)
  edited.detune = clamp(Math.round(edited.detune), -100, 100)
  edited.lyrics = edited.lyrics.trim() || note.lyrics
  edited.phonemes = edited.phonemes.trim()
  if (edge === 'left') {
    const joined = prev && floor === note.onset
    const first = joined ? prev.onset + Math.min(minimum, prev.duration) : floor
    edited.onset = clamp(Math.round(edited.onset), first, noteEnd(note) - minimum)
    edited.duration = noteEnd(note) - edited.onset
    if (joined) notes[index - 1] = { ...prev, duration: edited.onset - prev.onset }
  } else if (edge === 'right') {
    const joined = next && ceiling === noteEnd(note)
    const last = joined ? noteEnd(next) - Math.min(next.duration, minimum) : ceiling
    edited.duration = clamp(Math.round(edited.duration), minimum, last - note.onset)
    if (joined)
      notes[index + 1] = { ...next, onset: noteEnd(edited), duration: noteEnd(next) - noteEnd(edited) }
  } else {
    edited.onset = clamp(Math.round(edited.onset), floor, ceiling - note.duration)
  }
  if ((Object.keys(edited) as (keyof SingingNote)[]).every((k) => edited[k] === note[k])) return group
  notes[index] = edited
  return { ...group, notes }
}

// SVP stores automation as a flat, sorted sequence of [blick, value] pairs.
export function pointIndex(points: number[], t: number) {
  let lo = 0,
    hi = points.length / 2
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (points[mid * 2] < t) lo = mid + 1
    else hi = mid
  }
  return lo * 2
}

// Linear connection for the preview only. The original SVP interpolation mode survives export.
export function valueAt(points: number[], t: number, base: number) {
  if (!points.length) return base
  const i = pointIndex(points, t)
  if (!i) return points[1]
  if (i === points.length) return points[i - 1]
  const f = (t - points[i - 2]) / (points[i] - points[i - 2])
  return points[i - 1] * (1 - f) + points[i + 1] * f
}

export function drawLane(
  group: VocalGroup,
  key: Lane,
  stroke: Map<number, number>,
  limit: number,
  eraseRadius = 0,
) {
  if (!stroke.size) return group
  const curve = group.parameters[key],
    points = curve.points
  const times = [...stroke.keys()].sort((a, b) => a - b)
  const a = times[0] - eraseRadius,
    b = times[times.length - 1] + eraseRadius
  const start = pointIndex(points, a),
    end = pointIndex(points, b + 1)
  if (eraseRadius && start === end) return group
  const replacement: number[] = []
  if (!eraseRadius) {
    const lane = lanes[key]
    // Keep a new stroke local, including on a previously empty lane.
    const left = Math.max(0, a - QUARTER / 16),
      right = Math.min(limit, b + QUARTER / 16)
    if (left < a && (!start || points[start - 2] < left))
      replacement.push(left, valueAt(points, left, lane.base))
    for (const t of times) replacement.push(t, clamp(stroke.get(t)!, lane.min, lane.max))
    if (right > b && (end === points.length || points[end] > right))
      replacement.push(right, valueAt(points, right, lane.base))
  }
  const newCurve = { ...curve, points: points.slice(0, start).concat(replacement, points.slice(end)) }
  return { ...group, parameters: { ...group.parameters, [key]: newCurve } }
}

// Store only changed notes and lanes. The source fingerprint keeps drafts isolated after re-rendering.
export function draftKey(src: string, text: string) {
  let id = 2166136261
  for (let i = 0; i < text.length; i++) id = Math.imul(id ^ text.charCodeAt(i), 16777619)
  return 'sd:teto:v1:' + src + ':' + (id >>> 0)
}

// Preserve the original key for existing single-track and lead drafts.
export const trackDraftKey = (storage: string, i: number) => (i ? storage + ':track:' + i : storage)

export function saveDraft(original: VocalGroup, group: VocalGroup) {
  const notes: [number, SingingNote][] = []
  group.notes.forEach((n, i) => {
    if (n !== original.notes[i]) notes.push([i, n])
  })
  const parameters = Object.fromEntries(
    Object.entries(group.parameters).filter(([k, v]) => original.parameters[k as Lane] !== v),
  )
  return JSON.stringify({ notes, parameters })
}

export function restoreDraft(original: VocalGroup, text: string): VocalGroup {
  const draft = JSON.parse(text) as {
    notes: [number, SingingNote][]
    parameters: Partial<VocalGroup['parameters']>
  }
  const notes = original.notes.slice()
  for (const [index, note] of draft.notes) {
    if (!notes[index] || !(note.duration > 0)) throw new Error('草稿音符无效')
    notes[index] = note
  }
  return { ...original, notes, parameters: { ...original.parameters, ...draft.parameters } }
}
