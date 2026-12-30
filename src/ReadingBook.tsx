import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Download,
  Headphones,
  ListMusic,
  NotebookPen,
  Printer,
  Search,
  X,
} from 'lucide-react'
import { GuideReader } from './Guides'
import { glossaryFor, genreLesson } from './musicology'
import { paths } from './readingPaths'
import type { Classification } from './musicology'
import type { Guide } from './types'
import { player } from './player'
import './guides.css'
import './reading-book.css'

type Card = {
  number: number
  title: string
  artist: string
  album?: string
  guide: Guide
  style: Classification
}
type RecordItem = { done?: boolean; note?: string }
type Journal = Record<string, RecordItem>
const cards: Card[] = JSON.parse(document.getElementById('reading-data')!.textContent!)
const topics = [...new Set(cards.map((s) => s.guide.topic))]
const genres = [...new Set(cards.flatMap((s) => s.style.tags))]
const pad = (n: number) => String(n).padStart(2, '0')
const storageKey = 'sounddecode.reading.v1'
const normal = (str: string) => str.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
const texts = new Map(
  cards.map(({ guide: g, number, title, artist, album, style }) => [
    g.id,
    normal(
      [
        pad(number),
        title,
        artist,
        album,
        ...style.tags,
        g.topic,
        g.focus,
        g.fact,
        g.insight,
        g.listen,
        g.tryIt,
      ].join(' '),
    ),
  ]),
)
function readJournal(): Journal {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
    if (!data || typeof data !== 'object') return {}
    return Object.fromEntries(
      cards.map(({ guide: { id } }) => [
        id,
        { done: data[id]?.done === true, note: typeof data[id]?.note === 'string' ? data[id].note : '' },
      ]),
    )
  } catch {
    return {}
  }
}
function exportNotes(journal: Journal) {
  const lines = ['# SoundDecode 听辨笔记', '']
  for (const card of cards) {
    const entry = journal[card.guide.id]
    if (!entry?.note?.trim() && !entry?.done) continue
    lines.push(
      '## ' + pad(card.number) + ' ' + card.title + ' · ' + card.artist,
      '',
      entry.done ? '已读' : '学习中',
      '',
      card.guide.focus,
      '',
      entry.note?.trim() ?? '',
      '',
    )
  }
  const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'SoundDecode-听辨笔记.md'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
function App() {
  const [key, setKey] = useState(location.hash.slice(1))
  const [search, setSearch] = useState('')
  const [topic, setTopic] = useState('')
  const [route, setRoute] = useState('')
  const path = paths.find((p) => p.label === route)
  const [genre, setGenre] = useState('')
  const [mode, setMode] = useState('全部')
  const [journal, setJournal] = useState(readJournal)
  const [failed, setFailed] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const main = useRef<HTMLElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const note = useRef<HTMLTextAreaElement>(null)
  const read = cards.filter((item) => journal[item.guide.id]?.done).length
  const list = useMemo(
    () =>
      (path ? path.steps.map(([number]) => cards[number - 1]).filter(Boolean) : cards).filter(
        ({ guide, style }) => {
          const progress = journal[guide.id]
          if (mode === '未读' && progress?.done) return false
          if (mode === '已读' && !progress?.done) return false
          if (mode === '有笔记' && !progress?.note?.trim()) return false
          return (
            (!genre || style.tags.includes(genre)) &&
            (!topic || guide.topic === topic) &&
            (!search.trim() ||
              texts.get(guide.id)!.includes(normal(search)) ||
              normal(progress?.note ?? '').includes(normal(search)))
          )
        },
      ),
    [search, topic, genre, mode, journal, path],
  )
  const pos = Math.max(
    0,
    list.findIndex((item) => item.guide.id === key),
  )
  const current = list[pos]
  const step = path?.steps.findIndex(([n]) => n === current?.number) ?? -1
  const primer = current && genreLesson(genre || current.style.genre)
  const id = current?.guide.id
  const active = journal[id] || {}
  const pick = (card?: Card) => {
    if (!card) return
    setKey(card.guide.id)
    setDrawer(false)
    if (location.hash !== '#' + card.guide.id) location.hash = card.guide.id
    main.current?.scrollTo(0, 0)
  }
  const clear = () => {
    setRoute('')
    setTopic('')
    setGenre('')
    setSearch('')
    setMode('全部')
  }
  const edit = (patch: RecordItem) => {
    const next = { ...journal, [id]: { ...active, ...patch } }
    setJournal(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  useEffect(() => {
    if (player.previewKey) player.pause()
    main.current?.scrollTo(0, 0)
    document.querySelector('.toc .active')?.scrollIntoView({ block: 'nearest' })
  }, [id, drawer])
  useEffect(() => {
    const onHash = () => setKey(location.hash.slice(1))
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawer(false)
      if (
        event.altKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLSelectElement ||
        event.target instanceof HTMLTextAreaElement
      )
        return
      if (event.key === 'ArrowRight') pick(list[pos + 1])
      if (event.key === 'ArrowLeft') pick(list[pos - 1])
      if (event.key === '/') {
        event.preventDefault()
        if (matchMedia('(max-width: 820px)').matches) setDrawer(true)
        requestAnimationFrame(() => searchInput.current?.focus())
      }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('hashchange', onHash)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('hashchange', onHash)
    }
  })
  const g = current?.guide
  const words = g ? glossaryFor([g.focus, g.fact, g.insight, g.listen, g.tryIt].join(' ')) : []
  return (
    <div className="book">
      {drawer && <button className="scrim" aria-label="关闭目录" onClick={() => setDrawer(false)} />}
      <aside className={drawer ? 'visible' : ''}>
        <div className="brand row">
          <Headphones size={19} />
          SoundDecode <span>赏析手册</span>
          <button aria-label="收起目录" className="mobile" onClick={() => setDrawer(false)}>
            <X size={19} />
          </button>
        </div>
        <div className="counts row">
          <div>
            已读{' '}
            <strong>
              {read} / {cards.length}
            </strong>
          </div>
          <progress max={cards.length} value={read} />
        </div>
        <label className="find row">
          <Search size={16} />
          <input
            ref={searchInput}
            type="search"
            placeholder="搜歌曲、艺人、术语或笔记"
            value={search}
            aria-label="搜索"
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <div className="picker route row">
          <select
            aria-label="学习路线"
            value={route}
            onChange={(event) => {
              const name = event.target.value
              clear()
              setRoute(name)
              const target = paths.find((p) => p.label === name)
              if (target) pick(cards[target.steps[0][0] - 1])
            }}
          >
            <option value="">学习路线 · 自由浏览</option>
            {paths.map((p) => (
              <option key={p.label} value={p.label}>
                {p.label} · {p.steps.length} 首
              </option>
            ))}
          </select>
        </div>
        <div className="picker row">
          <select aria-label="主题" value={topic} onChange={(e) => setTopic(e.target.value)}>
            <option value="">全部主题</option>
            {topics.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <select aria-label="曲风" value={genre} onChange={(e) => setGenre(e.target.value)}>
            <option value="">全部曲风</option>
            {genres.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </div>
        <div className="statuses row">
          {['全部', '未读', '已读', '有笔记'].map((m) => (
            <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
              {m}
            </button>
          ))}
        </div>
        <div className="results row">
          <span>{list.length} 首</span>
          <button onClick={clear}>清除筛选</button>
        </div>
        <nav className="toc" aria-label="曲目目录">
          {list.map((card) => (
            <button
              key={card.guide.id}
              className={card === current ? 'active' : ''}
              aria-current={card === current ? 'page' : undefined}
              onClick={() => pick(card)}
            >
              <small>{pad(card.number)}</small>
              <span>
                <b>{card.title}</b>
                <em>{card.artist}</em>
              </span>
              {journal[card.guide.id]?.done ? (
                <CircleCheck size={16} />
              ) : journal[card.guide.id]?.note?.trim() ? (
                <NotebookPen size={15} />
              ) : null}
            </button>
          ))}
          {!list.length && <p className="empty">没有符合条件的歌曲</p>}
        </nav>
        <button
          className="download row"
          onClick={() => exportNotes(journal)}
          disabled={!read && !Object.values(journal).some((s) => s.note?.trim())}
        >
          <Download size={16} />
          导出我的笔记
        </button>
      </aside>
      <div className="reader">
        <header className="row">
          <button className="mobile" onClick={() => setDrawer(true)}>
            <ListMusic size={18} />
            目录
          </button>
          <button aria-label="上一篇" disabled={!pos} onClick={() => pick(list[pos - 1])}>
            <ChevronLeft size={20} />
          </button>
          <small>
            {current ? pos + 1 : 0} / {list.length}
          </small>
          <button aria-label="下一篇" disabled={pos + 1 >= list.length} onClick={() => pick(list[pos + 1])}>
            <ChevronRight size={20} />
          </button>
          <div className="spacer" />
          <button aria-label="打印本篇" title="打印本篇" disabled={!current} onClick={() => window.print()}>
            <Printer size={17} />
          </button>
          <button
            className="notelink"
            aria-label="写笔记"
            disabled={!current}
            onClick={() => note.current?.focus()}
          >
            <NotebookPen size={17} />
            笔记
          </button>
          <button
            className="mark"
            disabled={!current}
            aria-pressed={!!active.done}
            onClick={() => edit({ done: !active.done })}
          >
            <CircleCheck size={16} />
            {active.done ? '已读' : '标为已读'}
          </button>
        </header>
        <main ref={main}>
          {!current ? (
            <div className="empty">
              <BookOpen size={28} />
              <h2>没有符合条件的歌曲</h2>
              <button onClick={clear}>显示全部曲目</button>
            </div>
          ) : (
            <article className="study">
              <div className="track-title">
                <h1>{current.title}</h1>
                <p>
                  {current.artist}
                  {current.album && current.album !== current.title && '　·　' + current.album}
                </p>
                <div className="taglist row">
                  {current.style.tags.map((t) => (
                    <button key={t} onClick={() => setGenre(genre === t ? '' : t)} aria-pressed={t === genre}>
                      {t}
                    </button>
                  ))}
                </div>
              </div>
              {path && step >= 0 && (
                <div className="route-tip">
                  <strong>
                    {path.label} · 第 {step + 1} / {path.steps.length} 步
                  </strong>
                  <p>{path.steps[step][1]}</p>
                </div>
              )}
              <GuideReader guide={g} number={current.number} hasScore={false} readingOnly />
              {primer && (
                <details className="primer">
                  <summary>{primer.name} · 怎样辨认这种声音</summary>
                  <p>{primer.body}</p>
                  <p>{primer.listen}</p>
                </details>
              )}
              <section className="book-note">
                <h3 className="row">
                  <NotebookPen size={17} />
                  我的听辨笔记
                </h3>
                <textarea
                  key={id}
                  ref={note}
                  aria-label="我的听辨笔记"
                  value={active.note ?? ''}
                  onChange={(e) => edit({ note: e.target.value })}
                  placeholder="哪一层声音改变了你的感受？下次想在自己的作品里试什么？"
                />
                <small>
                  {failed
                    ? '浏览器未允许本地保存，请在关闭前导出笔记。'
                    : '笔记和已读进度仅保存在当前浏览器中，可从目录导出。'}
                </small>
                <p className="print-note">{active.note}</p>
              </section>
              <div className="reference">
                <h3>曲风线索 · {current.style.confidence}置信度</h3>
                {current.style.evidence.length ? (
                  current.style.evidence.map((item) => <p key={item}>{item}</p>)
                ) : (
                  <p>根据个人歌单分类暂定，待对照录音。</p>
                )}
                {words.length > 0 && (
                  <>
                    <h3>本篇小词典</h3>
                    <dl>
                      {words.map((w) => (
                        <div key={w.term}>
                          <dt>{w.term}</dt>
                          <dd>{w.definition}</dd>
                        </div>
                      ))}
                    </dl>
                  </>
                )}
              </div>
              <footer>
                本册按公开文字资料和歌单信息编写。所有对照试听均取自原创器乐曲《落日航线》。曲风供学习检索，具体编曲和演唱细节需对照原曲核实。
              </footer>
              {list[pos + 1] && (
                <button className="next row" onClick={() => pick(list[pos + 1])}>
                  下一篇 · {list[pos + 1].title}
                  <ChevronRight size={16} />
                </button>
              )}
            </article>
          )}
        </main>
      </div>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
