import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as Pointer, KeyboardEvent, Ref } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Crosshair,
  Download,
  Eraser,
  Pause,
  Pencil,
  Play,
  Redo2,
  RotateCcw,
  Undo2,
  ZoomIn,
  ZoomOut,
  AudioLines,
} from 'lucide-react'
import {
  clamp,
  draftKey,
  drawLane,
  editNote,
  lanes,
  noteEnd,
  noteName,
  parseTeto,
  pointIndex,
  QUARTER,
  restoreDraft,
  saveDraft,
  serializeTeto,
  trackDraftKey,
  valueAt,
} from './tetoModel'
import type { Lane, SingingNote, Svp, VocalGroup } from './tetoModel'
import './tetoeditor.css'

type Props = {
  src: string
  at: number
  duration: number
  jump: (seconds: number) => void
  title?: string
  playing?: boolean
  toggle?: () => void
  rendered?: boolean
  audition?: (midi: number) => void
}
type Loaded = { src: string; project: Svp; storage: string; drafts: VocalGroup[] }
type Frame = { group: VocalGroup; index: number }
type Channel = Frame & { past: Frame[]; future: Frame[] }
type Drag = {
  id: number
  x: number
  y: number
  original: Frame
  updated: VocalGroup
  pitch: number
  type: 'seek' | 'pan' | 'left' | 'right' | 'move' | 'curve'
  stroke: Map<number, number>
  moved: boolean
  erase: boolean
  start: number
  high: number
}

const KEY = 46,
  TOP = 27,
  ROW = 19,
  ROWS = 15
const GRID = TOP + ROW * ROWS,
  AUTO = GRID + 10,
  BOTTOM = AUTO + 91,
  HEIGHT = BOTTOM + 12
const fmt = (t: number) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0')
const nearest = (notes: SingingNote[], tick: number) => {
  const i = notes.findIndex((n) => noteEnd(n) > tick)
  return i === -1 ? notes.length - 1 : i
}

export function TetoEditor(props: Props) {
  const { src } = props
  const [loaded, setLoaded] = useState<Loaded>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setError('')
    ;(async () => {
      const response = await fetch(src, { signal: controller.signal, cache: 'no-cache' })
      if (!response.ok) throw new Error('SVP 读取失败（' + response.status + '）')
      const text = await response.text()
      const project = parseTeto(text)
      const storage = draftKey(src, text)
      const drafts = project.tracks.map(({ mainGroup }, i) => {
        try {
          const local = localStorage.getItem(trackDraftKey(storage, i))
          if (local) return restoreDraft(mainGroup, local)
        } catch {
          /* A damaged or inaccessible draft must not block the other voices. */
        }
        return mainGroup
      })
      if (!controller.signal.aborted) setLoaded({ src, project, storage, drafts })
    })().catch((e) => {
      if (!controller.signal.aborted) setError(e.message)
    })
    return () => controller.abort()
  }, [src, retry])
  if (!loaded || loaded.src !== src)
    return (
      <div className="tv-loading" role="status">
        {error ? (
          <>
            无法载入 Teto 工程 · {error} <button onClick={() => setRetry(retry + 1)}>重试</button>
          </>
        ) : (
          '读取 Teto 工程…'
        )}
      </div>
    )
  return <Workstation key={loaded.storage} {...props} loaded={loaded} />
}

function Field({
  label,
  value,
  text,
  hint,
  commit,
  inputRef,
  step = 1,
  min,
  max,
}: {
  label: string
  value: string | number
  text?: boolean
  hint?: string
  commit: (value: string) => void
  inputRef?: Ref<HTMLInputElement>
  step?: number
  min?: number
  max?: number
}) {
  const [draft, setDraft] = useState<string>()
  return (
    <label>
      {label}
      <input
        ref={inputRef}
        type={text ? 'text' : 'number'}
        value={draft ?? value}
        autoComplete="off"
        placeholder={hint}
        aria-label={label}
        step={text ? undefined : step}
        min={min}
        max={max}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => {
          const v = e.target.value
          if (draft !== undefined && (text || (v && Number.isFinite(Number(v))))) commit(v)
          setDraft(undefined)
        }}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
          if (e.key === 'Escape') {
            e.currentTarget.value = String(value)
            setDraft(undefined)
            e.currentTarget.blur()
          }
        }}
      />
    </label>
  )
}

function Workstation({
  loaded,
  duration,
  at,
  playing,
  toggle,
  jump,
  audition,
  title,
  rendered,
}: Props & { loaded: Loaded }) {
  const { project, storage, drafts } = loaded
  const [track, setTrack] = useState(0)
  const multi = drafts.length > 1
  const original = project.tracks[track].mainGroup,
    db = project.tracks[track].mainRef.database
  const bpm = project.time.tempo[0].bpm,
    meter = project.time.meter[0]
  const perSecond = (QUARTER * bpm) / 60
  const limit = Math.max(Math.round(duration * perSecond), noteEnd(original.notes[original.notes.length - 1]))
  const tick = Math.round(at * perSecond)
  const clip = useId()
  const panel = useRef<HTMLDivElement>(null)
  const drawing = useRef<SVGSVGElement>(null)
  const lyric = useRef<HTMLInputElement>(null)
  const drag = useRef<Drag | null>(null)
  const [saved, setSaved] = useState(true)
  const persisted = useRef(drafts.slice())
  const [width, setWidth] = useState(750)
  const [zoom, setZoom] = useState(116)
  const [snap, setSnap] = useState(0)
  const [lane, setLane] = useState<Lane>(
    drafts[0].parameters.pitchDelta.points.length ? 'pitchDelta' : 'loudness',
  )
  const [erase, setErase] = useState(false)
  const [follow, setFollow] = useState(true)
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null)
  const [channels, setChannels] = useState<Channel[]>(() =>
    drafts.map((group) => ({ group, index: nearest(group.notes, tick), past: [], future: [] })),
  )
  const history = channels[track]
  const { group, index } = history
  function patchChannel(change: Partial<Channel>, target = track) {
    setChannels((previous) => previous.map((c, i) => (i === target ? { ...c, ...change } : c)))
  }
  const [preview, setPreview] = useState<VocalGroup>()
  const live = preview ?? group
  const { notes, parameters } = live
  const note = notes[index]
  const [high, setHigh] = useState(() => clamp(note.pitch + 7, ROWS - 1, 127))
  const [offset, setOffset] = useState(() => Math.max(0, (at > 0 ? tick : note.onset) - QUARTER * 0.85))
  const scale = zoom / QUARTER
  const span = (width - KEY) / scale
  const left = clamp(offset, 0, limit - span),
    right = left + span
  const x = (t: number) => KEY + (t - left) * scale
  const y = (midi: number) => TOP + (high - midi + 0.5) * ROW
  const row = (py: number) => high - Math.floor((py - TOP) / ROW)
  const time = (px: number) => clamp(Math.round(left + (px - KEY) / scale), 0, limit)
  const snapped = (t: number) =>
    snap ? Math.round(t / ((4 * QUARTER) / snap)) * ((4 * QUARTER) / snap) : Math.round(t)
  const param = lanes[lane],
    points = parameters[lane].points
  const level = (py: number) =>
    Number((param.min + (param.max - param.min) * clamp((BOTTOM - py) / (BOTTOM - AUTO), 0, 1)).toFixed(3))
  const cy = (n: number) => BOTTOM - clamp((n - param.min) / (param.max - param.min), 0, 1) * (BOTTOM - AUTO)
  const active = nearest(notes, tick)
  const inNote = tick >= notes[active].onset && tick < noteEnd(notes[active])
  const dirty = channels.some((c, i) => c.group !== project.tracks[i].mainGroup)
  const step = (meter.numerator * 4) / meter.denominator
  const visible = notes.map((n, i) => ({ n, i })).filter(({ n }) => noteEnd(n) >= left && n.onset <= right)
  const mini = useMemo(() => {
    const pitches = notes.map((n) => n.pitch)
    const floor = Math.min(...pitches),
      range = Math.max(12, Math.max(...pitches) - floor)
    return notes
      .map(
        (n) =>
          'M' +
          ((1000 * n.onset) / limit).toFixed(2) +
          ' ' +
          (24 - ((n.pitch - floor) * 20) / range).toFixed(1) +
          'h' +
          Math.max(1, (n.duration * 1000) / limit).toFixed(1),
      )
      .join('')
  }, [notes, limit])
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(180, entry.contentRect.width)))
    observer.observe(panel.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    let complete = true
    channels.forEach(({ group }, i) => {
      if (persisted.current[i] === group) return
      const key = trackDraftKey(storage, i)
      const original = project.tracks[i].mainGroup
      try {
        if (group !== original) localStorage.setItem(key, saveDraft(original, group))
        else localStorage.removeItem(key)
        persisted.current[i] = group
      } catch {
        complete = false
      }
    })
    setSaved(complete)
  }, [storage, channels, project])
  useEffect(() => {
    if (!follow || drag.current || (!playing && !at)) return
    if (tick < left || tick > right - span * 0.04) setOffset(Math.max(0, tick - span * 0.16))
    if (inNote && (notes[active].pitch > high || notes[active].pitch <= high - ROWS))
      setHigh(clamp(notes[active].pitch + 7, ROWS - 1, 127))
  }, [follow, tick, playing, at, left, right, span, high, inNote, active, notes])

  function commit(next: VocalGroup, selected = index) {
    if (next === group) return
    patchChannel({ group: next, past: [...history.past.slice(-79), { group, index: selected }], future: [] })
  }
  function switchTrack(i: number) {
    if (i === track || drag.current) return
    const { group, index } = channels[i]
    const selected = group.notes[index]
    const next =
      playing || selected.onset > right || noteEnd(selected) < left
        ? nearest(group.notes, playing || follow ? tick : left)
        : index
    const n = group.notes[next]
    setTrack(i)
    patchChannel({ index: next }, i)
    setHigh(clamp(n.pitch + 7, ROWS - 1, 127))
    if ((!playing || !follow) && (n.onset > right || noteEnd(n) < left)) {
      setOffset(Math.max(0, n.onset - span * 0.2))
      setFollow(false)
    }
    setPreview(undefined)
    setCursor(null)
  }
  function show(i: number, list = notes, seek = true) {
    const n = list[i]
    patchChannel({ index: i })
    if (n.onset < left || noteEnd(n) > right) setOffset(Math.max(0, n.onset - span * 0.26))
    if (y(n.pitch) < TOP || y(n.pitch) > GRID) setHigh(clamp(n.pitch + 7, ROWS - 1, 127))
    if (seek) {
      jump(n.onset / perSecond)
      audition?.(n.pitch)
    }
  }
  function undo(redo = false) {
    const { past, future } = history
    const target = redo ? future.at(-1) : past.at(-1)
    if (!target) return
    const here = { group, index }
    patchChannel(
      redo
        ? { group: target.group, past: [...past, here], future: future.slice(0, -1) }
        : { group: target.group, past: past.slice(0, -1), future: [...future, here] },
    )
    show(target.index, target.group.notes, false)
  }
  function change(patch: Partial<SingingNote>, edge?: 'left' | 'right') {
    const next = editNote(group, index, patch, limit, edge)
    if (patch.pitch !== undefined && next !== group) {
      audition?.(next.notes[index].pitch)
      show(index, next.notes, false)
    }
    commit(next)
  }
  function exportSvp() {
    const blob = new Blob(
      [
        serializeTeto(
          project,
          channels.map((c) => c.group),
        ),
      ],
      { type: 'application/octet-stream' },
    )
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download =
      (title || 'Kasane Teto').replace(/[<>:"/\\|?*]/g, '_') + ' - Teto' + (dirty ? ' 编辑版' : '') + '.svp'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  }
  function focusHead() {
    setFollow(true)
    show(active, notes, false)
    setOffset(Math.max(0, tick - span * 0.22))
  }
  function magnify(factor: number, px?: number) {
    const anchor = px ?? (tick >= left && tick <= right ? x(tick) : width * 0.45)
    const next = clamp(Math.round(zoom * factor), 32, 560)
    setOffset(
      clamp(time(anchor) - ((anchor - KEY) * QUARTER) / next, 0, limit - ((width - KEY) * QUARTER) / next),
    )
    setZoom(next)
  }
  function scrollByPitch(amount: number) {
    setFollow(false)
    setHigh((h) => clamp(h + amount, ROWS - 1, 127))
  }
  function onKeys(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
    const mod = e.ctrlKey || e.metaKey,
      key = e.key.toLowerCase()
    if (mod && (key === 'z' || key === 'y')) undo(key === 'y' || e.shiftKey)
    else if (key === 'arrowleft' || key === 'arrowright')
      show(clamp(index + (key === 'arrowleft' ? -1 : 1), 0, notes.length - 1))
    else if (key === 'arrowup' || key === 'arrowdown')
      change({ pitch: note.pitch + (key === 'arrowup' ? 1 : -1) * (e.shiftKey ? 12 : 1) })
    else if (key === ' ' && toggle && !(e.target instanceof HTMLButtonElement)) toggle()
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  function coords(e: Pointer<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) * width) / rect.width,
      y: ((e.clientY - rect.top) * HEIGHT) / rect.height,
    }
  }
  function paint(d: Drag, px: number, py: number) {
    d.stroke.set(time(px), level(py))
    d.updated = drawLane(d.original.group, lane, d.stroke, limit, d.erase ? Math.ceil(6 / scale) : 0)
    setPreview(d.updated)
  }
  function down(e: Pointer<SVGSVGElement>) {
    if (drag.current) return
    const p = coords(e)
    if (p.x < KEY) {
      if (p.y >= TOP && p.y < GRID) audition?.(row(p.y))
      return
    }
    e.currentTarget.focus({ preventScroll: true })
    const target = (e.target as Element).closest<SVGGElement>('[data-sv-note]')
    const i = target ? Number(target.dataset.svNote) : index
    const n = notes[i]
    const edge = Math.min(6, n.duration * scale * 0.24)
    const type =
      e.button === 1 || e.altKey
        ? 'pan'
        : p.y >= GRID
          ? 'curve'
          : target
            ? p.x < x(n.onset) + edge
              ? 'left'
              : p.x > x(noteEnd(n)) - edge
                ? 'right'
                : 'move'
            : 'seek'
    if (e.button === 2 && type !== 'curve') return
    const d: Drag = {
      id: e.pointerId,
      ...p,
      type,
      original: { group, index: i },
      updated: group,
      pitch: n.pitch,
      moved: false,
      stroke: new Map(),
      erase: erase || e.button === 2,
      start: left,
      high,
    }
    drag.current = d
    e.currentTarget.setPointerCapture(e.pointerId)
    if (type === 'curve') paint(d, p.x, p.y)
    else if (type === 'seek') jump(time(p.x) / perSecond)
    else if (type === 'pan') setFollow(false)
    else {
      patchChannel({ index: i })
      audition?.(n.pitch)
    }
  }
  function move(e: Pointer<SVGSVGElement>) {
    const p = coords(e),
      d = drag.current
    setCursor(p.x >= KEY ? p : null)
    if (!d || e.pointerId !== d.id) return
    if (d.type === 'curve') {
      paint(d, p.x, p.y)
      return
    }
    const dx = p.x - d.x,
      dy = p.y - d.y
    if (!d.moved && Math.hypot(dx, dy) < 3) return
    d.moved = true
    if (d.type === 'seek') jump(time(p.x) / perSecond)
    else if (d.type === 'pan') {
      setOffset(clamp(d.start - dx / scale, 0, limit - span))
      setHigh(clamp(d.high + Math.round(dy / ROW), ROWS - 1, 127))
    } else {
      const { group: base, index: i } = d.original,
        n = base.notes[i]
      const dt = dx / scale
      d.updated =
        d.type === 'move'
          ? editNote(
              base,
              i,
              {
                onset: Math.abs(dx) < 3 ? n.onset : snapped(n.onset + dt),
                pitch: n.pitch - Math.round(dy / ROW),
              },
              limit,
            )
          : editNote(
              base,
              i,
              d.type === 'left'
                ? { onset: snapped(n.onset + dt) }
                : { duration: snapped(noteEnd(n) + dt) - n.onset },
              limit,
              d.type,
            )
      if (d.updated.notes[i].pitch !== d.pitch) {
        d.pitch = d.updated.notes[i].pitch
        audition?.(d.pitch)
      }
      setPreview(d.updated)
    }
  }
  function release(e: Pointer<SVGSVGElement>, cancel = false) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    setPreview(undefined)
    if (cancel) return
    if (d.type === 'curve' || d.moved) commit(d.updated, d.original.index)
    else if (['left', 'right', 'move'].includes(d.type))
      jump(d.original.group.notes[d.original.index].onset / perSecond)
  }
  function overview(e: Pointer<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    setFollow(false)
    setOffset(clamp(((e.clientX - rect.left) / rect.width) * limit - span / 2, 0, limit - span))
  }
  function wheel(e: React.WheelEvent<SVGSVGElement>) {
    if (e.ctrlKey || e.metaKey)
      magnify(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - e.currentTarget.getBoundingClientRect().left)
    else if (e.shiftKey || e.deltaX) {
      setFollow(false)
      setOffset(clamp(left + (e.deltaX || e.deltaY) / scale, 0, limit - span))
    } else if (e.currentTarget === document.activeElement) scrollByPitch(-Math.sign(e.deltaY) * 2)
  }
  useEffect(() => {
    const svg = drawing.current!
    const prevent = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.deltaX || e.shiftKey || svg === document.activeElement)
        e.preventDefault()
    }
    svg.addEventListener('wheel', prevent, { passive: false })
    return () => svg.removeEventListener('wheel', prevent)
  }, [])
  function line(points: number[], a: number, b: number, base: number, py: (n: number) => number) {
    let path = 'M' + x(a).toFixed(1) + ' ' + py(valueAt(points, a, base)).toFixed(1)
    for (let i = pointIndex(points, a); i < points.length && points[i] < b; i += 2)
      path += 'L' + x(points[i]).toFixed(1) + ' ' + py(points[i + 1]).toFixed(1)
    return path + 'L' + x(b).toFixed(1) + ' ' + py(valueAt(points, b, base)).toFixed(1)
  }
  const curve = line(points, left, right, param.base, cy)
  const firstPoint = pointIndex(points, left)
  const splits = zoom >= 88 ? 4 : 2
  const marks = Array.from(
    { length: Math.ceil((span / QUARTER) * splits) + 1 },
    (_, i) => (Math.ceil((left / QUARTER) * splits) + i) / splits,
  )
  const ticks = Array.from({ length: ROWS }, (_, i) => high - i)
  const legend = [param.max, (param.max + param.min) / 2, param.min]
  const px = cursor?.x ?? 0,
    py = cursor?.y ?? 0
  const isCurve = cursor && py >= GRID
  const laneLabel = isCurve ? level(py) : valueAt(points, note.onset, param.base)
  const status = dirty
    ? (saved ? '本地草稿已保存' : '当前草稿未保存，请下载') + ' · 试听未更新，请用 Synthesizer V 重新渲染'
    : rendered === false
      ? '工程尚未渲染'
      : rendered
        ? '试听使用已渲染的人声'
        : '编辑后需在 Synthesizer V 中重新渲染'
  return (
    <section className="tv" aria-label="Teto 人声编辑器" onKeyDown={onKeys}>
      <div className="tv-bar">
        <div className="tv-id">
          <AudioLines size={17} />
          <strong>{db.name}</strong>
          <span>v{db.version}</span>
        </div>
        <span>
          {bpm.toFixed(1)} BPM　{meter.numerator}/{meter.denominator}
        </span>
        <div className="tv-tools">
          {toggle && (
            <button type="button" title={playing ? '暂停试听' : '播放试听'} onClick={toggle}>
              {playing ? <Pause size={15} /> : <Play size={15} />}
            </button>
          )}
          <button
            title="跟随播放位置"
            aria-pressed={follow}
            onClick={() => (follow ? setFollow(false) : focusHead())}
          >
            <Crosshair size={16} />
          </button>
          <i />
          <button title="撤销 Ctrl+Z" disabled={!history.past.length} onClick={() => undo()}>
            <Undo2 size={15} />
          </button>
          <button title="重做 Ctrl+Y" disabled={!history.future.length} onClick={() => undo(true)}>
            <Redo2 size={15} />
          </button>
          <button
            title={multi ? '恢复当前声部（可撤销）' : '恢复源工程（可撤销）'}
            disabled={group === original}
            onClick={() => commit(original)}
          >
            <RotateCcw size={14} />
          </button>
          <i />
          <select aria-label="人声网格吸附" value={snap} onChange={(e) => setSnap(Number(e.target.value))}>
            <option value={0}>自由</option>
            {[4, 8, 16, 32, 64].map((d) => (
              <option value={d} key={d}>
                1/{d}
              </option>
            ))}
          </select>
          <button title="缩小时间轴" disabled={zoom <= 32} onClick={() => magnify(1 / 1.3)}>
            <ZoomOut size={16} />
          </button>
          <button title="放大时间轴" disabled={zoom >= 560} onClick={() => magnify(1.3)}>
            <ZoomIn size={16} />
          </button>
        </div>
        <button className="tv-download" onClick={exportSvp}>
          <Download size={14} />
          {dirty ? '导出草稿' : '导出工程'} .svp
        </button>
      </div>

      {multi && (
        <div className="tv-voices" role="group" aria-label="切换编辑声部">
          {project.tracks.map((t, i) => (
            <button
              type="button"
              key={i}
              aria-pressed={track === i}
              onClick={() => switchTrack(i)}
              title={t.name}
            >
              <span>{String(i + 1).padStart(2, '0')}</span>
              {i === 0 ? '主唱' : i === 1 ? '低八度叠唱' : t.name || '叠唱'}
              <span>{t.mainGroup.notes.length} 音符</span>
              {channels[i].group !== t.mainGroup && <b aria-label="已编辑">●</b>}
            </button>
          ))}
          <span>{rendered === false ? '合唱尚未渲染' : '试听为已渲染的合唱'} · 导出包含全部声部</span>
        </div>
      )}
      <div className="tv-body">
        <div ref={panel} className="tv-pane">
          <div className="tv-map">
            <div>
              <button title="向高音区滚动" onClick={() => scrollByPitch(3)}>
                <ChevronUp size={15} />
              </button>
              <button title="向低音区滚动" onClick={() => scrollByPitch(-3)}>
                <ChevronDown size={15} />
              </button>
            </div>
            <svg
              viewBox="0 0 1000 28"
              preserveAspectRatio="none"
              role="slider"
              aria-label="平移人声视窗"
              tabIndex={0}
              aria-valuenow={Math.round(left / perSecond)}
              aria-valuemin={0}
              aria-valuemax={Math.round(Math.max(0, limit - span) / perSecond)}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                overview(e)
              }}
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) overview(e)
              }}
              onKeyDown={(e) => {
                if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
                  e.preventDefault()
                  e.stopPropagation()
                  setFollow(false)
                  setOffset(clamp(left + span * (e.key === 'ArrowLeft' ? -0.5 : 0.5), 0, limit - span))
                }
              }}
            >
              <title>拖动概览，平移钢琴卷帘</title>
              <path d={mini} stroke="#ae7682" strokeWidth="2" fill="none" />
              <rect
                x={(1000 * left) / limit}
                y={1}
                width={(1000 * Math.min(span, limit)) / limit}
                height={26}
                rx={2}
                fill="#ffb7c033"
                stroke="#ffb5c6"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={'M' + (1000 * tick) / limit + ' 0v28'}
                stroke="var(--tv-play)"
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          </div>
          <svg
            className="tv-roll"
            ref={drawing}
            width="100%"
            height={HEIGHT}
            tabIndex={0}
            role="group"
            aria-label="歌声钢琴卷帘与参数曲线"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={(e) => release(e)}
            onPointerCancel={(e) => release(e, true)}
            onPointerLeave={() => setCursor(null)}
            onLostPointerCapture={(e) => release(e, true)}
            onDoubleClick={(e) => {
              if (document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-sv-note]')) {
                lyric.current?.focus()
                lyric.current?.select()
              }
            }}
            onWheel={wheel}
          >
            <defs>
              <clipPath id={clip}>
                <rect x={KEY} y={TOP} width={width - KEY} height={GRID - TOP} />
              </clipPath>
              <linearGradient id={clip + '-tint'} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#ff879d" stopOpacity=".24" />
                <stop offset="100%" stopColor="#ff879d" stopOpacity=".02" />
              </linearGradient>
            </defs>
            <rect width={width} height={HEIGHT} fill="#161c20" />
            <rect width={width} height={TOP} fill="#252d33" />
            <text x={KEY / 2} y={17} fill="#bbc5ca" textAnchor="middle">
              {fmt(left / perSecond)}
            </text>
            {ticks.map((m) => {
              const black = noteName(m).includes('♯'),
                top = y(m) - ROW / 2
              return (
                <g key={m}>
                  <rect
                    x={KEY}
                    y={top}
                    width={width - KEY}
                    height={ROW - 1}
                    fill={black ? '#1a2026' : '#212930'}
                  />
                  <rect
                    y={top}
                    width={KEY - 1}
                    height={ROW - 1}
                    fill={
                      inNote && notes[active].pitch === m
                        ? 'var(--tv-play)'
                        : note.pitch === m
                          ? '#ffa3b4'
                          : black
                            ? '#313942'
                            : '#bec9cd'
                    }
                  />
                  <text
                    x={KEY - 8}
                    y={y(m) + 3.6}
                    textAnchor="end"
                    fill={
                      black && note.pitch !== m && (!inNote || notes[active].pitch !== m)
                        ? '#c2ccd3'
                        : '#1c252b'
                    }
                    fontWeight={m % 12 ? '400' : '700'}
                  >
                    {noteName(m)}
                  </text>
                  {!(m % 12) && <path d={'M' + KEY + ' ' + (top + ROW - 1) + 'H' + width} stroke="#42515d" />}
                </g>
              )
            })}
            {marks.map((beat) => {
              const pos = x(beat * QUARTER),
                bar = beat % step === 0,
                strong = Number.isInteger(beat)
              return (
                <g key={beat}>
                  <line
                    x1={pos}
                    x2={pos}
                    y1={bar ? 1 : strong ? TOP - 6 : TOP}
                    y2={HEIGHT}
                    stroke={bar ? '#53616a' : strong ? '#38434c' : '#2b343c'}
                  />
                  {strong && (bar || zoom >= 68) && (
                    <text x={pos + 6} y={17} fill={bar ? '#eef4f3' : '#8899a5'}>
                      {bar ? beat / step + 1 : Math.floor(beat / step + 1) + '.' + ((beat % step) + 1)}
                    </text>
                  )}
                </g>
              )
            })}
            <rect x={KEY} y="0" height={TOP} width={width - KEY} fill="transparent" cursor="pointer" />
            <g clipPath={'url(#' + clip + ')'}>
              <rect
                x={x(note.onset)}
                y={TOP}
                width={note.duration * scale}
                height={GRID - TOP}
                fill="#fc879113"
              />
              {visible.map(({ n, i }) => {
                const w = n.duration * scale,
                  pos = x(n.onset),
                  top = y(n.pitch) - ROW / 2 + 1
                const selected = i === index,
                  sounding = i === active && inNote
                const edge = Math.min(6, w * 0.24)
                const label = n.lyrics || n.phonemes || '·'
                return (
                  <g
                    key={i}
                    data-sv-note={i}
                    aria-label={'音符 ' + (i + 1) + ' ' + noteName(n.pitch) + ' ' + label}
                    style={{ cursor: 'move' }}
                  >
                    <title>
                      {'#' +
                        (i + 1) +
                        '  ' +
                        noteName(n.pitch) +
                        '  ' +
                        label +
                        '  ' +
                        (n.phonemes || '自动音素') +
                        '  ' +
                        (n.onset / perSecond).toFixed(3) +
                        ' s'}
                    </title>
                    <rect
                      x={pos + 0.65}
                      y={top}
                      rx={2.5}
                      width={Math.max(2, w - 1.3)}
                      height={ROW - 2}
                      fill={sounding ? '#79f1ce' : selected ? '#ffc0c9' : '#d66a84'}
                      stroke={selected ? '#fff0ef' : '#f98ca1'}
                      strokeWidth={selected ? 1.8 : 0.65}
                    />
                    {n.phonemes && w > n.phonemes.length * 7 + 7 && (
                      <text x={pos + 3} y={top - 4} fontSize={10} fill="#ffd3db" pointerEvents="none">
                        {n.phonemes}
                      </text>
                    )}
                    <rect x={pos} y={top} width={edge} height={ROW} fill="transparent" cursor="ew-resize" />
                    <rect
                      x={pos + w - edge}
                      y={top}
                      width={edge}
                      height={ROW}
                      fill="transparent"
                      cursor="ew-resize"
                    />
                  </g>
                )
              })}
              {visible.map(({ n, i }) => {
                const f = (v: number) => y(n.pitch + (v + n.detune) / 100)
                const next = notes[i + 1]
                const t = noteEnd(n)
                const pts = parameters.pitchDelta.points
                const touch = next && next.onset - t < QUARTER / 16
                const edge = touch ? Math.min(n.duration * 0.18, QUARTER * 0.07) : 0
                const end = t - edge
                let path = line(pts, n.onset, end, 0, f)
                if (touch) {
                  const startY = f(valueAt(pts, end, 0)),
                    endY = y(next.pitch + (next.detune + valueAt(pts, next.onset, 0)) / 100)
                  path +=
                    'C' +
                    x(t) +
                    ' ' +
                    startY +
                    ' ' +
                    x(t - edge / 3) +
                    ' ' +
                    endY +
                    ' ' +
                    x(next.onset) +
                    ' ' +
                    endY
                }
                return (
                  <path
                    key={i}
                    d={path}
                    stroke="#ffdf9b"
                    opacity=".8"
                    strokeWidth="1.45"
                    fill="none"
                    pointerEvents="none"
                  />
                )
              })}
              {visible.map(({ n, i }) => {
                const w = n.duration * scale
                if (w <= 11) return null
                const letters = Array.from(n.lyrics || n.phonemes || '·')
                  .slice(0, Math.max(1, Math.floor((w - 3) / 12)))
                  .join('')
                return (
                  <text
                    key={i}
                    x={x(n.onset) + w / 2}
                    y={y(n.pitch) + 4}
                    textAnchor="middle"
                    fontSize={12}
                    fontWeight="600"
                    fill="#24161a"
                    pointerEvents="none"
                  >
                    {letters}
                  </text>
                )
              })}
            </g>
            <path d={'M0 ' + GRID + 'H' + width} stroke="#53616a" strokeWidth={1.5} />
            {legend.map((n) => (
              <g key={n}>
                <line x1={KEY} x2={width} y1={cy(n)} y2={cy(n)} stroke="#424e57" strokeDasharray="3 3" />
                <text x={KEY - 9} y={cy(n) + 4} textAnchor="end" fill="#9eabb3">
                  {n > 0 ? '+' : ''}
                  {n}
                </text>
              </g>
            ))}
            <path d={curve + 'L' + width + ' ' + HEIGHT + 'H' + KEY + 'Z'} fill={'url(#' + clip + '-tint)'} />
            <path d={curve} stroke="#fd8ea5" strokeWidth={1.5} fill="none" />
            {Array.from({ length: (pointIndex(points, right) - firstPoint) / 2 }, (_, i) => {
              const j = firstPoint + i * 2
              return <circle key={j} cx={x(points[j])} cy={cy(points[j + 1])} r={2.15} fill="#ffb3c3" />
            })}
            <rect
              x={KEY}
              y={GRID}
              width={width - KEY}
              height={HEIGHT - GRID}
              fill="transparent"
              cursor={erase ? 'cell' : 'crosshair'}
            />
            {cursor && (
              <g pointerEvents="none">
                <path d={'M' + px + ' 0V' + HEIGHT} stroke="#c1cdd45e" strokeDasharray="3 3" />
                {isCurve && (
                  <circle cx={px} cy={cy(level(py))} r={erase ? 6 : 3.5} fill="#23171a" stroke="#ffc5ce" />
                )}
              </g>
            )}
            {tick >= left && tick <= right && (
              <g pointerEvents="none">
                <path d={'M' + x(tick) + ' 0V' + HEIGHT} stroke="var(--tv-play)" strokeWidth={1.5} />
                <path d={'M' + (x(tick) - 5) + ' 0h10v6l-5 5-5-5Z'} fill="var(--tv-play)" />
              </g>
            )}
          </svg>
        </div>

        <div className="tv-info">
          <div className="tv-attrs">
            <div className="tv-switch">
              <strong>音符属性</strong>
              <button title="上一个音符" disabled={!index} onClick={() => show(index - 1)}>
                <ChevronLeft size={15} />
              </button>
              <span>
                {index + 1} / {notes.length}
              </span>
              <button
                title="下一个音符"
                disabled={index === notes.length - 1}
                onClick={() => show(index + 1)}
              >
                <ChevronRight size={15} />
              </button>
            </div>
            <div className="tv-fields" key={track + ':' + index}>
              <Field
                label="歌词"
                inputRef={lyric}
                text
                value={note.lyrics}
                commit={(lyrics) => change({ lyrics })}
              />
              <Field
                label="音素"
                text
                hint="自动"
                value={note.phonemes}
                commit={(phonemes) => change({ phonemes })}
              />
              <Field
                label={'音高 · ' + noteName(note.pitch)}
                min={0}
                max={127}
                value={note.pitch}
                commit={(v) => change({ pitch: +v })}
              />
              <Field
                label="微调 · 音分"
                min={-100}
                max={100}
                value={note.detune}
                commit={(v) => change({ detune: +v })}
              />
              <Field
                label="起点 · 秒"
                step={0.001}
                min={0}
                value={(note.onset / perSecond).toFixed(3)}
                commit={(v) => change({ onset: +v * perSecond }, 'left')}
              />
              <Field
                label="时长 · 秒"
                step={0.001}
                min={0}
                value={(note.duration / perSecond).toFixed(3)}
                commit={(v) => change({ duration: +v * perSecond }, 'right')}
              />
            </div>
            <label className="tv-instant">
              <input
                type="checkbox"
                checked={note.instantMode}
                onChange={(e) => change({ instantMode: e.target.checked })}
              />
              即时音高模式
            </label>
            <div className="tv-hints">
              双击音符改词，拖动两端改时值。
              <br />
              相邻音符共用边界，↑ ↓ 移调。
            </div>
          </div>
          <div className="tv-params">
            <div>
              <select aria-label="人声参数" value={lane} onChange={(e) => setLane(e.target.value as Lane)}>
                {(Object.keys(lanes) as Lane[]).map((k) => (
                  <option key={k} value={k}>
                    {lanes[k].name}
                    {lanes[k].unit ? ' · ' + lanes[k].unit : ''}
                  </option>
                ))}
              </select>
              <button title="绘制参数" aria-pressed={!erase} onClick={() => setErase(false)}>
                <Pencil size={14} />
              </button>
              <button title="擦除参数" aria-pressed={erase} onClick={() => setErase(true)}>
                <Eraser size={14} />
              </button>
            </div>
            <div>
              <span>{isCurve ? '光标' : '音符起点'}</span>
              <b>
                {laneLabel.toFixed(2)} {param.unit}
              </b>
            </div>
            <div>
              <span>{points.length / 2} 个控制点</span>
              <button
                className="tv-clear"
                disabled={parameters[lane] === original.parameters[lane]}
                onClick={() =>
                  commit({ ...group, parameters: { ...group.parameters, [lane]: original.parameters[lane] } })
                }
              >
                还原曲线
              </button>
            </div>
          </div>
        </div>
      </div>
      <div className="tv-footer">
        <span className={dirty ? 'tv-changed' : ''} role="status">
          {status}
        </span>
        <details>
          <summary>操作与曲线说明</summary>
          <p>
            标尺定位播放，顶部概览平移。聚焦卷帘后滚轮上下移动，Shift 加滚轮横移，Ctrl 加滚轮缩放。按住 Alt
            拖动也能平移。左右键选择相邻音符。{audition ? '点击琴键时用参考音试听音高。' : ''}
          </p>
          <p>
            金线根据音符、微调和音高偏差绘制，连音过渡为示意。下方参数按工程控制点连线，拖动绘制，右键擦除。实际音高和曲线插值以
            Synthesizer V 渲染为准。
          </p>
        </details>
      </div>
    </section>
  )
}
