import test from 'node:test'
import assert from 'node:assert/strict'
import { parseMidi } from 'midi-file'
import type { Score, Track } from '../src/types.ts'
import { midi } from '../src/export.ts'

test('分轨保持固定通道，连音时先复位弯音再开始下一音', () => {
  const ids = ['drums', 'bass', 'piano', 'other', 'vocals']
  const tracks: Track[] = ids.map((id) => ({
    id,
    name: id,
    instrument: id,
    notes: [{ time: 0, duration: 0.5, midi: 64, velocity: 0.5 }],
  }))
  const vocal = tracks[4]!
  vocal.notes[0]!.bend = [
    [0, -100],
    [0.5, 50],
    [1, 100],
  ]
  vocal.notes.push({ time: 0.5, duration: 0.5, midi: 65, velocity: 1, bend: [[0, 190]] })
  const score: Score = {
    duration: 1,
    bpm: 120,
    mode: 'separate',
    tracks,
    key: null,
    warnings: [],
    chords: [],
  }
  const full = parseMidi(midi(score))
  assert.equal(full.header.numTracks, 6)
  for (const [i, id] of ids.entries()) {
    const events = full.tracks[i + 1]!
    assert.deepEqual(parseMidi(midi(score, id)).tracks[1], events)
    for (const m of events) if ('channel' in m) assert.equal(m.channel, [9, 1, 0, 2, 3][i])
  }
  let tick = 0
  const events = []
  for (const msg of full.tracks[5]!) {
    tick += msg.deltaTime
    if (msg.type === 'pitchBend' || msg.type === 'noteOff' || msg.type === 'noteOn')
      events.push([tick, msg.type, msg.type === 'pitchBend' ? msg.value : msg.noteNumber])
  }
  assert.deepEqual(events, [
    [0, 'pitchBend', -4096],
    [0, 'noteOn', 64],
    [240, 'pitchBend', 2048],
    [479, 'pitchBend', 4096],
    [480, 'noteOff', 64],
    [480, 'pitchBend', 0],
    [480, 'pitchBend', 7782],
    [480, 'noteOn', 65],
    [960, 'noteOff', 65],
    [960, 'pitchBend', 0],
  ])
})

test('低声部与主唱共享音色，使用独立通道及弯音', () => {
  const tracks: Track[] = ['drums', 'bass', 'piano', 'other', 'vocals', 'double'].map((id, i) => ({
    id,
    name: id,
    instrument: id === 'double' ? 'vocals' : id,
    notes: [{ time: 0, duration: 0.5, midi: 64 - i, velocity: 0.5 }],
  }))
  tracks[5]!.notes[0]!.bend = [
    [0, 50],
    [0.7, -50],
  ]
  const score: Score = {
    mode: 'separate',
    duration: 1,
    tracks,
    bpm: 120,
    key: null,
    warnings: [],
    chords: [],
  }
  const full = parseMidi(midi(score))
  assert.equal(full.header.numTracks, 7)
  const messages = full.tracks[6]!
  assert.deepEqual(messages, parseMidi(midi(score, 'double')).tracks[1])
  assert.deepEqual(
    messages.filter((m) => m.type === 'pitchBend').map((m) => [m.channel, m.value]),
    [
      [4, 2048],
      [4, -2048],
      [4, 0],
    ],
  )
  assert.equal(messages.find((m) => m.type === 'programChange')?.programNumber, 53)
})
