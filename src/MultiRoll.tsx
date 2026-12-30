import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react'
import {
  ArrowDownUp,
  CircleHelp,
  Eraser,
  Eye,
  EyeOff,
  FileDown,
  Hand,
  LocateFixed,
  Magnet,
  Maximize2,
  Minimize2,
  Minus,
  MousePointerSquareDashed,
  Pause,
  Pencil,
  Play,
  Plus,
  Redo2,
  Scan,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { fmt, type Note, type Score, type Track } from './types'
import {
  clamp,
  copy,
  minLength,
  move,
  paste,
  quantize,
  snap,
  stretch,
  transform,
  withSample,
  type Clip,
  type Frame,
} from './multirollEdit'
import './multiroll.css'

type Props = {
  score: Score
  at: number
  playing: boolean
  jump(seconds: number): void
  toggle(): void
  onChange(next: Score): void
  muted: string[]
  onMute(muted: string[]): void
  onExport?(): void
  audition?(midi: number, trackId: string, velocity: number): void
}

const tools = [
  ['pencil', Pencil, '绘制 / 移动', 'P'],
  ['select', MousePointerSquareDashed, '框选', 'B'],
  ['erase', Eraser, '擦除', 'E'],
  ['pan', Hand, '平移', 'H'],
] as const
type Tool = (typeof tools)[number][0]
type Point = { x: number; y: number; time: number; midi: number }
type Drag = {
  id: number
  kind: 'seek' | 'draw' | 'move' | 'resize' | 'select' | 'erase' | 'pan' | 'velocity' | 'key'
  start: Point
  frame: Frame
  note?: Note
  position: number
  pitch: number
  trackId: string
  lastMidi: number
}

const colorMap: Record<string, string> = {
  bass: '#74c5ff',
  drums: '#ffb078',
  piano: '#efdf85',
  double: '#fa8ba2',
  other: '#83e2ba',
  vocals: '#d2a1ff',
}
const palette = ['#e2d682', '#fc8e9c', '#77dedb', '#a5a9ff']
const black = (pitch: number) => [1, 3, 6, 8, 10].includes(pitch % 12)
const name = (midi: number) =>
  ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][midi % 12] + (Math.floor(midi / 12) - 1)
const velocity = (n: Note) => Math.max(1, Math.round(127 * n.velocity))
const describe = (n: Note) =>
  name(n.midi) + ' · ' + n.time.toFixed(3) + ' s · 时长 ' + n.duration.toFixed(3) + ' s · 力度 ' + velocity(n)
const keyWidth = 52,
  ruler = 26,
  lane = 77
const toggleId = (ids: string[], id: string) =>
  ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]

function pitchRange(score: Score) {
  const pitches = score.tracks.flatMap((t) => t.notes.map((n) => n.midi))
  const min = Math.min(48, ...pitches)
  const max = Math.max(72, ...pitches)
  const rows = Math.min(128, max - min + 5)
  return { rows, top: clamp(max + 2, rows - 1, 127) }
}

// The overview is based on the committed score. Updating the transport never redraws its paths.
function overview(score: Score) {
  return score.tracks.map((t) =>
    t.notes
      .map(
        (n) =>
          'M' +
          Math.round((2000 * n.time) / score.duration) +
          ' ' +
          (127 - n.midi) +
          'h' +
          Math.max(1, Math.round((2000 * n.duration) / score.duration)),
      )
      .join(''),
  )
}

// Give coincident unisons distinct clickable strips without changing their pitches.
function arrangeNotes(
  visible: Track[],
  top: number,
  rows: number,
  rowH: number,
  pixels: number,
  left: number,
) {
  const boxes = visible.flatMap((t) =>
    t.notes
      .filter((n) => n.midi <= top && n.midi > top - rows)
      .map((n) => ({
        id: t.id,
        n,
        x: keyWidth + (n.time - left) * pixels,
        y: ruler + (top - n.midi) * rowH,
        width: Math.max(n.duration * pixels, 3),
        height: rowH,
        part: 0,
      })),
  )
  const sorted = boxes.slice().sort((a, b) => a.n.midi - b.n.midi || a.x - b.x || a.id.localeCompare(b.id))
  for (let i = 0; i < sorted.length;) {
    const ends: number[] = []
    const first = i
    let tail = sorted[i].x + sorted[i].width
    while (i < sorted.length && sorted[i].n.midi === sorted[first].n.midi && sorted[i].x < tail - 0.01) {
      const box = sorted[i++]
      const slot = ends.findIndex((end) => end <= box.x + 0.01)
      box.part = slot < 0 ? ends.length : slot
      ends[box.part] = box.x + box.width
      tail = Math.max(tail, ends[box.part])
    }
    if (ends.length > 1)
      for (let j = first; j < i; j++) {
        sorted[j].height = rowH / ends.length
        sorted[j].y += sorted[j].part * sorted[j].height
      }
  }
  return boxes
}

export function MultiRoll({
  score,
  at,
  playing,
  jump,
  toggle,
  onChange,
  muted,
  onMute,
  onExport,
  audition,
}: Props) {
  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLDivElement>(null)
  const surface = useRef<SVGSVGElement>(null)
  const drag = useRef<Drag | null>(null)
  const lastScore = useRef(score)
  const history = useRef<{ past: Frame[]; future: Frame[] }>({ past: [], future: [] })
  const clipboard = useRef<Clip>([])
  const solo = useRef<{ id: string; prior: string[] } | null>(null)
  const [active, setActive] = useState(
    () => score.tracks.find((t) => t.id === 'piano')?.id || score.tracks.find((t) => t.id === 'other')?.id || score.tracks[0]?.id || '',
  )
  const [hidden, setHidden] = useState<string[]>([])
  const [tool, setTool] = useState<Tool>('pencil')
  const [fullscreen, setFullscreen] = useState(false)
  const [help, setHelp] = useState(false)
  const [follow, setFollow] = useState(true)
  const [divide, setDivide] = useState(4)
  const [size, setSize] = useState({ w: 800, h: 550 })
  const [view, setView] = useState(() => pitchRange(score))
  const [offset, setOffset] = useState(0)
  const [zoom, setZoom] = useState(48)
  const [selected, setSelected] = useState(() => new Set<Note>())
  const [preview, setPreview] = useState<Frame | null>(null)
  const [marquee, setMarquee] = useState<{ x: number; y: number; width: number; height: number } | null>(null)
  const [hover, setHover] = useState<{ pitch: number; cursor: string; label: string } | null>(null)
  const colors = useMemo(
    () =>
      Object.fromEntries(score.tracks.map((t, i) => [t.id, colorMap[t.id] || palette[i % palette.length]])),
    [score.tracks],
  )
  const paths = useMemo(() => overview(score), [score])
  const current = { score, selected }
  const display = preview || current
  const { top, rows } = view
  const { w, h } = size
  const gridH = h - ruler - lane
  const rowH = gridH / rows
  const beat = 60 / (score.bpm || 120)
  const grid = divide ? beat / divide : 0
  const pixels = zoom / beat
  const span = (w - keyWidth) / pixels
  const maxOffset = Math.max(0, score.duration - span)
  const left = clamp(offset, 0, maxOffset)
  const right = left + span
  const xAt = (time: number) => keyWidth + (time - left) * pixels
  const yAt = (midi: number) => ruler + (top - midi) * rowH
  const activeTrack = display.score.tracks.find((t) => t.id === active)
  const visible = useMemo(
    () =>
      display.score.tracks
        .filter((t) => !hidden.includes(t.id))
        .sort((a, b) => Number(a.id === active) - Number(b.id === active))
        .map((t) => ({ ...t, notes: t.notes.filter((n) => n.time + n.duration >= left && n.time < right) })),
    [display.score, hidden, active, left, right],
  )
  const visibleNotes = useMemo(
    () => arrangeNotes(visible, top, rows, rowH, pixels, left),
    [visible, top, rows, rowH, pixels, left],
  )
  const sounding = new Map<number, string>()
  if (playing)
    for (const { id, n } of visibleNotes) {
      if (!muted.includes(id) && n.time <= at && n.time + n.duration > at) sounding.set(n.midi, colors[id])
    }
  const stems = visible.find((t) => t.id === active)?.notes || []
  const firstBeat = Math.floor(left / beat)
  const beats = Array.from({ length: Math.ceil(span / beat) + 1 }, (_, i) => i + firstBeat)
  const keys = Array.from({ length: rows }, (_, i) => top - i)
  const sub = divide && zoom / divide >= 5 ? divide : 1
  const soloId =
    solo.current && muted.length === score.tracks.length - 1 && !muted.includes(solo.current.id)
      ? solo.current.id
      : null
  const selectedNote = display.selected.size === 1 ? display.selected.values().next().value : undefined

  useLayoutEffect(() => {
    const el = canvas.current!
    const fit = () =>
      setSize({ w: Math.max(el.clientWidth, keyWidth + 40), h: Math.max(el.clientHeight, 200) })
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (lastScore.current !== score) {
      lastScore.current = score
      history.current = { past: [], future: [] }
      setSelected(new Set())
      setPreview(null)
      drag.current = null
    }
  }, [score])
  // A stationary playhead must not pull the view back after manual navigation.
  const lastTime = useRef(-1)
  useEffect(() => {
    if (lastTime.current === at) return
    lastTime.current = at
    if (follow && !drag.current && (at < left || at >= right - span * 0.04))
      setOffset(clamp(at - span * 0.15, 0, maxOffset))
  }, [at, follow, left, right, span, maxOffset])

  function panTo(seconds: number, pitch = top) {
    setOffset(clamp(seconds, 0, maxOffset))
    setView({ rows, top: clamp(Math.round(pitch), rows - 1, 127) })
  }
  function zoomTime(multiplier: number, anchor = at >= left && at <= right ? at : left + span / 2) {
    const next = clamp(zoom * multiplier, 12, 384)
    const ratio = zoom / next
    setOffset(clamp(anchor - (anchor - left) * ratio, 0, score.duration - span * ratio))
    setZoom(next)
  }
  function zoomPitch(multiplier: number, anchor = top - rows / 2) {
    const next = clamp(Math.round(rows / multiplier), 8, 128)
    setView({ rows: next, top: clamp(Math.round(anchor + ((top - anchor) * next) / rows), next - 1, 127) })
  }

  useEffect(() => {
    const el = surface.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const x = clamp(e.clientX - r.left - keyWidth, 0, w - keyWidth)
      const y = clamp(e.clientY - r.top - ruler, 0, gridH)
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : 1)
      if (e.ctrlKey || e.metaKey) zoomTime(dy < 0 ? 1.2 : 1 / 1.2, left + x / pixels)
      else if (e.altKey) zoomPitch(dy < 0 ? 1.2 : 1 / 1.2, top - y / rowH)
      else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(dy)) panTo(left + (e.deltaX || dy) / pixels)
      else panTo(left, top - Math.sign(dy) * Math.max(1, Math.round(Math.abs(dy) / 26)))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  })

  function apply(next: Frame) {
    setSelected(next.selected)
    if (score !== next.score) {
      lastScore.current = next.score
      onChange(next.score)
    }
  }
  function commit(next: Frame) {
    if (next.score !== score) {
      history.current.past.push(current)
      if (history.current.past.length > 64) history.current.past.shift()
      history.current.future = []
    }
    apply(next)
  }
  function restore(redo = false) {
    const { past, future } = history.current
    const next = (redo ? future : past).pop()
    if (!next) return
    ;(redo ? past : future).push(current)
    apply(next)
  }
  function cancel() {
    drag.current = null
    setPreview(null)
    setMarquee(null)
  }
  function remove() {
    if (selected.size) commit(transform(current, () => null))
  }
  function duplicate() {
    if (!selected.size) return
    const clip = copy(current)
    const end = Math.max(...clip.map((c) => c.note.time + c.note.duration))
    const start = grid ? Math.ceil((end - 1e-8) / grid) * grid : end
    const from = Math.min(...clip.map((c) => c.note.time))
    if (start + end - from > score.duration + 1e-8) return
    commit(paste(current, clip, start))
    if (start >= right) panTo(start - span * 0.1)
  }
  function changeActive(id: string) {
    setActive(id)
    setHidden(hidden.filter((k) => k !== id))
    setSelected(new Set())
  }
  function mute(id: string) {
    solo.current = null
    onMute(toggleId(muted, id))
  }
  function isolate(id: string) {
    if (soloId === id) {
      onMute(solo.current!.prior)
      solo.current = null
    } else {
      solo.current = { id, prior: soloId ? solo.current!.prior : muted }
      onMute(score.tracks.map((t) => t.id).filter((k) => k !== id))
    }
  }
  function show(id: string) {
    setHidden(toggleId(hidden, id))
    if (!hidden.includes(id)) {
      const track = score.tracks.find((t) => t.id === id)!
      const next = new Set(selected)
      track.notes.forEach((n) => next.delete(n))
      setSelected(next)
      if (active === id) setActive(score.tracks.find((t) => t.id !== id && !hidden.includes(t.id))?.id || '')
    } else if (!active) setActive(id)
  }

  function keyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      if (drag.current) cancel()
      else if (help) setHelp(false)
      else if (fullscreen) setFullscreen(false)
      else setSelected(new Set())
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) {
      e.stopPropagation()
      return
    }
    if (drag.current) return
    const ctrl = e.ctrlKey || e.metaKey
    const key = e.key.toLowerCase()
    const assign = tools.find((t) => t[3].toLowerCase() === key)
    if (key === ' ' && !(e.target instanceof HTMLButtonElement)) toggle()
    else if (ctrl && (key === 'z' || key === 'y')) restore(key === 'y' || e.shiftKey)
    else if (ctrl && key === 'a') setSelected(new Set(activeTrack?.notes))
    else if (ctrl && key === 'd') duplicate()
    else if (ctrl && (key === 'c' || key === 'x')) {
      clipboard.current = copy(current)
      if (key === 'x') remove()
    } else if (ctrl && key === 'v') commit(paste(current, clipboard.current, snap(at, grid)))
    else if (key === 'delete' || key === 'backspace') remove()
    else if (!ctrl && key === 'q' && selected.size && grid) commit(quantize(current, grid))
    else if (!ctrl && assign) setTool(assign[0])
    else if (key === 'arrowup' || key === 'arrowdown') {
      const step = (key === 'arrowup' ? 1 : -1) * (e.shiftKey ? 12 : 1)
      if (selected.size) commit(move(current, 0, step))
      else panTo(left, top + step)
    } else if (key === 'arrowleft' || key === 'arrowright') {
      const step = (key === 'arrowleft' ? -1 : 1) * (e.altKey ? 0.01 : grid || beat / 4)
      if (selected.size) commit(e.shiftKey ? stretch(current, step) : move(current, step, 0))
      else jump(clamp(at + step, 0, score.duration))
    } else if (key === 'home') jump(0)
    else if (key === 'end') jump(score.duration)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  function point(e: PointerEvent<SVGSVGElement>): Point {
    const r = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - r.left,
      y = e.clientY - r.top
    return {
      x,
      y,
      time: clamp(left + (x - keyWidth) / pixels, 0, score.duration),
      midi: clamp(top - Math.floor((y - ruler) / rowH), 0, 127),
    }
  }
  function hitNote(p: Point) {
    return visibleNotes.findLast(
      (b) => b.n.midi === p.midi && p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y < b.y + b.height,
    )
  }
  const nearEdge = (p: Point, b: (typeof visibleNotes)[number]) =>
    p.x > b.x + b.width - Math.min(7, b.width * 0.35)
  function hitStem(p: Point) {
    let best: Note | undefined
    let distance = Infinity
    for (const n of stems) {
      const dx = Math.abs(p.x - xAt(n.time))
      const d = dx + Math.abs(p.y - (h - 6 - n.velocity * (lane - 12))) * 0.05
      if (dx <= 10 && d <= distance) {
        distance = d
        best = n
      }
    }
    return best
  }
  function changeVelocity(frame: Frame, p: Point) {
    const value = clamp(Math.round((127 * (h - 6 - p.y)) / (lane - 12)), 1, 127) / 127
    setPreview(transform(frame, (n) => ({ ...n, velocity: value })))
  }
  function pointerDown(e: PointerEvent<SVGSVGElement>) {
    if (drag.current || e.button > 2) return
    e.preventDefault()
    root.current?.focus({ preventScroll: true })
    const p = point(e)
    const begin = (kind: Drag['kind'], frame = current, note?: Note, trackId = active) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = {
        id: e.pointerId,
        kind,
        start: p,
        frame,
        note,
        position: left,
        pitch: top,
        lastMidi: p.midi,
        trackId,
      }
    }
    if (e.button === 1 || (tool === 'pan' && p.y >= ruler && p.x >= keyWidth)) {
      begin('pan')
    } else if (p.y < ruler) {
      if (p.x < keyWidth) return
      begin('seek')
      jump(p.time)
    } else if (p.x < keyWidth) {
      if (p.y < h - lane && active) {
        begin('key')
        audition?.(p.midi, active, 0.75)
        setHover({ pitch: p.midi, cursor: 'pointer', label: name(p.midi) })
      }
    } else if (p.y >= h - lane) {
      const n = hitStem(p)
      if (!n) return
      const frame = selected.has(n) ? current : { score, selected: new Set([n]) }
      begin('velocity', frame, n)
      changeVelocity(frame, p)
    } else {
      const hit = hitNote(p)
      if (tool === 'erase' || e.button === 2) {
        const erased = { score, selected: new Set<Note>() }
        begin('erase', erased)
        if (hit) {
          erased.selected.add(hit.n)
          setPreview(transform(erased, () => null))
        }
      } else if (hit) {
        const { n, id } = hit
        setActive(id)
        if (e.shiftKey && selected.has(n)) {
          const next = new Set(selected)
          next.delete(n)
          setSelected(next)
          return
        }
        const next = selected.has(n) ? selected : new Set(e.shiftKey ? [...selected, n] : [n])
        begin(nearEdge(p, hit) ? 'resize' : 'move', { score, selected: next }, n, id)
        setPreview({ score, selected: next })
        audition?.(n.midi, id, n.velocity)
      } else if (tool === 'select' || e.ctrlKey || e.metaKey || e.shiftKey) {
        const frame = { score, selected: e.shiftKey ? selected : new Set<Note>() }
        begin('select', frame)
        setPreview(frame)
      } else if (active && p.time < score.duration - minLength) {
        const step = e.altKey ? 0 : grid
        const time = clamp(step ? Math.floor(p.time / step) * step : p.time, 0, score.duration - minLength)
        const note = withSample(
          {
            time,
            midi: p.midi,
            duration: Math.min(step || beat / 2, score.duration - time),
            velocity: 100 / 127,
          },
          activeTrack,
        )
        const frame = paste(current, [{ id: active, note }], time)
        begin('draw', frame, note)
        setPreview(frame)
        audition?.(note.midi, active, note.velocity)
      }
    }
  }
  function pointerMove(e: PointerEvent<SVGSVGElement>) {
    const p = point(e)
    const d = drag.current
    if (!d) {
      if (p.y < ruler) setHover({ pitch: -1, cursor: 'pointer', label: fmt(p.time) + ' · 点击标尺定位' })
      else if (p.y >= h - lane) {
        const n = hitStem(p)
        setHover({
          pitch: -1,
          cursor: n ? 'ns-resize' : 'default',
          label: n ? describe(n) : '上下拖动力度杆',
        })
      } else if (p.x < keyWidth)
        setHover({ pitch: p.midi, cursor: 'pointer', label: name(p.midi) + ' · MIDI ' + p.midi })
      else {
        const hit = hitNote(p)
        const cursor =
          tool === 'pan'
            ? 'grab'
            : tool === 'erase'
              ? 'cell'
              : hit
                ? nearEdge(p, hit)
                  ? 'ew-resize'
                  : 'move'
                : 'crosshair'
        setHover({
          pitch: p.midi,
          cursor,
          label: hit ? describe(hit.n) : name(p.midi) + ' · ' + p.time.toFixed(3) + ' s',
        })
      }
      return
    }
    if (d.id !== e.pointerId) return
    const { start, frame, note } = d
    const step = e.altKey ? 0 : grid
    const dx = p.x - start.x,
      dy = p.y - start.y
    switch (d.kind) {
      case 'seek':
        jump(p.time)
        break
      case 'key':
        if (p.midi !== d.lastMidi) audition?.(p.midi, d.trackId, 0.75)
        d.lastMidi = p.midi
        setHover({ pitch: p.midi, cursor: 'pointer', label: name(p.midi) })
        break
      case 'pan':
        panTo(d.position - dx / pixels, d.pitch + dy / rowH)
        break
      case 'velocity':
        changeVelocity(frame, p)
        break
      case 'erase': {
        const hit = hitNote(p)
        if (hit && p.y >= ruler && p.y < h - lane && p.x >= keyWidth) {
          frame.selected.add(hit.n)
          setPreview(transform(frame, () => null))
        }
        break
      }
      case 'select': {
        const box = {
          x: Math.min(start.x, p.x),
          y: Math.min(start.y, p.y),
          width: Math.abs(dx),
          height: Math.abs(dy),
        }
        setMarquee(box)
        const next = new Set(frame.selected)
        visibleNotes.forEach((b) => {
          if (
            b.x + b.width > box.x &&
            b.x < box.x + box.width &&
            b.y + b.height > box.y &&
            b.y < box.y + box.height
          )
            next.add(b.n)
        })
        setPreview({ score, selected: next })
        break
      }
      case 'draw':
        if (note)
          setPreview(
            Math.abs(dx) < 3
              ? frame
              : stretch(frame, Math.max(step || minLength, snap(p.time - note.time, step)) - note.duration),
          )
        break
      case 'move': {
        const pitchDelta = Math.round(-dy / rowH)
        const next = move(frame, snap(dx / pixels, step), pitchDelta)
        setPreview(next)
        if (note && d.lastMidi !== note.midi + pitchDelta) {
          d.lastMidi = clamp(note.midi + pitchDelta, 0, 127)
          audition?.(d.lastMidi, d.trackId, note.velocity)
        }
        break
      }
      case 'resize':
        setPreview(stretch(frame, snap(dx / pixels, step)))
        break
    }
  }
  function pointerUp(e: PointerEvent<SVGSVGElement>) {
    if (drag.current?.id !== e.pointerId) return
    if (preview) commit(preview)
    cancel()
  }
  function navigate(e: PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    panTo(((e.clientX - rect.left) / rect.width) * score.duration - span / 2)
  }

  return (
    <div
      className={'mr-roll' + (fullscreen ? ' mr-full' : '')}
      ref={root}
      tabIndex={0}
      aria-label="多轨钢琴卷帘"
      onKeyDown={keyDown}
      onClick={(e) => {
        if ((e.target as Element).closest('button')) root.current?.focus({ preventScroll: true })
      }}
    >
      <div className="mr-tools">
        <div className="mr-set">
          <button
            className="mr-play"
            aria-label={playing ? '暂停卷帘' : '播放卷帘'}
            title="空格播放 / 暂停"
            onClick={toggle}
          >
            {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          </button>
          <time>{fmt(at)}</time>
        </div>
        <div className="mr-set">
          {tools.map(([id, Icon, label, key]) => (
            <button
              key={id}
              aria-pressed={id === tool}
              aria-label={label}
              title={label + ' (' + key + ')'}
              onClick={() => setTool(id)}
            >
              <Icon />
            </button>
          ))}
          <button
            title="删除选中音符 (Delete)"
            aria-label="删除音符"
            disabled={!selected.size}
            onClick={remove}
          >
            <Trash2 />
          </button>
        </div>
        <div className="mr-set">
          <label title="网格吸附 · 按住 Alt 临时关闭">
            <Magnet />
            <select value={divide} aria-label="网格吸附" onChange={(e) => setDivide(+e.currentTarget.value)}>
              <option value={0}>自由</option>
              {[1, 2, 3, 4, 6, 8].map((n) => (
                <option key={n} value={n}>
                  {'1/' + 4 * n}
                </option>
              ))}
            </select>
          </label>
          <button
            title="将起音量化到网格 (Q)"
            aria-label="量化"
            disabled={!selected.size || !grid}
            onClick={() => commit(quantize(current, grid))}
          >
            Q
          </button>
        </div>
        <div className="mr-set">
          <button
            aria-label="撤销"
            title="撤销 (Ctrl Z)"
            disabled={!history.current.past.length}
            onClick={() => restore()}
          >
            <Undo2 />
          </button>
          <button
            aria-label="重做"
            title="重做 (Ctrl Y)"
            disabled={!history.current.future.length}
            onClick={() => restore(true)}
          >
            <Redo2 />
          </button>
        </div>
        <div className="mr-set">
          <button
            aria-label="缩小时间轴"
            title="缩小时间轴 (Ctrl 滚轮)"
            disabled={zoom <= 12}
            onClick={() => zoomTime(1 / 1.5)}
          >
            <ZoomOut />
          </button>
          <button
            aria-label="放大时间轴"
            title="放大时间轴 (Ctrl 滚轮)"
            disabled={zoom >= 384}
            onClick={() => zoomTime(1.5)}
          >
            <ZoomIn />
          </button>
          <button
            aria-label="跟随播放"
            title="跟随播放"
            aria-pressed={follow}
            onClick={() => {
              setFollow(!follow)
              if (!follow) panTo(at - span * 0.2)
            }}
          >
            <LocateFixed />
          </button>
        </div>
        <div className="mr-set mr-end">
          <button aria-label="操作说明" title="操作说明" aria-pressed={help} onClick={() => setHelp(!help)}>
            <CircleHelp />
          </button>
          <button
            aria-label={fullscreen ? '退出全屏' : '全屏编辑'}
            title={fullscreen ? '退出全屏 (Esc)' : '全屏编辑'}
            onClick={() => setFullscreen(!fullscreen)}
          >
            {fullscreen ? <Minimize2 /> : <Maximize2 />}
          </button>
          {onExport && (
            <button
              className="mr-export"
              title="导出当前编辑版多轨 MIDI"
              aria-label="导出编辑版 MIDI"
              onClick={onExport}
            >
              <FileDown />
              MIDI
            </button>
          )}
        </div>
      </div>
      {help && (
        <div className="mr-help">
          <span>
            <b>P 绘制</b> 点空白新增，拖音符移动，拖右沿改长度，右键擦除。
          </span>
          <span>
            <b>B 框选</b> Shift 加选，方向键移动，Shift + ← → 改长度，Q 量化。
          </span>
          <span>
            <b>Ctrl + A / C / X / V / D</b> 全选当前轨、复制、剪切、粘贴到播放头、接续复制。
          </span>
          <span>
            <b>H 平移</b> 拖动概览或按中键。滚轮移调区，Shift 横移，Ctrl 缩放时间，Alt 缩放琴键。
          </span>
          <span>
            <b>轨道</b> 点名称切换编辑轨，M 静音，S 独奏，眼睛仅控制显示。力度栏随编辑轨切换。
          </span>
          <span>
            <b>网格</b> 以 4/4 拍作参考，按住 Alt 自由编辑。中央 C 记作 C4（MIDI 60）。
          </span>
        </div>
      )}
      <div className="mr-tracks">
        {display.score.tracks.map((t) => (
          <div
            key={t.id}
            className="mr-track"
            data-active={t.id === active}
            data-muted={muted.includes(t.id)}
            style={{ '--track': colors[t.id] } as CSSProperties}
          >
            <button
              className="mr-track-name"
              aria-pressed={t.id === active}
              title={'编辑 ' + t.name + ' · ' + t.notes.length + ' 个音符'}
              onClick={() => changeActive(t.id)}
            >
              <i />
              {t.name}
            </button>
            <button
              className="mr-mute"
              aria-label={'静音' + t.name}
              title={'静音 ' + t.name}
              aria-pressed={muted.includes(t.id)}
              onClick={() => mute(t.id)}
            >
              M
            </button>
            <button
              className="mr-solo"
              aria-label={'独奏' + t.name}
              title={'独奏 ' + t.name}
              aria-pressed={soloId === t.id}
              onClick={() => isolate(t.id)}
            >
              S
            </button>
            <button
              aria-label={'显示' + t.name}
              title={hidden.includes(t.id) ? '显示音符' : '隐藏音符'}
              aria-pressed={!hidden.includes(t.id)}
              onClick={() => show(t.id)}
            >
              {hidden.includes(t.id) ? <EyeOff /> : <Eye />}
            </button>
          </div>
        ))}
      </div>
      <div className="mr-overview">
        <span>
          {(score.bpm || 120).toFixed(0)}
          <small>BPM</small>
        </span>
        <svg
          aria-label="拖动浏览全曲"
          preserveAspectRatio="none"
          viewBox="0 0 2000 128"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            navigate(e)
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) navigate(e)
          }}
        >
          {score.tracks.map(
            (t, i) =>
              !hidden.includes(t.id) && (
                <path
                  key={t.id}
                  d={paths[i]}
                  stroke={colors[t.id]}
                  strokeWidth="6"
                  opacity={muted.includes(t.id) ? 0.25 : 0.68}
                />
              ),
          )}
          <rect
            x={(left / score.duration) * 2000}
            width={Math.min(2000, (span / score.duration) * 2000)}
            y="3"
            height="122"
            fill="#a7cfcf30"
            stroke="#bfd9dd"
            strokeWidth="3"
          />
          <path d={'M' + (at / score.duration) * 2000 + ' 0v128'} stroke="#ffca81" strokeWidth="4" />
        </svg>
      </div>
      <div className="mr-work">
        <div className="mr-canvas" ref={canvas}>
          <svg
            className="mr-grid"
            ref={surface}
            width={w}
            height={h}
            role="application"
            aria-label="音符与力度编辑区"
            onPointerDown={pointerDown}
            onPointerMove={pointerMove}
            onPointerUp={pointerUp}
            onPointerCancel={cancel}
            onLostPointerCapture={cancel}
            onPointerLeave={() => setHover(null)}
            onContextMenu={(e) => e.preventDefault()}
            style={{ cursor: hover?.cursor || 'crosshair' }}
          >
            <rect width={w} height={h} fill="#222c30" />
            {keys.map((m) => (
              <g key={m}>
                <rect
                  x={keyWidth}
                  y={yAt(m)}
                  width={w - keyWidth}
                  height={rowH}
                  fill={hover?.pitch === m ? '#44565c' : black(m) ? '#222b30' : '#2a353a'}
                />
                {m % 12 === 0 && (
                  <path d={'M' + keyWidth + ' ' + (yAt(m) + rowH) + 'H' + w} stroke="#56636a" />
                )}
              </g>
            ))}
            <rect width={w} height={ruler} fill="#354046" />
            <rect y={h - lane} width={w} height={lane} fill="#1b2428" />
            {beats.map((b) => {
              const x = xAt(b * beat)
              const bar = b % 4 === 0
              return (
                <g key={b} shapeRendering="crispEdges">
                  {bar && b % 8 === 0 && (
                    <rect x={x} y={ruler} width={4 * zoom} height={h - ruler} fill="#000" opacity="0.085" />
                  )}
                  <path
                    d={'M' + x + ' ' + (bar ? 0 : ruler - 6) + 'V' + h}
                    stroke={bar ? '#63747b' : '#435055'}
                  />
                  {Array.from({ length: sub - 1 }, (_, i) => (
                    <path
                      key={i}
                      d={'M' + (x + (zoom * (i + 1)) / sub) + ' ' + ruler + 'V' + h}
                      stroke="#889497"
                      opacity=".14"
                    />
                  ))}
                  {bar && (
                    <text x={x + 6} y={17} fill="#edf5f6">
                      {1 + b / 4}
                    </text>
                  )}
                  {!bar && zoom >= 58 && (
                    <text x={x + 5} y={17} fill="#9daeb5" fontSize="10">
                      {(b % 4) + 1}
                    </text>
                  )}
                </g>
              )
            })}
            <path d={'M0 ' + (h - lane) + 'H' + w} stroke="#56636a" strokeWidth="2" />
            {visibleNotes.map(({ id, n, x, y, width, height }, i) => {
              const on = display.selected.has(n)
              const gap = height >= 4 ? 0.45 : 0.12
              return (
                <g key={i} data-track={id} data-note={n.midi} opacity={muted.includes(id) ? 0.32 : 1}>
                  <rect
                    x={x}
                    y={y + gap}
                    width={width}
                    height={Math.max(0.8, height - 2 * gap)}
                    rx={Math.min(2, height * 0.2)}
                    fill={on ? '#fff1ab' : colors[id]}
                    fillOpacity={on ? 1 : 0.55 + n.velocity * 0.45}
                    stroke={on ? '#fff' : '#11191c'}
                    strokeWidth={on ? 1.25 : height < 4 ? 0.2 : 0.55}
                  />
                  {height >= 11 && width >= 23 && (
                    <text x={x + 3} y={y + height * 0.5 + 3.5} fill="#1e292a" fontSize={10}>
                      {name(n.midi)}
                    </text>
                  )}
                  {height >= 9 && width >= 12 && (
                    <path d={'M' + (x + width - 3) + ' ' + (y + 3) + 'v' + (height - 6)} stroke="#0005" />
                  )}
                  <title>{id + ' · ' + describe(n)}</title>
                </g>
              )
            })}
            {stems.map((n, i) => {
              const x = xAt(n.time),
                y = h - 6 - n.velocity * (lane - 12)
              return (
                <g
                  key={i}
                  data-velocity={velocity(n)}
                  fill={display.selected.has(n) ? '#fff1ab' : colors[active]}
                >
                  <rect x={x - 1.1} y={y} width="2.2" height={h - y} opacity=".78" />
                  <circle cx={x} cy={y} r={3} />
                </g>
              )
            })}
            <rect width={keyWidth} height={h} fill="#20292d" />
            <text x={keyWidth / 2} y={17} fill="#b5c5ca" textAnchor="middle">
              4/4
            </text>
            <rect x={0} y={ruler} width={keyWidth - 1} height={gridH} fill="#b5bec3" />
            {keys.map((m) => {
              const dark = black(m),
                y = yAt(m)
              return (
                <g key={m}>
                  <rect
                    x="0"
                    y={y}
                    width={dark ? keyWidth * 0.62 : keyWidth - 1}
                    height={rowH}
                    rx={dark ? 1 : 0}
                    fill={
                      sounding.get(m) ||
                      (hover?.pitch === m ? colors[active] || '#92ddc7' : dark ? '#1b2227' : '#cdd5d9')
                    }
                  />
                  <path
                    d={
                      'M' +
                      (dark ? keyWidth * 0.62 : 0) +
                      ' ' +
                      (y + (dark ? 0.5 : 1) * rowH) +
                      'H' +
                      (keyWidth - 1)
                    }
                    stroke="#67757c"
                    strokeWidth=".8"
                  />
                  {m % 12 === 0 && (
                    <text
                      x={keyWidth - 6}
                      y={y + rowH / 2 + 3.5}
                      fill="#16262d"
                      fontWeight="bold"
                      fontSize="10"
                      textAnchor="end"
                    >
                      {name(m)}
                    </text>
                  )}
                </g>
              )
            })}
            <text x={keyWidth / 2} y={h - lane + 21} fill={colors[active] || '#9cabb0'} textAnchor="middle">
              力度
            </text>
            <text x={keyWidth / 2} y={h - lane + 40} fill="#b3c1c7" textAnchor="middle" fontSize="10">
              {selectedNote ? velocity(selectedNote) : '1–127'}
            </text>
            {at >= left && at <= right && (
              <g pointerEvents="none" data-head="">
                <path d={'M' + xAt(at) + ' 0V' + h} stroke="#ffc279" strokeWidth="1.5" />
                <path d={'M' + (xAt(at) - 6) + ' 0h12v6l-6 6-6-6Z'} fill="#ffc279" />
              </g>
            )}
            {marquee && <rect {...marquee} fill="#d5f6ff22" stroke="#d5f6ff" strokeDasharray="4 3" />}
          </svg>
        </div>
        <div className="mr-vertical">
          <button aria-label="适配全部音域" title="适配全部音域" onClick={() => setView(pitchRange(score))}>
            <Scan />
          </button>
          <button
            aria-label="放大琴键"
            title="放大琴键 (Alt 滚轮)"
            disabled={rows <= 8}
            onClick={() => zoomPitch(1.35)}
          >
            <Plus />
          </button>
          <input
            type="range"
            aria-label="上下浏览音高"
            min="0"
            max={128 - rows}
            value={127 - top}
            onChange={(e) => panTo(left, 127 - Number(e.currentTarget.value))}
          />
          <button
            aria-label="缩小琴键"
            title="缩小琴键 (Alt 滚轮)"
            disabled={rows >= 128}
            onClick={() => zoomPitch(1 / 1.35)}
          >
            <Minus />
          </button>
          <ArrowDownUp />
        </div>
      </div>
      <div className="mr-status">
        <span style={{ color: colors[active] }}>
          {activeTrack ? activeTrack.name + ' · ' + activeTrack.notes.length + ' 音' : '无显示轨道'}
        </span>
        <span>{display.selected.size ? '已选 ' + display.selected.size + ' 音' : '未选中'}</span>
        <span>
          {selectedNote ? describe(selectedNote) : hover?.label || '点格子绘制 · 拖右沿改长度 · 右键擦除'}
        </span>
        <time>
          {fmt(left)} – {fmt(Math.min(score.duration, right))}
        </time>
      </div>
    </div>
  )
}
