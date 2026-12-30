import {
  BookOpen,
  BookMarked,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Headphones,
  SlidersHorizontal,
  Pause,
  Play,
} from 'lucide-react'
import type { Entry, Guide } from './types'
import { Select } from './widgets'
import { examples } from './listening'
import { bar } from './demo'
import { usePlayer } from './player'

export const allTopics = '全部主题'
export function StudyBar({
  entries,
  topic,
  changeTopic,
  pinned,
  toggle,
  offline,
}: {
  entries: Entry[]
  topic: string
  changeTopic: (value: string) => void
  pinned: boolean
  toggle: () => void
  offline: boolean
}) {
  const topics = Array.from(new Set(entries.map((s) => s.guide!.topic)))
  const count = entries.length
  const published = entries.filter((s) => s.guide!.sources.length > 0).length
  const scores = entries.filter((s) => s.job).length
  return (
    <div className="study-bar">
      <div className="row study-overview">
        <BookOpen size={19} />
        <strong>{pinned ? '本次清单' : '实时排名'}</strong>
        {pinned && (
          <span>
            文字导读{' '}
            <b>
              {count}/{count}
            </b>
          </span>
        )}
        {pinned && (scores > 0 || !offline) && (
          <span>
            已转写{' '}
            <b>
              {scores}/{count}
            </b>
          </span>
        )}
        <div className="spacer" />
        <button onClick={toggle}>{pinned ? '查看实时排名' : '回到本次清单'}</button>
      </div>
      {pinned ? (
        <div className="row study-options">
          <p>
            {published} 首附公开资料{published < count && '，其余按歌单信息设计练习'}。
            {offline
              ? scores > 0
                ? '离线版已内嵌文字导读、实测乐谱与 MIDI 导出。'
                : '离线版仅展示文字导读和原创示例。'
              : '导入音频后可查看实测结果。'}
          </p>
          <Select title="学习主题" value={topic} options={[allTopics, ...topics]} onChange={changeTopic} />
        </div>
      ) : (
        <p>按当前歌单和播放记录筛选 50 分及以上歌曲。原清单会保留。</p>
      )}
    </div>
  )
}

function OriginalComparison({ topic }: { topic: string }) {
  const player = usePlayer()
  const pair = examples[topic]
  if (!pair) return null
  return (
    <div className="guide-audio">
      <h3>原创示范 ·《落日航线》</h3>
      <p>{pair.prompt}</p>
      <div className="compare row">
        {[pair.a, pair.b].map(([label, start, tracks], index) => {
          const key = topic + index
          const playing = key === player.previewKey
          return (
            <button
              className="btn"
              key={label}
              aria-pressed={playing}
              onClick={() => player.previewOriginal(key, start * bar, (start + 2) * bar, tracks)}
            >
              {playing ? <Pause size={13} /> : <Play size={13} />}
              {index === 0 ? 'A' : 'B'} · {label}
            </button>
          )
        })}
        <small>各 2 小节</small>
      </div>
    </div>
  )
}

export function GuideReader({
  guide,
  number,
  hasScore,
  readingOnly,
}: {
  guide: Guide
  number?: number
  hasScore: boolean
  readingOnly?: boolean
}) {
  return (
    <div className="guide">
      <div className="row guide-label">
        <BookMarked size={16} />
        文字导读 {String(number).padStart(2, '0')} · {guide.topic}
        <span>{readingOnly ? '资料与听辨练习' : hasScore ? '另附音频分析' : '原曲待导入'}</span>
      </div>
      <h2>{guide.focus}</h2>
      <p>{guide.fact}</p>
      <div className="guide-refs">
        {guide.sources.length > 0 ? (
          guide.sources.map(({ label, url }) => (
            <a key={url} href={url} target="_blank" rel="noreferrer">
              {label} <ExternalLink size={12} />
            </a>
          ))
        ) : (
          <span>仅据本机歌单信息，暂无可核对的公开创作资料。</span>
        )}
      </div>
      <p>{guide.insight}</p>
      {!hasScore && <OriginalComparison topic={guide.topic} />}
      <div className="guide-tasks">
        <section>
          <h3 className="row">
            <Headphones size={17} />
            带着问题听
          </h3>
          <p>{guide.listen}</p>
        </section>
        <section>
          <h3 className="row">
            <SlidersHorizontal size={17} />
            自己做一遍
          </h3>
          <p>{guide.tryIt}</p>
        </section>
      </div>
    </div>
  )
}

export type ReadingList = { entries: Entry[]; position: number; open: (song: Entry) => void }
export function GuideNav({ reading }: { reading: ReadingList }) {
  const { entries, position, open } = reading
  const previous = entries[position - 1]
  const next = entries[position + 1]
  return (
    <div className="row guide-nav">
      <button
        className="icon"
        title={previous?.title}
        aria-label="上一篇导读"
        disabled={!previous}
        onClick={() => open(previous)}
      >
        <ChevronLeft size={17} />
      </button>
      <span>
        {position + 1} / {entries.length}
      </span>
      <button
        className="icon"
        title={next?.title}
        aria-label="下一篇导读"
        disabled={!next}
        onClick={() => open(next)}
      >
        <ChevronRight size={17} />
      </button>
    </div>
  )
}
