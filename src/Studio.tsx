import { useMemo, useState, type CSSProperties } from 'react'
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  Drum,
  ExternalLink,
  Guitar,
  Headphones,
  Mic2,
  Music2,
  Piano,
  SlidersHorizontal,
  Upload,
  AudioLines,
  Play,
  Plus,
  Minus,
} from 'lucide-react'
import {
  downloadUrl,
  fmt,
  pagesMode,
  snapshot,
  type Entry,
  type Score,
  type SongGuide,
  type Track,
} from './types'
import { cn, Cover, Genre, Select, ToggleIcon } from './widgets'
import { bar, demo, lesson, moments } from './demo'
import { explainSong, genreOptions, glossaryFor } from './musicology'
import { useClock, usePlayer, player } from './player'
import { midi, save } from './export'
import { WavDownload, wavNotice } from './WavDownload'
import { GuideReader, GuideNav, type ReadingList } from './Guides'

const palette = ['#8362e6', '#348ecf', '#20ad94', '#ea83a4', '#e8a13d']
const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const noteName = (n: number) => names[n % 12] + (Math.floor(n / 12) - 1)
const drumName = (n: number) =>
  (({ 36: '底鼓', 38: '军鼓', 42: '闭镲', 46: '开镲' }) as Record<number, string>)[n] || '鼓 ' + n
function Lane({
  track,
  index,
  start,
  span,
  focus,
  choose,
}: {
  track: Track
  index: number
  start: number
  span: number
  focus: boolean
  choose: () => void
}) {
  const p = usePlayer()
  const { lo, hi } = useMemo(() => {
    const ns = track.notes.map((n) => n.midi)
    let lo = ns.reduce((a, b) => Math.min(a, b), 127),
      hi = ns.reduce((a, b) => Math.max(a, b), 0)
    if (!ns.length) lo = hi = 60
    return { lo: lo - 1, hi: Math.max(lo + 6, hi) + 1 }
  }, [track])
  const Icon =
    ({ drums: Drum, piano: Piano, bass: Guitar, vocals: Mic2 } as Record<string, typeof Drum>)[track.id] ||
    AudioLines
  const drum = track.instrument === 'drums'
  const label = drum ? drumName : noteName
  const shown = track.notes.filter((n) => n.time < start + span && n.time + n.duration > start)
  const h = focus ? Math.max(210, Math.min(800, (hi - lo + 1) * 17)) : 69
  const step = h / (hi - lo + 1)
  return (
    <div
      className={cn('lane', focus && 'expanded')}
      style={{ '--part': palette[index % 5] } as CSSProperties}
    >
      <div className="track-info">
        <button className="row" title={focus ? '收起音轨' : '展开音高'} onClick={choose}>
          <Icon size={17} />
          <strong>{track.name}</strong>
          {focus ? <Minus size={13} /> : <Plus size={13} />}
        </button>
        <div className="row">
          <button
            className={p.muted.has(track.id) ? 'active' : ''}
            onClick={() => p.toggleMute(track.id)}
            aria-pressed={p.muted.has(track.id)}
            title="静音"
          >
            M
          </button>
          <button
            className={p.solo === track.id ? 'active' : ''}
            onClick={() => p.toggleSolo(track.id)}
            aria-pressed={p.solo === track.id}
            title="独奏"
          >
            S
          </button>
          <span>{track.notes.length} 音符</span>
        </div>
      </div>
      <div
        className={cn('notes', !p.enabled(track.id) && 'dim')}
        style={{ height: h }}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          p.seek(start + (span * (e.clientX - r.left)) / r.width)
        }}
      >
        {focus &&
          Array.from({ length: hi - lo + 1 }, (_, i) => {
            const pitch = hi - i
            const show = !drum || track.notes.some((n) => n.midi === pitch)
            return (
              <div
                key={pitch}
                className={cn('keyrow', names[pitch % 12].includes('♯') && 'sharp')}
                style={{ top: i * step, height: step }}
              >
                {show && <span>{label(pitch)}</span>}
              </div>
            )
          })}
        <div className="note-window">
          {shown.map((n, i) => (
            <i
              key={i}
              style={{
                left: ((n.time - start) * 100) / span + '%',
                width: Math.max(0.13, (n.duration * 100) / span) + '%',
                top: (hi - n.midi) * step,
                height: Math.max(3, step - 1),
                opacity: 0.62 + 0.38 * n.velocity,
              }}
              title={label(n.midi) + ' · ' + fmt(n.time) + ' · ' + n.duration.toFixed(2) + ' 秒'}
            >
              {focus && step > 12 && n.duration / span > 0.045 ? label(n.midi) : ''}
            </i>
          ))}
        </div>
        {!track.notes.length && <small>未识别到可靠音符</small>}
      </div>
    </div>
  )
}
function Playhead({ start, span }: { start: number; span: number }) {
  const t = useClock()
  const left = ((t - start) / span) * 100
  return left >= 0 && left <= 100 ? (
    <div className="needle-wrap">
      <div className="needle" style={{ left: left + '%' }} />
    </div>
  ) : null
}
function Roll({ score }: { score: Score }) {
  const p = usePlayer(),
    t = useClock()
  const [focus, setFocus] = useState('')
  const [bars, setBars] = useState(4)
  const per = score.bpm ? 240 / score.bpm : 2
  const span = bars * per
  const page = Math.max(0, Math.floor(Math.min(score.duration - 0.001, t) / span))
  const start = page * span
  return (
    <>
      <section className="score-panel">
        <div className="row tools">
          <button className="btn primary" onClick={() => p.toggle()}>
            <ToggleIcon on={p.playing} />
            {p.playing ? '暂停' : '播放'}
          </button>
          <Select
            title="试听声源"
            value={p.source}
            options={[
              ['', '乐谱演奏'],
              ...(!snapshot && score.originalFile
                ? [[score.originalFile, '原音对照'] as [string, string]]
                : []),
              ...(!snapshot
                ? score.tracks
                    .filter((t) => t.audioFile)
                    .map((t) => [t.audioFile!, t.name + (pagesMode ? ' 分轨' : ' WAV')] as [string, string])
                : []),
            ]}
            onChange={(v) => p.selectSource(v)}
          >
            {p.source
              ? p.source === score.originalFile
                ? '原音对照'
                : score.tracks.find((t) => t.audioFile === p.source)?.name + (pagesMode ? ' 分轨' : ' WAV')
              : '乐谱演奏'}
          </Select>
          <div className="spacer" />
          <Select
            title="每屏范围"
            value={String(bars)}
            options={['2', '4', '8', '16']}
            onChange={(v) => setBars(+v)}
          >
            {score.bpm ? bars + ' 小节' : bars * 2 + ' 秒'}
          </Select>
          <button className="icon" title="前一屏" disabled={!page} onClick={() => p.seek(start - span)}>
            <ChevronLeft size={18} />
          </button>
          <button
            className="icon"
            title="后一屏"
            disabled={start + span >= score.duration}
            onClick={() => p.seek(start + span)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
        <div
          className="roll"
          style={{ '--bar': 100 / bars + '%', '--beat': 25 / bars + '%' } as CSSProperties}
        >
          <div className="lane ruler">
            <span>{score.bpm ? '小节 / 和弦' : '时间 / 和弦'}</span>
            <div
              className="notes"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                p.seek(start + ((e.clientX - r.x) * span) / r.width)
              }}
            >
              {Array.from({ length: bars }, (_, i) => (
                <b key={i} style={{ left: (i * 100) / bars + '%' }}>
                  {score.bpm ? page * bars + i + 1 : fmt(start + i * per)}
                </b>
              ))}
              {score.chords
                .filter((c) => c.time < start + span - 0.001 && c.time + c.duration > start + 0.001)
                .map((c, i) => (
                  <em
                    key={i}
                    style={{
                      left: Math.max(0, ((c.time - start) * 100) / span) + '%',
                      maxWidth: (c.duration * 100) / span + '%',
                    }}
                  >
                    {c.name}
                  </em>
                ))}
            </div>
          </div>
          {score.tracks.map((track, index) => (
            <Lane
              key={track.id}
              {...{ track, index, start, span }}
              focus={focus === track.id}
              choose={() => setFocus(focus === track.id ? '' : track.id)}
            />
          ))}
          <Playhead start={start} span={span} />
        </div>
      </section>
      <p className="hint">
        点轨名展开音高，点谱面跳转。M 静音，S 独奏。
        {score.mode !== 'demo' ? '时间网格按估计速度和 4/4 拍绘制，起拍与小节线可能有偏差。' : ''}
      </p>
      {score.warnings.map((w) => (
        <p key={w} className="hint">
          {w}
        </p>
      ))}
    </>
  )
}
const comparisons: [string, number, string[]][][] = [
  [
    ['只听电钢琴', 0, ['piano']],
    ['加上铃音', 0, ['lead', 'piano']],
  ],
  [
    ['只听鼓组', 4, ['drums']],
    ['鼓加贝斯', 4, ['drums', 'bass']],
  ],
  [
    ['关掉琶音', 8, ['drums', 'piano', 'lead', 'bass']],
    ['加回琶音', 8, []],
  ],
  [
    ['第 3 小节', 2, ['piano', 'bass']],
    ['第 11 小节', 10, ['piano', 'bass']],
  ],
  [
    ['鼓组退出前', 14, []],
    ['鼓组回来前', 19, []],
  ],
  [
    ['第 1 小节', 0, []],
    ['第 25 小节', 24, []],
  ],
]
function formatKey(key?: string | null) {
  return key?.replace(/ major$/i, ' 大调').replace(/ minor$/i, ' 小调') || ''
}

function chordSummary(score?: Score, measuredChords?: string[]) {
  if (measuredChords?.length) return measuredChords.slice(0, 16)
  if (!score?.chords?.length) return []
  const seq: string[] = []
  for (const c of score.chords) {
    if (!c.name || seq.at(-1) === c.name) continue
    seq.push(c.name)
    if (seq.length >= 16) break
  }
  return seq
}

function Notes({
  song,
  score,
  extraGuide,
  manual,
  edit,
}: {
  song: Entry
  score?: Score
  extraGuide?: SongGuide
  manual: string
  edit: (v: string) => void
}) {
  const original = song.id === demo.id
  const text = useMemo(
    () => (original ? lesson : explainSong(song, song.style, score)),
    [original, song, score],
  )
  const g = song.guide
  const measured = extraGuide?.measured ?? g?.measured
  const displayBpm = score?.bpm ?? measured?.bpm
  const displayKey = formatKey(score?.key ?? measured?.key)
  const chordSeq = useMemo(() => chordSummary(score, measured?.chords), [score, measured])
  const showMeasured = !original && Boolean(score || measured)
  const terms = g ? glossaryFor([g.focus, g.fact, g.insight, g.listen, g.tryIt].join(' ')) : []
  const glossary = [...terms, ...text.glossary.filter((term) => !terms.some((t) => t.term === term.term))]
  const playAction = (time: number, tracks?: string[], audioFile?: string) => {
    if (!score) return
    if (!snapshot && audioFile && song.job) player.playSource(audioFile, time)
    else player.compare(time, tracks ?? [])
  }
  const explanation = (
    <>
      <p className="intro">{text.summary}</p>
      {text.sections.map((s, i) => {
        const actions = (s.compare ?? []).filter((a) => !a.audioFile || (!snapshot && song.job))
        return (
          <section key={i}>
            <h3>
              {original ? (
                <button
                  className="time"
                  title="从这里试听完整编曲"
                  onClick={() => player.compare(moments[i] * bar)}
                >
                  <Play size={11} fill="currentColor" />
                  {fmt(moments[i] * bar)}
                </button>
              ) : (
                score &&
                s.time !== undefined && (
                  <button className="time" title="从这里试听完整乐谱" onClick={() => player.compare(s.time!)}>
                    <Play size={11} fill="currentColor" />
                    {fmt(s.time)}
                    {s.bar ? ' · 第 ' + s.bar + ' 小节' : ''}
                  </button>
                )
              )}
              {s.title}
            </h3>
            <p>{s.body}</p>
            {s.listenFor && (
              <div className="listen">
                <Headphones size={17} />
                <span>{s.listenFor}</span>
              </div>
            )}
            {original && (
              <div className="compare row">
                {comparisons[i].map(([label, pos, tracks]) => (
                  <button className="btn" key={label} onClick={() => player.compare(pos * bar, tracks)}>
                    <Play size={12} />
                    {label}
                  </button>
                ))}
                <button className="reset" onClick={() => player.compare(moments[i] * bar)}>
                  完整演奏
                </button>
              </div>
            )}
            {!original && score && actions.length > 0 && (
              <div className="compare row">
                {actions.map((action) => (
                  <button
                    className="btn"
                    key={action.label}
                    onClick={() => playAction(action.time, action.tracks, action.audioFile)}
                  >
                    <Play size={12} />
                    {action.label}
                  </button>
                ))}
                {s.time !== undefined && (
                  <button className="reset" onClick={() => player.compare(s.time!)}>
                    完整乐谱
                  </button>
                )}
              </div>
            )}
          </section>
        )
      })}
    </>
  )
  return (
    <div className="study">
      <article>
        {pagesMode && extraGuide?.insight && (
          <section>
            <h3>{extraGuide.focus}</h3>
            <p>{extraGuide.insight}</p>
          </section>
        )}
        {song.guide && <GuideReader guide={song.guide} number={song.studyNumber} hasScore={!!score} />}
        {showMeasured && (
          <section className="measured-panel">
            <div className="guide-head row">
              <span className="guide-badge">
                <AudioLines size={13} />
                实测音频摘要
              </span>
              {score && (
                <span className="guide-badge subtle">
                  {score.mode === 'separate' ? (pagesMode ? '多轨分离' : '四轨分离') : '快速分析'}
                </span>
              )}
            </div>
            <div className="metrics">
              {displayBpm ? (
                <div>
                  <small>实测拍速</small>
                  <strong>{Number(displayBpm.toFixed(1))} BPM</strong>
                  <span>每小节 {(240 / displayBpm).toFixed(2)} 秒</span>
                </div>
              ) : null}
              {displayKey ? (
                <div>
                  <small>调性初估</small>
                  <strong>{displayKey}</strong>
                  {typeof (score?.features?.keyConfidence ?? measured?.keyConfidence) === 'number' && (
                    <span>
                      线索强度{' '}
                      {Math.round(100 * (score?.features?.keyConfidence ?? measured?.keyConfidence ?? 0))}%
                    </span>
                  )}
                </div>
              ) : null}
              {score && (
                <div>
                  <small>音轨与音符</small>
                  <strong>{score.tracks.length} 轨</strong>
                  <span>
                    共 {score.tracks.reduce((sum, t) => sum + t.notes.length, 0).toLocaleString('en-US')} 音符
                  </span>
                </div>
              )}
              {typeof score?.features?.dynamicRangeDb === 'number' && score.features.dynamicRangeDb > 0 && (
                <div>
                  <small>动态范围</small>
                  <strong>{score.features.dynamicRangeDb.toFixed(1)} dB</strong>
                  {typeof score.features.lowEnergyRatio === 'number' && (
                    <span>低频占比 {Math.round(score.features.lowEnergyRatio * 100)}%</span>
                  )}
                </div>
              )}
            </div>
            {!!chordSeq.length && (
              <div className="chord-strip">
                <small>和弦走向预览</small>
                <div className="chord-pills">
                  {chordSeq.map((name, i) => (
                    <span key={i}>{name}</span>
                  ))}
                </div>
              </div>
            )}
            {measured?.summary && <p>{measured.summary}</p>}
            {measured?.arrangement && (
              <div className="guide-block">
                <h4>实测编曲细节</h4>
                <p>{measured.arrangement}</p>
              </div>
            )}
            {measured?.vocals && (
              <div className="guide-block">
                <h4>实测人声细节</h4>
                <p>{measured.vocals}</p>
              </div>
            )}
            {!!measured?.moments?.length && (
              <div className="moments-list">
                <h4>实测听辨定位</h4>
                {measured.moments.map((m, i) => (
                  <div className="moment-item" key={i}>
                    <div className="row">
                      {score ? (
                        <button
                          className="time"
                          title="跳至此处试听"
                          onClick={() => playAction(m.time, m.tracks, m.audioFile)}
                        >
                          <Play size={11} fill="currentColor" />
                          {fmt(m.time)}
                          {m.bar ? ' · 第 ' + m.bar + ' 小节' : ''}
                        </button>
                      ) : (
                        <span className="time">
                          {fmt(m.time)}
                          {m.bar ? ' · 第 ' + m.bar + ' 小节' : ''}
                        </span>
                      )}
                      <strong>{m.label}</strong>
                    </div>
                    {m.note && <p>{m.note}</p>}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
        {song.guide && !score ? (
          <details className="genre-lesson">
            <summary>继续学习曲风和编曲基础</summary>
            {explanation}
          </details>
        ) : (
          <>
            {song.guide && <h3 className="analysis-heading">导入音频的分析与听辨建议</h3>}
            {explanation}
          </>
        )}
      </article>
      <div>
        {!original && (
          <section className="evidence">
            <h3>曲风线索</h3>
            <div className="tags">
              {song.style.tags.map((g) => (
                <Genre key={g} name={g} />
              ))}
            </div>
            {song.style.evidence.map((e) => (
              <p key={e}>{e}</p>
            ))}
            {g?.classification && !manual && (
              <a
                className="classification-source"
                href={g.sources[g.classification.source].url}
                target="_blank"
                rel="noreferrer"
              >
                查看分类依据 <ExternalLink size={12} />
              </a>
            )}
            <Select
              title="手动调整曲风"
              value={manual}
              onChange={edit}
              options={['', ...genreOptions].map((v) => [v, v || '恢复自动分类'])}
            >
              {manual || '调整曲风'}
            </Select>
            {song.liked && (
              <>
                <h3>优先级 · {song.priority} 分</h3>
                {song.priorityReasons.map((r) => (
                  <p key={r}>{r}</p>
                ))}
              </>
            )}
          </section>
        )}
        <section className="glossary">
          <h3>术语小词典</h3>
          {glossary.map((term) => (
            <div key={term.term}>
              <strong>{term.term}</strong>
              <p>{term.definition}</p>
            </div>
          ))}
        </section>
      </div>
    </div>
  )
}
function Files({ song, score }: { song: Entry; score: Score }) {
  const download = (track?: Track) => {
    const file = track?.midiFile ?? (!track ? score.midiFile : undefined)
    if (!snapshot && song.job && file) {
      const link = document.createElement('a')
      link.href = downloadUrl(song.job.id, file)
      link.download = song.title + '-' + file
      link.click()
    } else
      save(
        song.title + '-' + (track?.id || 'score') + '.mid',
        new Blob([midi(score, track?.id)], { type: 'audio/midi' }),
      )
  }
  const any = score.tracks.some((t) => t.notes.length)
  return (
    <div className="exports">
      <section>
        <h3>FL Studio · 多轨工程素材</h3>
        <p>
          导入多轨 MIDI，按通道分开音符。再给各轨选择音色，或把分离后的 WAV 放在播放列表同一起点对照。MIDI
          包含音高、时值、力度和速度，不包含原曲的音色和效果器。
          {pagesMode && wavNotice}
          {snapshot ? '当前为离线快照，可直接导出全部 MIDI；分轨 WAV 需通过本机服务下载。' : ''}
        </p>
        <button className="btn primary" disabled={!any} onClick={() => download()}>
          <Download size={16} />
          导出多轨 MIDI
        </button>
        {pagesMode && song.job && (
          <a className="btn" href={downloadUrl(song.job.id, 'fl-studio.zip')} download>
            <Download size={16} />
            FL Studio 工程包
          </a>
        )}
        {score.tracks.map((t) => (
          <div className="file row" key={t.id}>
            <strong>{t.name}</strong>
            <small>{t.notes.length} 音符</small>
            <div className="spacer" />
            {!snapshot && song.job && t.audioFile && (
              <WavDownload
                className="btn"
                job={song.job.id}
                file={t.audioFile}
                download={song.title + '-' + t.audioFile}
              >
                {pagesMode ? '试听 WAV' : 'WAV'}
              </WavDownload>
            )}
            <button className="btn" disabled={!t.notes.length} onClick={() => download(t)}>
              MIDI
            </button>
          </div>
        ))}
      </section>
      <section>
        <h3>Synthesizer V · 重音テト</h3>
        {pagesMode && song.job ? (
          score.tracks.some((t) => t.id === 'vocals' && t.notes.length) ? (
            <>
              <p>
                在调声页可切换音符、编辑音高和响度。要试听改动后的演唱，请导出 SVP 并在 Synthesizer V
                中重新渲染。
              </p>
              <a className="btn" href={'./?editor=teto#track-' + Number(song.job.id)}>
                打开调声页
              </a>
              <a className="btn" href={downloadUrl(song.job.id, 'vocals.svp')} download={song.title + '.svp'}>
                <Download size={16} />
                下载 SVP
              </a>
            </>
          ) : (
            <p>这首器乐曲没有可转写的主唱。</p>
          )
        ) : (
          <>
            <p>
              {score.mode === 'demo'
                ? '示例的铃音主旋律是一条单音线，可以拿来练习调声。'
                : score.mode === 'separate'
                  ? '使用分离的人声 WAV 对照主唱旋律。请先核对连音、滑音和八度。'
                  : '快速分析包含混合声部。重新导入时选择四轨分离，可单独提取人声。'}
            </p>
            <p>
              在 Synthesizer V Studio Pro 中导入单音 MIDI，选择 Kasane Teto
              声库，再填写歌词、调整音素和音高曲线。这里导出的是旋律草稿，尚未合成人声。
            </p>
          </>
        )}
        {score.tracks
          .filter(
            (t) => (['lead', 'vocals'].includes(t.id) || (pagesMode && t.id === 'double')) && t.notes.length,
          )
          .map((t) => (
            <button key={t.id} className="btn" onClick={() => download(t)}>
              <Download size={16} />
              导出{t.name} MIDI
            </button>
          ))}
      </section>
    </div>
  )
}
export function Studio({
  song,
  score,
  extraGuide,
  back,
  upload,
  manual,
  edit,
  reading,
}: {
  song: Entry
  score?: Score
  extraGuide?: SongGuide
  back: () => void
  upload: () => void
  manual: string
  edit: (v: string) => void
  reading?: ReadingList
}) {
  const [tab, setTab] = useState(score && !reading ? 'score' : 'notes')
  const tabs = [
    ['score', '多轨乐谱', SlidersHorizontal],
    ['notes', '音乐赏析', BookOpen],
    ['files', '工程导出', Download],
  ] as const
  return (
    <div className="studio">
      <div className="row studio-nav">
        <button className="back row" onClick={back}>
          <ArrowLeft size={17} />
          返回列表
        </button>
        {reading && <GuideNav reading={reading} />}
      </div>
      <div className="studio-heading row">
        <Cover song={song} />
        <div className="clip">
          <h1>{song.title}</h1>
          <div className="row info">
            <span>{song.artist}</span>
            <Genre name={song.style.genre} />
            {score ? (
              <>
                {score.bpm && <span>{score.bpm} BPM</span>}
                <span>{score.key?.replace(' major', ' 大调').replace(' minor', ' 小调')}</span>
                <span>{score.tracks.length} 轨</span>
              </>
            ) : null}
          </div>
        </div>
        <div className="spacer" />
        {(song.liked || song.guide) && (
          <a
            title="在网易云查看"
            className="icon"
            target="_blank"
            rel="noreferrer"
            href={'https://music.163.com/#/song?id=' + song.id}
          >
            <ExternalLink size={18} />
          </a>
        )}
        {pagesMode && song.job ? (
          <a className="btn primary" href={'./?editor=roll#track-' + Number(song.job.id)}>
            <Piano size={16} />
            钢琴卷帘
          </a>
        ) : (
          (song.liked || song.guide) && (
            <button className="btn primary" onClick={upload}>
              <Upload size={16} />
              导入音频
            </button>
          )
        )}
      </div>
      <div className="tabs row">
        {tabs.map(([id, label, Icon]) => (
          <button key={id} onClick={() => setTab(id)} className={cn('row', tab === id && 'selected')}>
            <Icon size={17} />
            {label}
          </button>
        ))}
      </div>
      {tab === 'notes' ? (
        <Notes {...{ song, score, extraGuide, manual, edit }} />
      ) : !score ? (
        <div className="blank">
          <Music2 size={32} />
          <h3>为《{song.title}》添加音频</h3>
          <p>已同步网易云曲目信息。导入本地音频后，即可生成可演奏的乐谱和工程文件。</p>
          <button className="btn primary" onClick={upload}>
            选择音频
          </button>
        </div>
      ) : tab === 'score' ? (
        <Roll score={score} />
      ) : (
        <Files song={song} score={score} />
      )}
    </div>
  )
}
