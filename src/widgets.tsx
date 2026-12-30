import { useState, type CSSProperties, type ReactNode } from 'react'
import {
  ChevronDown,
  Disc3,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Repeat2,
  Music2,
  AudioLines,
} from 'lucide-react'
import type { Entry } from './types'
import { fmt, pagesMode } from './types'
import { usePlayer, useClock } from './player'
import { demo, original } from './demo'
export const cn = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ')
export function Cover({ song }: { song: Entry }) {
  const [broken, setBroken] = useState('')
  const url = pagesMode && song.id === demo.id ? './twilight.png' : song.coverUrl
  const hue = Array.from(song.id).reduce((n, c) => n * 1.7 + c.charCodeAt(0), 42) % 360
  return (
    <span className="cover" style={{ '--h': hue } as CSSProperties}>
      {url && broken !== url ? (
        <img
          referrerPolicy="no-referrer"
          loading="lazy"
          alt=""
          src={url + (url.startsWith('https:') ? '?param=120y120' : '')}
          onError={() => setBroken(url)}
        />
      ) : (
        <Disc3 size={23} />
      )}
    </span>
  )
}
export function Genre({ name }: { name: string }) {
  const i = [
    /Future|电子|电音/,
    /日系流行|流行/,
    /R&B|Hip-Hop/,
    /合成歌声/,
    /Jersey|摇滚/,
    /待分类/,
  ].findIndex((x) => x.test(name))
  return <span className={'genre g' + i}>{name}</span>
}
export function Select({
  value,
  options,
  onChange,
  children,
  title,
}: {
  value: string
  options: (string | [string, string])[]
  onChange: (x: string) => void
  children?: ReactNode
  title: string
}) {
  return (
    <label className="select">
      {children || value}
      <ChevronDown size={14} />
      <select aria-label={title} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) =>
          Array.isArray(o) ? (
            <option key={o[0]} value={o[0]}>
              {o[1]}
            </option>
          ) : (
            <option key={o}>{o}</option>
          ),
        )}
      </select>
    </label>
  )
}
export function ToggleIcon({ on, size = 17 }: { on: boolean; size?: number }) {
  return on ? (
    <Pause size={size} fill="currentColor" />
  ) : (
    <Play size={size} fill="currentColor" style={{ marginLeft: 2 }} />
  )
}
export function Hero({ open }: { open: () => void }) {
  const p = usePlayer()
  const active = p.is(demo) && p.playing
  return (
    <article className="hero">
      <div className="eyebrow">
        <AudioLines size={18} /> 原创赏析示例
      </div>
      <h1>{demo.title}</h1>
      <div className="hero-info">
        电子流行 <b /> 128 BPM <b /> A 大调 <b /> 5 音轨
      </div>
      <div className="row">
        <button
          className="btn light"
          onClick={() => {
            p.load(demo, original)
            p.toggle()
          }}
        >
          <ToggleIcon on={active} size={16} />
          {active ? '暂停演奏' : '播放演奏'}
        </button>
        <button className="btn glass" onClick={open}>
          <Music2 size={17} />
          查看乐谱与赏析
        </button>
      </div>
    </article>
  )
}
function TimeSlider() {
  const t = useClock(),
    p = usePlayer()
  return (
    <div className="timeline">
      <span>{fmt(t)}</span>
      <input
        type="range"
        aria-label="播放进度"
        min="0"
        max={p.score.duration}
        step=".01"
        value={t}
        style={{ '--fill': (t / p.score.duration) * 100 + '%' } as CSSProperties}
        onChange={(e) => p.seek(+e.target.value)}
      />
      <span>{fmt(p.score.duration)}</span>
    </div>
  )
}
export function Dock({ open, step }: { open: () => void; step: (n: number) => void }) {
  const p = usePlayer()
  const [previous, setPrevious] = useState(0.72)
  return (
    <footer>
      <button className="track-card" onClick={open}>
        <Cover song={p.song} />
        <span className="clip">
          <strong>{p.song.title}</strong>
          <small>
            {p.song.artist} {p.is(demo) ? '· 原创示例' : ''}
          </small>
        </span>
      </button>
      <div className="transport">
        <div className="row">
          <button
            className={cn('icon loop', p.loop && 'on')}
            title={p.loop ? '关闭单曲循环' : '开启单曲循环'}
            aria-pressed={p.loop}
            onClick={() => p.toggleLoop()}
          >
            <Repeat2 size={18} />
          </button>
          <button className="icon" title="上一首乐谱" onClick={() => step(-1)}>
            <SkipBack size={19} fill="currentColor" />
          </button>
          <button className="play" aria-label={p.playing ? '暂停' : '播放'} onClick={() => p.toggle()}>
            <ToggleIcon on={p.playing} size={18} />
          </button>
          <button className="icon" title="下一首乐谱" onClick={() => step(1)}>
            <SkipForward size={19} fill="currentColor" />
          </button>
          <Select
            title="播放速度"
            options={['0.5', '0.75', '1', '1.25', '1.5']}
            value={String(p.speed)}
            onChange={(v) => p.rate(+v)}
          >
            {p.speed}×
          </Select>
        </div>
        <TimeSlider />
      </div>
      <div className="volume row">
        <button
          className="icon"
          title={p.volume ? '静音' : '取消静音'}
          onClick={() => {
            if (p.volume) setPrevious(p.volume)
            p.setVolume(p.volume ? 0 : previous)
          }}
        >
          {p.volume ? <Volume2 size={19} /> : <VolumeX size={19} />}
        </button>
        <input
          aria-label="音量"
          type="range"
          min="0"
          max="1"
          step=".01"
          value={p.volume}
          style={{ '--fill': p.volume * 100 + '%' } as CSSProperties}
          onChange={(e) => p.setVolume(+e.target.value)}
        />
        <button className="score-link row" onClick={open}>
          <AudioLines size={18} />
          多轨乐谱
        </button>
      </div>
      {p.error && (
        <span role="alert" className="toast">
          {p.error}
        </span>
      )}
    </footer>
  )
}
