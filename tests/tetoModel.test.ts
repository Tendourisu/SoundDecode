import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  lanes,
  editNote,
  drawLane,
  noteEnd,
  parseTeto,
  saveDraft,
  restoreDraft,
  serializeTeto,
  draftKey,
  trackDraftKey,
  valueAt,
  QUARTER,
} from '../src/tetoModel.ts'

function project() {
  return parseTeto(
    JSON.stringify({
      time: { tempo: [{ position: 0, bpm: 120 }], meter: [{ numerator: 4, denominator: 4 }] },
      tracks: [
        {
          mainRef: { blickOffset: 0, database: { name: 'Kasane Teto', version: '104' } },
          mainGroup: {
            notes: [0, 1, 2].map((i) => ({
              onset: i * QUARTER,
              duration: QUARTER,
              pitch: 60 + i,
              lyrics: 'あ',
              phonemes: '',
              detune: 0,
              instantMode: true,
              attributes: {},
              pitchTakes: { activeTakeId: 0 },
            })),
            parameters: Object.fromEntries(Object.keys(lanes).map((k) => [k, { mode: 'cubic', points: [] }])),
          },
        },
      ],
      renderConfig: { filename: 'teto', sampleRate: 44100 },
    }) + '\0',
  )
}

test('Teto note movement, linked boundaries and range protection', () => {
  const group = project().tracks[0].mainGroup,
    end = 4 * QUARTER
  const moved = editNote(group, 1, { pitch: 400, onset: 0, detune: -300 }, end)
  assert.equal(moved.notes[1].pitch, 127)
  assert.equal(moved.notes[1].detune, -100)
  assert.equal(moved.notes[1].onset, QUARTER)
  const left = editNote(moved, 1, { onset: QUARTER / 2 }, end, 'left')
  const right = editNote(left, 1, { duration: QUARTER * 2 }, end, 'right')
  assert.equal(noteEnd(right.notes[0]), right.notes[1].onset)
  assert.equal(noteEnd(right.notes[1]), right.notes[2].onset)
  assert.equal(noteEnd(right.notes[2]), 3 * QUARTER)
  assert.equal(group.notes[0].duration, QUARTER)
})

test('Teto automation preserves neighboring points, defaults and interpolation mode', () => {
  const original = project().tracks[0].mainGroup
  const group = drawLane(
    original,
    'pitchDelta',
    new Map([
      [2 * QUARTER, 50],
      [QUARTER, -50],
    ]),
    4 * QUARTER,
  )
  const { points, mode } = group.parameters.pitchDelta
  assert.equal(mode, 'cubic')
  assert.equal(valueAt(points, 0, 0), 0)
  assert.equal(valueAt(points, QUARTER, 0), -50)
  assert.equal(valueAt(points, QUARTER * 1.5, 0), 0)
  assert.equal(valueAt(points, 4 * QUARTER, 0), 0)
  assert.deepEqual(original.parameters.pitchDelta.points, [])
  const erased = drawLane(group, 'pitchDelta', new Map([[QUARTER, 50]]), 4 * QUARTER, 100)
  assert.equal(erased.parameters.pitchDelta.points.length, points.length - 2)
})

test('Teto draft storage and SVP export preserve voice configuration and per-note takes', () => {
  const source = project(),
    original = source.tracks[0].mainGroup
  const edited = editNote(original, 1, { lyrics: 'ね', phonemes: 'n e' }, 4 * QUARTER)
  const draft = restoreDraft(original, saveDraft(original, edited))
  const out = parseTeto(serializeTeto(source, draft))
  assert.deepEqual(out.tracks[0].mainRef, source.tracks[0].mainRef)
  assert.deepEqual(out.tracks[0].mainGroup.notes[1], { ...original.notes[1], lyrics: 'ね', phonemes: 'n e' })
  assert.notEqual(out.renderConfig.filename, source.renderConfig.filename)
  assert.notEqual(draftKey('job', 'a'), draftKey('job', 'b'))
})

test('Teto multi-track drafts and export retain each group, curves and track metadata', () => {
  const p = project()
  const low = structuredClone(p.tracks[0])
  low.name = 'Low octave'
  for (const n of low.mainGroup.notes) n.pitch -= 12
  p.tracks.push(low)
  const text = JSON.stringify(p)
  const source = parseTeto(text)
  const key = draftKey('voices', text)
  assert.equal(trackDraftKey(key, 0), key)
  assert.notEqual(trackDraftKey(key, 1), key)
  const [a, b] = source.tracks.map((t) => t.mainGroup)
  const lead = editNote(a, 0, { lyrics: 'う' }, 4 * QUARTER)
  const harmony = drawLane(
    editNote(b, 1, { detune: 14 }, 4 * QUARTER),
    'loudness',
    new Map([[QUARTER, -3]]),
    4 * QUARTER,
  )
  const drafts = [restoreDraft(a, saveDraft(a, lead)), restoreDraft(b, saveDraft(b, harmony))]
  const out = parseTeto(serializeTeto(source, drafts))
  assert.deepEqual(
    out.tracks.map((t) => t.mainGroup),
    [lead, harmony],
  )
  assert.equal(out.tracks[1].name, low.name)
  assert.deepEqual(parseTeto(serializeTeto(source, lead)).tracks[1], low)
  assert.equal(JSON.stringify(source), text)
  low.mainRef.blickOffset = QUARTER
  assert.throws(() => parseTeto(JSON.stringify(p)), /时间轴/)
})
