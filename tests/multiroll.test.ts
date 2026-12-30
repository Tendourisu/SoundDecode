import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  copy,
  move,
  paste,
  quantize,
  snap,
  stretch,
  transform,
  withSample,
  type Frame,
} from '../src/multirollEdit.ts'

function fixture(): Frame {
  const a = { midi: 60, duration: 0.25, velocity: 0.5, time: 1 }
  const b = { ...a, midi: 126, time: 2 }
  const c = { ...a }
  return {
    score: {
      duration: 4,
      bpm: 120,
      key: null,
      mode: 'demo',
      warnings: [],
      chords: [],
      tracks: [
        { id: 'bass', name: 'bass', instrument: 'bass', notes: [a, b] },
        { id: 'other', name: 'other', instrument: 'other', notes: [c] },
        { id: 'extra', name: 'extra', instrument: 'extra', notes: [] },
      ],
    },
    selected: new Set([a, b]),
  }
}

test('drawn notes reuse local articulation while drum keys only reuse exact matches', () => {
  const track = fixture().score.tracks[0]
  const at61 = { time: 2, duration: 0.2, midi: 61, velocity: 0.5 }
  track.notes[0].sample = [0, 5512, 60, 0.5]
  assert.equal(withSample(at61, track).sample, track.notes[0].sample)
  assert.equal(withSample({ ...at61, midi: 64 }, track).sample, undefined)
  track.id = 'drums'
  assert.equal(withSample(at61, track).sample, undefined)
  assert.equal(withSample({ ...at61, midi: 60 }, track).sample, track.notes[0].sample)
})

test('dragging a selection preserves intervals, timing and unrelated tracks at song and MIDI boundaries', () => {
  const before = fixture()
  const changed = move(before, 10, 30)
  assert.deepEqual(
    [...changed.selected].map((n) => [n.midi, n.time]),
    [
      [61, 2.75],
      [127, 3.75],
    ],
  )
  assert.equal(before.score.tracks[1], changed.score.tracks[1])
  assert.equal(before.score.tracks[0].notes[0].time, 1)
  const left = move(changed, -200, -200)
  assert.deepEqual(
    [...left.selected].map((n) => [n.midi, n.time]),
    [
      [0, 0],
      [66, 1],
    ],
  )
  assert.equal(left, move(left, -1, -1))
})

test('move, resize, quantize and erase use note identity even across identical unisons', () => {
  const before = fixture()
  before.selected.delete(before.score.tracks[0].notes[1])
  const moved = move(before, 1.13, 0)
  assert.deepEqual(
    moved.score.tracks[0].notes.map((n) => n.time),
    [2, 2.13],
  )
  assert.equal(snap(2.13, 0), 2.13)
  const next = quantize(moved, 0.25)
  assert.equal([...next.selected][0].time, 2.25)
  const long = stretch(next, 4)
  assert.equal([...long.selected][0].duration, 1.75)
  assert.ok([...stretch(long, -5).selected][0].duration > 0)
  const erased = transform(long, () => null)
  assert.deepEqual(
    erased.score.tracks.map((t) => t.notes.length),
    [1, 1, 0],
  )
  assert.equal(erased.selected.size, 0)
})

test('a multi-track paste uses the playhead, preserves relative offsets and selects only new notes', () => {
  const before = fixture()
  before.selected.add(before.score.tracks[1].notes[0])
  const after = paste(before, copy(before), 3)
  assert.equal(after.selected.size, 3)
  assert.deepEqual(
    [...after.selected].map((n) => n.time),
    [2.75, 3.75, 2.75],
  )
  assert.ok([...after.selected].every((n) => !before.selected.has(n)))
  assert.deepEqual(
    after.score.tracks.map((t) => t.notes.length),
    [4, 2, 0],
  )
  assert.deepEqual(
    before.score.tracks.map((t) => t.notes.length),
    [2, 1, 0],
  )
})
