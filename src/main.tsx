import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity,
  ArrowDownWideNarrow,
  ArrowRight,
  AudioLines,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock3,
  Cloud,
  Download,
  FileMusic,
  Heart,
  Info,
  LayoutGrid,
  LibraryBig,
  List,
  Menu,
  Music2,
  Search,
  RefreshCw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react'
import {
  api,
  empty,
  fmt,
  pagesMode,
  snapshot,
  type Entry,
  type Job,
  type Library,
  type Score,
  type SongGuide,
} from './types'
import { demo, original } from './demo'
import { catalog, exportRows } from './catalog'
import { usePlayer } from './player'
import { Cover, Dock, Genre, Hero, Select, cn } from './widgets'
import { Studio } from './Studio'
import { save } from './export'
import { ImportDialog } from './ImportDialog'
import { allTopics, StudyBar } from './Guides'
import './style.css'
import './studio.css'
import './guides.css'

const views = pagesMode
  ? ['公开曲库', '优先赏析', '多轨乐谱']
  : ['我的曲库', '优先赏析', '我的乐谱', '我喜欢的音乐']
const kinds = pagesMode
  ? ['全部风格', '合成歌声', '日系流行']
  : ['全部风格', '电子', '合成歌声', '日系流行', '日系摇滚', 'Jersey Club']
const menus = [LibraryBig, Sparkles, FileMusic, Heart]
const pageSize = 48
const number = (x: number) => x.toLocaleString('en-US')
const date = (s?: string) => (s ? new Date(s).toLocaleString('zh-CN', { hour12: false }) : '—')
function overlays(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem('sd.style') || '{}')
  } catch {
    return {}
  }
}
function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} className="modal" onCancel={close}>
      <div className="row">
        <h2>{title}</h2>
        <div className="spacer" />
        <button className="icon" title="关闭" onClick={close}>
          <X size={18} />
        </button>
      </div>
      {children}
    </dialog>
  )
}
function Priority({ song: s }: { song: Entry }) {
  const n = s.priority
  return n ? (
    <span className="priority" title={s.priorityReasons.join(' · ')}>
      <span className="bars">
        {[20, 35, 50, 65, 75].map((v, i) => (
          <i key={v} className={n >= v ? 'lit' : ''} style={{ height: i * 3 + 5 }} />
        ))}
      </span>
      {n}
    </span>
  ) : null
}
function ListView({
  items,
  start,
  grid,
  open,
  study,
  guides,
}: {
  items: Entry[]
  start: number
  grid: boolean
  open: (s: Entry) => void
  study: boolean
  guides: Record<string, SongGuide>
}) {
  return (
    <div className={grid ? 'cards' : 'songs'}>
      {!grid && (
        <div className="table-row table-head">
          <span>#</span>
          <span>歌曲 / 艺人</span>
          <span>曲风</span>
          <span>{study || pagesMode ? '听辨重点' : '所属歌单'}</span>
          <span>{pagesMode ? '试听版本' : '优先级'}</span>
          <span aria-label="时长">
            <Clock3 size={15} />
          </span>
          <span />
        </div>
      )}
      {items.map((s, i) => (
        <button
          key={s.job?.id ?? s.id}
          className={grid ? 'song-card' : 'table-row song'}
          onClick={() => open(s)}
        >
          {!grid && <span className="index">{String(i + start + 1).padStart(2, '0')}</span>}
          <span className="track-card">
            <Cover song={s} />
            <span className="clip">
              <strong title={s.title}>{s.title}</strong>
              <small title={s.artist}>{s.artist || '未知艺人'}</small>
            </span>
          </span>
          <span className="cat" title={s.style.evidence.join(' · ')}>
            <Genre name={s.style.genre} />
          </span>
          {!grid && (
            <>
              <span
                className={cn('folders', study ? 'focus-text' : 'clip')}
                title={pagesMode ? guides[s.id]?.focus : study ? s.guide?.focus : s.folders.join('、')}
              >
                {pagesMode
                  ? guides[s.id]?.focus
                  : study
                    ? s.guide?.focus
                    : s.folders.join(' · ') ||
                      (s.liked ? '我喜欢的音乐' : s.id === 'demo' ? '原创示例' : '本地导入')}
              </span>
              <span className="rank">
                {pagesMode ? <small>{s.job?.stage}</small> : <Priority song={s} />}
              </span>
              <span className="duration">{s.duration ? fmt(s.duration) : '—'}</span>
              <span className="action">
                {s.job || s.id === 'demo' ? (
                  <>
                    <AudioLines size={16} />
                    乐谱
                  </>
                ) : (
                  <>
                    {s.guide ? '导读' : '赏析'}
                    <ChevronRight size={15} />
                  </>
                )}
              </span>
            </>
          )}
        </button>
      ))}
    </div>
  )
}

const params = new URLSearchParams(location.search)
const requestedFolder = params.get('playlist')
const initialFolder = requestedFolder && /^[1-9]\d{1,24}$/.test(requestedFolder) ? requestedFolder : ''
const initialStudy = params.get('view') === 'priority' || !!(snapshot && snapshot.dataset.view === 'priority')
function App() {
  const [lib, setLibrary] = useState<Library>(empty)
  const [jobs, setJobs] = useState<Job[]>([])
  const [guides, setGuides] = useState<Record<string, SongGuide>>({})
  const [syncing, setSyncing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState('')
  const [info, setInfo] = useState(false)
  const [needService, setNeedService] = useState(false)
  const [upload, setUpload] = useState<{ target?: Entry } | null>(null)
  const [view, setView] = useState(initialFolder || (initialStudy ? '1' : '0'))
  const [pinned, setPinned] = useState(true)
  const [topic, setTopic] = useState(allTopics)
  const [q, search] = useState('')
  const [genre, filter] = useState(kinds[0])
  const [page, setPage] = useState(0)
  const [sort, setSort] = useState(
    initialFolder || pagesMode ? '歌单原序' : initialStudy ? '清单顺序' : '优先级',
  )
  const [grid, setGrid] = useState(false)
  const [overrides, setOverrides] = useState(overlays)
  const [fold, setFold] = useState(false)
  const [side, setSide] = useState(false)
  const [detail, setDetail] = useState<{ song: Entry; score?: Score }>()
  const [active, setActive] = useState(location.hash.slice(1))
  const area = useRef<HTMLElement>(null),
    input = useRef<HTMLInputElement>(null)
  const savedScroll = useRef(0)
  const p = usePlayer()
  const busy = jobs.filter((j) => ['running', 'queued'].includes(j.status))
  const data = useMemo(() => {
    const lists = catalog(lib, jobs, overrides)
    if (!pagesMode) return lists
    // A published score is already in the public playlist. The desktop
    // catalog also lists unliked local imports and its demonstration score.
    return { ...lists, all: lists.liked, scores: lists.scores.filter((s) => s.job) }
  }, [lib, jobs, overrides])
  const folders = useMemo(
    () =>
      lib.playlists
        .filter((f) => f.kind !== 'liked')
        .sort((a, b) => {
          const weight = (name: string) => (/想学/.test(name) ? 500 : /have to listen/i.test(name) ? 300 : 0)
          return weight(b.name) + b.count - weight(a.name) - a.count
        }),
    [lib],
  )
  const folder = folders.find((f) => f.id === view)
  const studying = view === '1' && pinned && data.study.length > 0
  const effectiveSort = sort === '清单顺序' && !studying ? '优先级' : sort
  const all = useMemo(() => {
    if (folder) return data.inFolder(folder)
    if (view === '3') return data.liked
    if (view === '2') return data.scores
    if (view === '1') return studying ? data.study : data.liked.filter((s) => s.priority >= 50)
    return data.all
  }, [folder, data, view, studying])
  const otherStyles = useMemo(
    () => Array.from(new Set(all.map((s) => s.style.genre))).filter((g) => !kinds.includes(g)),
    [all],
  )
  const list = useMemo(() => {
    const query = q.trim().toLocaleLowerCase()
    const results = all.filter(
      (s) =>
        (!studying || topic === allTopics || s.guide?.topic === topic) &&
        (genre === kinds[0] || s.style.genre === genre || s.style.tags.includes(genre)) &&
        (!query ||
          [
            s.title,
            s.artist,
            s.album,
            ...s.folders,
            ...s.style.tags,
            ...(pagesMode ? [guides[s.id]?.focus, guides[s.id]?.insight, s.job?.stage] : []),
            ...(studying && s.guide
              ? [s.guide.topic, s.guide.focus, s.guide.fact, s.guide.insight, s.guide.listen, s.guide.tryIt]
              : []),
          ]
            .join(' ')
            .toLocaleLowerCase()
            .includes(query)),
    )
    if (effectiveSort === '歌单原序') results.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    if (effectiveSort === '最近播放')
      results.sort((a, b) => (b.lastPlayedAt || '').localeCompare(a.lastPlayedAt || ''))
    if (effectiveSort === '歌曲名称') results.sort((a, b) => a.title.localeCompare(b.title, 'zh'))
    if (effectiveSort === '优先级') results.sort((a, b) => b.priority - a.priority)
    return results
  }, [all, genre, q, effectiveSort, studying, topic, guides])
  const readingPosition = studying && detail ? list.findIndex((s) => s.id === detail.song.id) : -1
  const maxPage = Math.max(0, Math.ceil(list.length / pageSize) - 1)
  const current = Math.min(page, maxPage)
  const start = current * pageSize
  const title = folder?.name ?? views[Number(view)] ?? views[0]
  const readJobs = () =>
    api<Job[]>('jobs')
      .then(setJobs)
      .catch((e) => setToast(e.message))
  async function sync(force = true, silent = false) {
    setSyncing(true)
    try {
      const r = await api<Library>('library', force ? null : undefined)
      setLibrary(r)
      if (force && !silent)
        setToast(
          r.stale || !r.songs.length
            ? r.warnings[0]
            : '已从本机网易云同步 ' + number(r.songs.length) + ' 首歌曲',
        )
    } catch (e) {
      setToast((e as Error).message)
    } finally {
      setSyncing(false)
    }
  }
  useEffect(() => {
    void Promise.all([
      sync(!snapshot && !pagesMode, true),
      readJobs(),
      api<Record<string, SongGuide>>('guides')
        .then(setGuides)
        .catch(() => {}),
    ]).then(() => setLoading(false))
    const hash = () => setActive(location.hash.slice(1))
    window.addEventListener('hashchange', hash)
    return () => window.removeEventListener('hashchange', hash)
  }, [])
  useEffect(() => {
    if (!busy.length) return
    const id = window.setInterval(readJobs, 1600)
    return () => window.clearInterval(id)
  }, [busy.length])
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 4600)
    return () => clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    if (loading) return
    let disposed = false
    if (!active) {
      setDetail(undefined)
      requestAnimationFrame(() => {
        if (area.current) area.current.scrollTop = savedScroll.current
      })
      return
    }
    const entry =
      active === 'demo'
        ? demo
        : active.startsWith('job-')
          ? data.scores.find((s) => s.job?.id === active.slice(4))
          : data.byId.get(active)
    if (!entry) {
      setToast('当前列表里没有这首歌')
      location.hash = ''
      return
    }
    const load = (score?: Score) => {
      if (disposed) return
      if (score) p.load(entry, score)
      setDetail({ song: entry, score })
    }
    if (entry.job)
      api<Score>('jobs/' + entry.job.id + '/result')
        .then(load)
        .catch((e) => {
          if (!disposed) {
            setToast(e.message)
            location.hash = ''
          }
        })
    else load(active === 'demo' ? original : undefined)
    return () => {
      disposed = true
    }
  }, [active, loading, data, p])
  useEffect(() => {
    if (active) area.current?.scrollTo(0, 0)
  }, [active])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        document.querySelector('dialog[open]')
      )
        return
      if (e.key === '/' || (e.ctrlKey && e.key === 'k')) {
        e.preventDefault()
        input.current?.focus()
      }
      if (e.code === 'Space' && !e.repeat && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault()
        p.toggle()
      }
      if (e.key === 'Escape') {
        setSide(false)
        if (active) location.hash = ''
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [active, p])
  const open = (s: Entry) => {
    if (!active) savedScroll.current = area.current?.scrollTop || 0
    location.hash = s.job ? 'job-' + s.job.id : s.id
    setSide(false)
  }
  const back = () => {
    location.hash = ''
    setDetail(undefined)
  }
  function nav(id: string) {
    if (id === '1' && !snapshot) {
      location.assign(pagesMode ? './?view=sessions' : '/?view=priority')
      return
    }
    savedScroll.current = 0
    back()
    setView(id)
    setSide(false)
    setPage(0)
    filter(kinds[0])
    setTopic(allTopics)
    setPinned(true)
    search('')
    const selectedFolder = folders.find((f) => f.id === id)
    setSort(
      selectedFolder || pagesMode ? '歌单原序' : id === '2' ? '最新导入' : id === '1' ? '清单顺序' : '优先级',
    )
    if (location.protocol !== 'file:') {
      const next = new URL(location.href)
      if (selectedFolder) next.searchParams.set('playlist', selectedFolder.id)
      else next.searchParams.delete('playlist')
      if (pagesMode) next.searchParams.set('view', 'library')
      else if (id === '1') next.searchParams.set('view', 'priority')
      else next.searchParams.delete('view')
      window.history.replaceState(null, '', next)
    }
    area.current?.scrollTo(0, 0)
  }
  async function skip(offset: number) {
    const items = data.scores
    const i = items.findIndex((s) => p.is(s))
    const next = items[(Math.max(0, i) + offset + items.length) % items.length]
    try {
      const score = next.job ? await api<Score>('jobs/' + next.job.id + '/result') : original
      p.load(next, score)
      p.play(0)
      if (active) open(next)
    } catch (e) {
      setToast((e as Error).message)
    }
  }
  const edit = (v: string) => {
    if (!detail) return
    const settings = { ...overrides, [detail.song.id]: v }
    setOverrides(settings)
    try {
      localStorage.setItem('sd.style', JSON.stringify(settings))
    } catch {
      setToast('浏览器禁止本地存储，标签只在本次打开时有效。')
    }
  }
  const changeGenre = (g: string) => {
    filter(g)
    setPage(0)
  }
  const showHero = view === '0' && !q && !current
  const counts = [
    data.all.length,
    snapshot ? data.study.length || data.liked.filter((s) => s.priority >= 50).length : 10,
    data.scores.length,
    lib.songs.length,
  ]
  return (
    <div className="app">
      {side && <button className="shade" aria-label="收起菜单" onClick={() => setSide(false)} />}
      <aside className={side ? 'open' : ''}>
        <button className="logo" onClick={() => nav('0')}>
          <img src={pagesMode ? './sound.svg' : '/sound.svg'} alt="" />
          SoundDecode
        </button>
        <nav>
          <div className="nav-block">
            {!snapshot && !pagesMode && (
              <button className="nav" onClick={() => location.assign('/?view=sessions')}>
                <FileMusic size={19} />
                分轨与赏析
              </button>
            )}
            {menus.slice(0, views.length).map((Icon, i) => (
              <button
                className={cn('nav', view === String(i) && 'selected')}
                key={i}
                onClick={() => nav(String(i))}
              >
                <Icon size={19} />
                {views[i]}
                {(i === 1 || i === 2) && <small>{counts[i]}</small>}
              </button>
            ))}
          </div>
          <div className="nav-head">
            <button onClick={() => setFold(!fold)}>
              {pagesMode ? '歌单' : '我的歌单'} {fold ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
            </button>
          </div>
          {!fold && (
            <div className="playlist-nav">
              {folders.map((f) => {
                const first = data.liked.find((s) => s.playlistIds.includes(f.id))
                return (
                  <button
                    className={cn('nav folder', view === f.id && 'selected')}
                    onClick={() => nav(f.id)}
                    key={f.id}
                  >
                    {first ? (
                      <Cover song={f.coverUrl ? { ...first, coverUrl: f.coverUrl } : first} />
                    ) : (
                      <Music2 size={17} />
                    )}
                    <span className="clip">{f.name}</span>
                    <small>{f.count}</small>
                  </button>
                )
              })}
            </div>
          )}
        </nav>
        <button className="account row" onClick={() => setInfo(true)}>
          <span className="brand-dot">
            <Cloud size={19} />
          </span>
          <span className="clip">
            <strong>{pagesMode ? 'SoundDecode' : '网易云音乐'}</strong>
            <small>
              <i className={lib.songs.length ? 'ok' : ''} />
              {pagesMode ? '在线曲库说明' : lib.songs.length ? lib.account || '已读取本机歌单' : '本机歌单'}
            </small>
          </span>
          <Info size={16} />
        </button>
      </aside>
      <main ref={area}>
        <div className="shell">
          <header>
            <button className="icon menu" title="菜单" onClick={() => setSide(true)}>
              <Menu size={21} />
            </button>
            <label className="search row">
              <Search size={18} />
              <input
                aria-label="搜索歌曲"
                ref={input}
                placeholder={
                  studying || pagesMode ? '搜索歌曲、艺人或导读正文' : '搜索歌曲、艺人、专辑或歌单'
                }
                value={q}
                onChange={(e) => {
                  if (active) {
                    savedScroll.current = 0
                    back()
                  }
                  search(e.target.value)
                  setPage(0)
                  area.current?.scrollTo(0, 0)
                }}
              />
              {q ? (
                <button
                  className="icon"
                  title="清除搜索"
                  onClick={() => {
                    search('')
                    setPage(0)
                  }}
                >
                  <X size={14} />
                </button>
              ) : (
                <kbd>/</kbd>
              )}
            </label>
            <div className="spacer" />
            {pagesMode ? (
              <a
                className="btn primary upload"
                href={'./?view=sessions' + (detail?.song.job ? '#track-' + Number(detail.song.job.id) : '')}
              >
                <AudioLines size={17} />
                分轨与赏析
              </a>
            ) : (
              <>
                <button
                  className="btn sync"
                  aria-label="同步网易云"
                  disabled={syncing}
                  onClick={() => (snapshot ? setNeedService(true) : sync())}
                >
                  <RefreshCw className={syncing ? 'spin' : ''} size={16} />
                  <span>{syncing ? '同步中' : '同步网易云'}</span>
                </button>
                <button className="btn primary upload" onClick={() => setUpload({})}>
                  <Upload size={17} />
                  导入音频
                </button>
              </>
            )}
          </header>
          {detail && active ? (
            <Studio
              key={detail.song.id + '-' + (detail.song.job?.id || '')}
              {...detail}
              extraGuide={guides[detail.song.id]}
              reading={
                readingPosition >= 0
                  ? {
                      entries: list,
                      position: readingPosition,
                      open: (s) => {
                        const selectedPage = Math.floor(list.indexOf(s) / pageSize)
                        if (current !== selectedPage) {
                          savedScroll.current = 0
                          setPage(selectedPage)
                        }
                        open(s)
                      },
                    }
                  : undefined
              }
              manual={overrides[detail.song.id] || ''}
              edit={edit}
              back={back}
              upload={() => setUpload({ target: detail.song })}
            />
          ) : (
            <>
              {showHero && (
                <Hero
                  open={() => {
                    p.load(demo, original)
                    open(demo)
                  }}
                />
              )}
              {busy.length > 0 && (
                <button className="running row" onClick={() => nav('2')}>
                  <Activity size={17} />
                  <span className="clip">
                    {busy.length} 个任务 · {busy.at(-1)?.title} · {busy.at(-1)?.stage}
                  </span>
                  <div className="spacer" />
                  {busy.at(-1)?.progress}%<ArrowRight size={15} />
                </button>
              )}
              <div className="heading row">
                <h2>{title}</h2>
                <span className="count">{number(list.length)} 首</span>
                <button
                  className="icon explain"
                  aria-label="曲库与排序说明"
                  title="曲库与排序说明"
                  onClick={() => setInfo(true)}
                >
                  <Info size={15} />
                </button>
                <div className="spacer" />
                <button
                  className="icon export"
                  title="导出当前列表 CSV"
                  aria-label="导出当前列表 CSV"
                  onClick={() =>
                    save(title + '.csv', new Blob([exportRows(list)], { type: 'text/csv;charset=utf-8' }))
                  }
                >
                  <Download size={17} />
                </button>
                <Select
                  title="歌曲排序"
                  value={effectiveSort}
                  options={
                    pagesMode
                      ? ['歌单原序', '歌曲名称']
                      : view === '2'
                        ? ['最新导入', '优先级', '歌曲名称']
                        : [...(studying ? ['清单顺序'] : []), '优先级', '歌单原序', '最近播放', '歌曲名称']
                  }
                  onChange={(s) => {
                    setSort(s)
                    setPage(0)
                  }}
                >
                  <ArrowDownWideNarrow size={16} />
                  {effectiveSort === '清单顺序' ? effectiveSort : effectiveSort + '排序'}
                </Select>
                <div className="switch">
                  <button
                    title="列表视图"
                    aria-pressed={!grid}
                    className={!grid ? 'picked' : ''}
                    onClick={() => setGrid(false)}
                  >
                    <List size={17} />
                  </button>
                  <button
                    title="封面视图"
                    aria-pressed={grid}
                    className={grid ? 'picked' : ''}
                    onClick={() => setGrid(true)}
                  >
                    <LayoutGrid size={16} />
                  </button>
                </div>
              </div>
              {view === '1' && data.study.length > 0 && (
                <StudyBar
                  entries={data.study}
                  topic={topic}
                  pinned={pinned}
                  offline={!!snapshot}
                  changeTopic={(value) => {
                    setTopic(value)
                    setPage(0)
                  }}
                  toggle={() => {
                    setPinned(!pinned)
                    setSort(pinned ? '优先级' : '清单顺序')
                    setTopic(allTopics)
                    setPage(0)
                    filter(kinds[0])
                    search('')
                  }}
                />
              )}
              {view === '2' &&
                jobs
                  .filter((j) => j.status === 'error')
                  .map((j) => (
                    <div key={j.id} className="failure">
                      {j.title} · {j.error}
                    </div>
                  ))}
              {view !== '2' && (
                <div className="filters">
                  {kinds.map((g) => (
                    <button className={g === genre ? 'picked' : ''} key={g} onClick={() => changeGenre(g)}>
                      {g}
                    </button>
                  ))}
                  {otherStyles.length > 0 && (
                    <Select
                      title="更多曲风"
                      value={kinds.includes(genre) ? '' : genre}
                      options={[['', '更多曲风'], ...otherStyles]}
                      onChange={(v) => changeGenre(v || kinds[0])}
                    >
                      <span className={!kinds.includes(genre) ? 'on' : ''}>
                        {kinds.includes(genre) ? '更多' : genre}
                      </span>
                    </Select>
                  )}
                </div>
              )}
              {list.length ? (
                <ListView
                  items={list.slice(start, start + pageSize)}
                  study={studying}
                  guides={guides}
                  {...{ grid, start, open }}
                />
              ) : (
                <div className="blank">
                  <BookOpen size={30} />
                  <h3>{loading ? (pagesMode ? '正在读取曲库…' : '正在读取本机曲库…') : '这里还没有歌曲'}</h3>
                  {!loading && (
                    <button
                      className="btn"
                      onClick={() => {
                        if (!lib.songs.length) setInfo(true)
                        else nav('0')
                      }}
                    >
                      {lib.songs.length ? '查看全部歌曲' : pagesMode ? '查看曲库说明' : '查看同步说明'}
                    </button>
                  )}
                </div>
              )}
              {maxPage > 0 && (
                <div className="pages row">
                  <button
                    disabled={!current}
                    title="上一页"
                    className="icon"
                    onClick={() => {
                      setPage(current - 1)
                      area.current?.scrollTo(0, 0)
                    }}
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <Select
                    title="跳至页面"
                    options={Array.from({ length: maxPage + 1 }, (_, i) => String(i + 1))}
                    value={String(current + 1)}
                    onChange={(v) => {
                      setPage(+v - 1)
                      area.current?.scrollTo(0, 0)
                    }}
                  >
                    第 {current + 1} / {maxPage + 1} 页
                  </Select>
                  <button
                    disabled={current === maxPage}
                    title="下一页"
                    className="icon"
                    onClick={() => {
                      setPage(current + 1)
                      area.current?.scrollTo(0, 0)
                    }}
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </main>
      <Dock open={() => open(p.song)} step={skip} />
      {snapshot && (needService || upload) && (
        <Modal
          title="打开本机完整版"
          close={() => {
            setNeedService(false)
            setUpload(null)
          }}
        >
          <p>这是 {date(lib.syncedAt)} 保存的曲库快照。你可以直接浏览、试听原创示例、看谱和导出 MIDI。</p>
          <p>同步歌单和分析音频需要本机服务。双击项目里的 start.cmd，或在服务运行时点下面的按钮。</p>
          <a className="btn primary" href="http://127.0.0.1:4317/">
            打开 SoundDecode
          </a>
        </Modal>
      )}
      {!snapshot && upload && (
        <ImportDialog
          target={upload.target}
          songs={Array.from(data.byId.values())}
          onClose={() => setUpload(null)}
          onUploaded={(newJobs) => {
            setJobs((old) => [...newJobs, ...old.filter((j) => !newJobs.some((n) => n.id === j.id))])
            nav('2')
          }}
        />
      )}
      {toast && (
        <button role="status" className="toast" onClick={() => setToast('')}>
          {toast}
        </button>
      )}
      {info && (
        <Modal title="曲库与排序说明" close={() => setInfo(false)}>
          <h3>
            <Check size={17} />
            {lib.source} · {number(lib.songs.length)} 首
          </h3>
          {pagesMode ? (
            <>
              <p>曲目按优先歌单原序排列。搜索歌曲或艺人，打开乐谱即可切换原音、分轨与乐谱演奏。</p>
              <p>使用「分轨与赏析」打开钢琴卷帘和 Teto 编辑器。手动曲风标签及编辑草稿保存在本浏览器中。</p>
              <p>同步本机歌单、导入新音频和运行分轨模型需要本机工作室。</p>
            </>
          ) : (
            <>
              <p>
                红心歌单更新于 {date(lib.updatedAt)}
                <br />
                本机同步于 {date(lib.syncedAt)}
              </p>
              <p>
                从网易云桌面端只读导入歌曲信息。侧栏数字表示该歌单与红心歌单的交集。打开客户端中的相应歌单、等它加载后再同步，可更新本机资料。
              </p>
              {lib.warnings.map((w) => (
                <p key={w} className="warning">
                  {w}
                </p>
              ))}
              <h3>优先赏析</h3>
              <p>
                优先分满分 100，50
                分起列入优先赏析。喜欢、多个自建歌单、学习意图和播放记录都会加分。点开歌曲查看分数明细。
              </p>
              <h3>曲风从哪里来</h3>
              <p>
                歌单和艺人资料提供初步线索，一首歌可以对应多个筛选标签。文字导读依据公开资料或歌单信息编写，音频测量须另行导入文件。曲风可在赏析页手动调整，保存在本浏览器中。
              </p>
              <p>音频保存在本机项目目录。专辑封面按需从网易云加载。</p>
            </>
          )}
        </Modal>
      )}
    </div>
  )
}
export function mountLibrary() {
  createRoot(document.getElementById('root')!).render(<App />)
}
