import { createRoot } from 'react-dom/client'
import { useState, useEffect, useRef, type CSSProperties } from 'react'
import {
  Activity,
  ArrowUpRight,
  AudioLines,
  ChevronDown,
  Download,
  FileMusic,
  Headphones,
  Library,
  ListMusic,
  Mic2,
  Music2,
  Pause,
  Piano,
  Play,
  Repeat,
  Search,
  SkipBack,
  SkipForward,
  Volume2,
  X,
} from 'lucide-react'
import { api, fileUrl, downloadUrl, pagesMode, fmt, type Score } from './types'
import { MultiRoll } from './MultiRoll'
import { TetoEditor } from './TetoEditor'
import { midi, save } from './export'
import { WavDownload, wavNotice } from './WavDownload'
import { RollPlayer } from './rollPlayer'
import { Lyrics, Compare, type LyricLine, type Comparison } from './LyricPanel'
import './sessions.css'

type Session = {
  number: number
  songId: string
  title: string
  artist: string
  duration: number
  style: string
  extension: string
  jobId?: string
  vocalStatus?: string
  teto?: { notes: number; recognized: number; ties: number; vowels: number; rendered: boolean; mix: boolean }
}
type Section = {
  start: number
  end: number
  db: number
  centroidHz: number
  bassPct: number
  treblePct: number
  sidePct: number
  onsetsPerSec: number
}
type Analysis = {
  lines?: LyricLine[]
  comparison?: Comparison
  source: string
  overall: Section
  sections: Section[]
  turns: { at: number; before: Section; after: Section }[]
  reprise?: { first: number; second: number }
  colors: { start: number; chord: string; tones: string[]; quality: string }[]
  chords: { start: number; end: number; chord: string }[]
  essay?: [string, string, string]
  pulse?: { bpm: number }
}
const pad = (v: number) => String(v).padStart(2, '0')
const songNumber = () => Number(location.hash.replace('#track-', '')) || 1
const keyName = (key?: string | null) =>
  key?.replace(' major', ' 大调').replace(' minor', ' 小调') || '调性未定'
const labels: Record<string, string> = { vocals: '原唱', drums: '鼓组', bass: '贝斯', piano: '主奏', other: '和声', double:'低声部' }
const explanation: Record<string, string> = {
  'm(add9)': '小三度贴着九度，只相隔半音的两颗音把柔和的底色揉出一丝紧张。试听较高的那颗音是不是很快就松开。',
  m7b5: '根音与降五度撑开了不稳定的三全音，上面的小七度又软化了棱角。留意低音下一步走向哪里。',
  dim: '两个小三度叠在一起，根音和最高音相距三全音。听下一拍，哪一个声部先走了半音？',
  sus2: '二度替代三度，大小调的指向暂时模糊。试着听中间的音是停住，还是向上靠拢。',
  sus4: '四度悬在根音上方，向下挪一步就能落到三度。留意旋律有没有替它完成这个动作。',
  maj7: '根音和大七度只隔一个半音就能合拢。把这层细微摩擦和下方的大三和弦分开听。',
  m7: '在小三和弦上叠一个小七度。试把最低音静音，听剩下的三个音怎样透出大三和弦的亮度。',
  '7': '大三度和小七度之间隔着三全音。它带着向前走的冲动，下一拍落在哪里尤其有意思。',
  add9: '三度还在，九度又把上方空间拉开。留意这颗亮音是在旋律里经过，还是一直留在伴奏里。',
}
function tone(s: Section) {
  return s.bassPct > 55
    ? '低频突出'
    : s.sidePct > 25
      ? '两侧展开'
      : s.onsetsPerSec >= 5
        ? '起音密集'
        : s.treblePct >= 7
          ? '高频明亮'
          : '中频为主'
}
function contrast(a: Section, b: Section) {
  const tests: [number, string][] = [
    [Math.abs(b.db - a.db) / 3, '平均电平从 ' + a.db + ' 升至 ' + b.db + ' dBFS'],
    [Math.abs(b.bassPct - a.bassPct) / 20, '低频占比从 ' + a.bassPct + '% 变成 ' + b.bassPct + '%'],
    [Math.abs(b.sidePct - a.sidePct) / 10, '侧声道能量从 ' + a.sidePct + '% 变成 ' + b.sidePct + '%'],
    [
      Math.abs(b.centroidHz - a.centroidHz) / 450,
      '频谱重心从 ' + a.centroidHz + ' 移到 ' + b.centroidHz + ' Hz',
    ],
    [
      Math.abs(b.onsetsPerSec - a.onsetsPerSec) / 2,
      '每秒起音从 ' + a.onsetsPerSec + ' 次变成 ' + b.onsetsPerSec + ' 次',
    ],
  ]
  return tests.sort((x, y) => y[0] - x[0])[0][1].replace('升至', a.db > b.db ? '降至' : '升至')
}
function Desk({ s, move }: { s: Session; move: (delta: number) => void }) {
  const [analysis, setAnalysis] = useState<Analysis>(),
    [score, setScore] = useState<Score>()
  const [part, setPart] = useState('original'),
    [at, setAt] = useState(0),
    [playing, setPlaying] = useState(false),
    [problem, fail] = useState('')
  const [speed, setSpeed] = useState(1),
    [volume, setVolume] = useState(0.76),
    [loop, setLoop] = useState(false),
    [view, setView] = useState(0)
  const [color, chooseColor] = useState(0)
  const [fragment, repeat] = useState<number | null>(null)
  const ref = useRef<HTMLAudioElement>(null)
  const song = s.number
  const base = pagesMode ? fileUrl(s.jobId!, 'original.' + s.extension) : '/api/sessions/' + song + '/original'
  const [muted,setMuted]=useState<string[]>([])
  const [busy,setBusy]=useState(false)
  const [changed,setChanged]=useState(false)
  const [plain,setPlain]=useState(false)
  const pureMode=useRef(false)
  const initialEditor=useRef(new URLSearchParams(location.search).get('editor'))
  const editorTabs=useRef<HTMLDivElement>(null)
  const midiPlayer=useRef<RollPlayer|null>(null)
  const request=useRef(0)
  const lane=useRef('original')
  const position=useRef(0)
  const url = (name: string) => fileUrl(s.jobId!, name)
  const source = (p: string) => (p === 'original' ? base : url(p + (p === 'teto-mix' ? '.mp3' : '.wav')))
  const duration = score?.duration || s.duration
  const target = (time: number) => Math.min(duration, Math.max(0, time))
  const current=()=>lane.current==='midi'?(midiPlayer.current?.running?midiPlayer.current.time:position.current):ref.current?.currentTime||position.current
  function getPlayer(){
    const p=midiPlayer.current??=new RollPlayer(url('bank.wav'))
    p.setPlain(pureMode.current)
    if(score)p.update(score)
    p.volume(volume)
    p.mute(muted)
    return p
  }
  useEffect(()=>{
    const a=ref.current!
    a.src=base
    return ()=>{
      request.current++
      midiPlayer.current?.dispose()
      midiPlayer.current=null
      a.pause()
      a.removeAttribute('src')
      a.load()
    }
  },[base])
  const jump = (time:number)=>{
    if(fragment!==null&&(time<fragment||time>=fragment+10))repeat(null)
    const t=target(time)
    position.current=t
    setAt(t)
    if(lane.current==='midi'){
      if(midiPlayer.current?.running)midiPlayer.current.play(t,speed)
    } else ref.current!.currentTime=t
  }
  const pause=()=>{
    request.current++
    setBusy(false)
    position.current=current()
    midiPlayer.current?.stop()
    ref.current?.pause()
    setPlaying(false)
  }
  const start=async()=>{
    const ticket=++request.current
    fail('')
    try{
      if(current()>=duration-.018)jump(0)
      if(lane.current==='midi'){
        const p=getPlayer()
        setBusy(!p.ready)
        await p.load()
        if(request.current!==ticket)return
        setBusy(false)
        p.play(position.current,speed)
      }else await ref.current!.play()
      if(request.current===ticket)setPlaying(true)
    }catch(e){
      if(request.current!==ticket)return
      setBusy(false)
      setPlaying(false)
      if((e as Error).name!=='AbortError')fail('播放失败，请检查音轨是否已就绪。')
    }
  }
  const toggle=()=>playing||busy?pause():void start()
  const hear=(time:number)=>{jump(time);void start()}
  function swap(p:string,force=false,time?:number){
    const t=target(time??current())
    const resume=playing||busy||force
    pause()
    lane.current=p
    setPart(p)
    fail('')
    if(p!=='midi'){
      const a=ref.current!
      if(a.getAttribute('src')!==source(p))a.src=source(p)
      a.playbackRate=speed
    }
    jump(t)
    if(resume)void start()
  }
  const listen=(p:string,time?:number)=>swap(p,true,time)
  useEffect(()=>{
    const a=ref.current!
    a.volume=volume
    a.playbackRate=speed
    const p=midiPlayer.current
    p?.volume(volume)
    if(p?.running)p.play(p.time,speed)
  },[volume,speed])
  useEffect(()=>{
    if(!playing)return
    let handle=0
    const update=()=>{
      const now=current()
      if(fragment!==null && now>=Math.min(duration,fragment+10)){
        jump(fragment)
      }else if(lane.current==='midi' && now>=duration){
        if(loop)jump(0)
        else {pause();jump(duration);return}
      }else{
        position.current=now
        setAt(now)
      }
      handle=requestAnimationFrame(update)
    }
    handle=requestAnimationFrame(update)
    return ()=>cancelAnimationFrame(handle)
  },[playing,part,fragment,loop,duration,speed])
  function change(next:Score) {
    setScore(next)
    setChanged(true)
    midiPlayer.current?.update(next)
    if(lane.current!=='midi')swap('midi')
  }
  function mute(ids:string[]){
    setMuted(ids)
    if(lane.current!=='midi')swap('midi')
    midiPlayer.current?.mute(ids)
  }
  function monitor(pure:boolean){
    pureMode.current=pure
    setPlain(pure)
    midiPlayer.current?.setPlain(pure)
    if(lane.current!=='midi')swap('midi')
  }
  function tab(i:number){
    setView(i)
    if(i===1)swap('midi')
    else if(i===2&&s.teto?.rendered){
      const pos=current()
      const notes=score?.tracks.find(t=>t.id==='vocals')?.notes||[]
      const next=notes.find(n=>n.time+n.duration>=pos)??notes.at(-1)
      const rest=next && (next.time>pos+1 || next.time+next.duration<pos)
      swap('teto',false,!playing && rest?Math.max(0,next.time-.12):pos)
    }
    else if(i===0&&lane.current==='midi')swap('original')
  }
  useEffect(()=>{
    if(!score||!initialEditor.current)return
    const editor=initialEditor.current
    initialEditor.current=null
    const focus=Number(new URLSearchParams(location.search).get('at'))
    if(Number.isFinite(focus)&&focus>0&&focus<duration)jump(focus)
    if(editor==='roll')tab(1)
    else if(editor==='teto'&&s.teto?.rendered)tab(2)
    else return
    requestAnimationFrame(()=>editorTabs.current?.scrollIntoView({block:'start'}))
  },[score])
  useEffect(() => {
    let live = true
    api<Analysis>('sessions/' + song)
      .then((data) => {
        if (live) setAnalysis(data)
      })
      .catch((e) => {
        if (live) fail(e.message)
      })
    return () => {
      live = false
    }
  }, [song])
  useEffect(() => {
    let live = true
    if (s.jobId)
      api<Score>('jobs/' + s.jobId + '/result')
        .then((data) => {
          if (live) setScore(data)
        })
        .catch((e) => {
          if (live) fail(e.message)
        })
    return () => {
      live = false
    }
  }, [s.jobId])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented || (e.target as HTMLElement).closest('button,a,input,select,textarea,.mr-roll,.tv') ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey
      )
        return
      if (e.code === 'Space') {
        e.preventDefault()
        toggle()
      }
      if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
        e.preventDefault()
        jump(current() + (e.code === 'ArrowLeft' ? -5 : 5))
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const opts = [
    ['original','原曲'], ['vocals','原唱'],['backing','分离伴奏'], ['teto','Teto 独唱'],
    ['teto-mix','Teto + 分离伴奏'], ['arrangement','重放编曲'],['remix','Teto + 重放编曲'],['midi','多轨回放']
  ]
  const essay = analysis?.essay
  const turn = analysis?.turns[0]
  const vocal = score?.tracks.find((t) => t.id === 'vocals')
  const likelyInstrumental = s.vocalStatus === 'likely-instrumental' || s.songId === '1960157806'
  const instrumental = !!vocal && (!vocal.notes.length || likelyInstrumental)
  const waveform = score?.features?.waveform
  const colors = analysis?.colors.slice().sort((a, b) => a.start - b.start)
  const pitch = colors?.[color]
  const now = analysis?.chords.find((x) => x.start <= at && x.end > at)
  const section = analysis?.sections.find((x) => x.start <= at && x.end > at)
  const prefix = pad(song) + '. ' + s.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 72)
  return (
    <div className="sd-desk">
      <audio
        ref={ref}
        preload="metadata"
        loop={loop}
        onEnded={()=>{
          if (lane.current==='midi')return
          if(fragment!==null)hear(fragment)
          else {setPlaying(false);setAt(duration);position.current=duration}
        }}
        onError={()=>{if(lane.current!=='midi'&&ref.current?.getAttribute('src'))fail('音频载入失败，请检查本地音源。')}}
      />
      <div className="sd-row sd-eyebrow">
        <span>
          NO. {pad(song)}　 /　{essay?.[0] || s.style || '曲目精听'}
        </span>
        <a href={base} download={analysis?.source || prefix + '.' + s.extension}>
          <Download size={14} /> 原始音频 · {s.extension.toUpperCase()}
        </a>
      </div>
      <div className="sd-head">
        <div>
          <h1>{s.title}</h1>
          <div className="sd-artist">{s.artist}</div>
        </div>
        {s.jobId && (
          <a className="sd-export" href={downloadUrl(s.jobId!, 'fl-studio.zip')} download={prefix + ' - FL Studio.zip'}>
            <Download size={17} />
            FL Studio 导入包
          </a>
        )}
      </div>
      <div className="sd-info">
        <b>
          {score?.bpm || analysis?.pulse?.bpm || '—'} <span>BPM</span>
        </b>
        <b>{keyName(score?.key)}</b>
        <b>{fmt(duration)}</b>
        <span>
          估测 ·{' '}
          {score?.features?.keyConfidence != null && score.key
            ? '调性参考分 ' + Math.round(score.features.keyConfidence * 100) + '/100'
            : '拍速可能存在倍频'}
        </span>
      </div>
      {s.songId === '2166454666' && (
        <p className="sd-warn">本地音频 0:53 附近为日语演唱，曲库版本标签待核对。</p>
      )}
      <div className="sd-player">
        <div className="sd-tracks">
          {opts.map(([id, name]) => (
            <button
              key={id}
              disabled={
                id === 'teto-mix'
                  ? !s.teto?.mix
                  : id === 'teto' || id === 'remix'
                    ? !s.teto?.rendered
                    : (id==='vocals' && instrumental) || (id !== 'original' && !score)
              }
              className={id.startsWith('teto') || id==='remix' ? 'sd-teto' : ''}
              aria-pressed={part === id}
              onClick={() => swap(id)}
            >
              {id === 'original' ? <AudioLines size={15} /> : id === 'teto' ? <Mic2 size={14} /> : null}
              {name}
            </button>
          ))}
        </div>
        <div className="sd-timeline">
          <svg viewBox="0 0 1152 120" preserveAspectRatio="none" aria-hidden="true">
            {waveform?.map((amp, i) => {
              const h = Math.max(2, amp * 108)
              return (
                <rect
                  key={i}
                  x={(i * 1152) / waveform.length}
                  y={60 - h / 2}
                  width={2.05}
                  height={h}
                  rx={1}
                  fill={i / waveform.length < at / duration ? '#72efc0' : '#608a85'}
                />
              )
            })}
          </svg>
          {fragment !== null && (
            <span
              className="sd-fragment"
              style={{
                left: (fragment * 100) / duration + '%',
                width: (Math.min(10, duration - fragment) * 100) / duration + '%',
              }}
            />
          )}
          {analysis?.turns.map((t, i) => (
            <span className="sd-pin" key={i} style={{ left: (t.at * 100) / duration + '%' }} />
          ))}
          <i style={{ left: (at / duration) * 100 + '%' }} />
          <input
            aria-label="定位播放时间"
            title={fmt(at)}
            type="range"
            min="0"
            max={duration}
            step=".05"
            value={at}
            onChange={(e) => jump(+e.target.value)}
          />
        </div>
        <div className="sd-row sd-clock">
          {[0, 0.25, 0.5, 0.75, 1].map((m) => (
            <span key={m}>{fmt(duration * m)}</span>
          ))}
        </div>
        <div className="sd-controls">
          <button aria-label="上一首" onClick={() => move(-1)}>
            <SkipBack size={18} />
          </button>
          <button aria-label={playing ? '暂停' : '播放'} className="sd-go" onClick={toggle}>
            {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
          </button>
          <button aria-label="下一首" onClick={() => move(1)}>
            <SkipForward size={18} />
          </button>
          <span className="sd-pos">
            {fmt(at)} <small>/ {fmt(duration)}</small>
          </span>
          <span className="sd-now">{now?.chord || '—'}</span>
          <div style={{ flex: 1 }} />
          <button
            aria-pressed={loop}
            aria-label="单曲循环"
            title="单曲循环"
            onClick={() => {
              repeat(null)
              setLoop(!loop)
            }}
          >
            <Repeat size={17} />
          </button>
          <select aria-label="播放速度" value={speed} onChange={(e) => setSpeed(+e.target.value)}>
            {[0.5, 0.75, 1, 1.25, 1.5].map((x) => (
              <option value={x} key={x}>
                {x}×
              </option>
            ))}
          </select>
          <Volume2 size={17} />
          <input
            aria-label="音量"
            type="range"
            value={volume}
            min="0"
            max="1"
            step=".01"
            onChange={(e) => setVolume(+e.target.value)}
          />
        </div>
      </div>
      {busy && <p className="sd-wait" role="status">正在载入本曲的音符采样…</p>}
      {problem && <p className="sd-warn">{problem}</p>}
      <div className="sd-voice">
        <div>
          <b>
            <Mic2 size={15} /> 重音テト AI
          </b>
          　
          {instrumental
            ? '未检出可转写的主唱，保留器乐与原曲。'
            : s.teto
              ? (s.teto.rendered ? '已渲染' : '待渲染') +
                ' · ' +
                s.teto.recognized +
                ' 个读音 / ' +
                s.teto.ties +
                ' 个延音 / ' +
                s.teto.vowels +
                ' 个元音试唱'
              : '等待本机分轨与歌声工程'}
        </div>
        {s.teto && (
          <div>
            {s.teto.rendered && (
              <WavDownload job={s.jobId!} file="teto.wav" download={prefix + ' - Teto.wav'}>
                {pagesMode ? 'Teto 人声试听 WAV' : 'Teto 人声 WAV'} <Download size={13} />
              </WavDownload>
            )}
            <a href={url('vocals.svp')} download={prefix + '.svp'}>
              工程 SVP <Download size={13} />
            </a>
          </div>
        )}
      </div>
      <div className="sd-tabs" ref={editorTabs}>
        {['逐曲赏析', '钢琴卷帘', 'Teto 调声', '分轨下载'].map((t, i) => (
          <button key={t} aria-pressed={i === view} onClick={() => tab(i)} disabled={i===2 && !s.teto}>
            {i === 0 ? <Headphones size={17} /> : i === 1 ? <Piano size={17} /> : i===2 ? <Mic2 size={17}/> : <FileMusic size={17} />}
            {t}
          </button>
        ))}
      </div>
      {!view && analysis && (
        <div className="sd-reading">
          <div>
            {essay && (
              <>
                <h2>{essay[1]}</h2>
                <p>{essay[2]}</p>
              </>
            )}
            <Lyrics lines={analysis.lines||[]} lrc={url('lyrics.lrc')} {...{at,part,playing,listen,toggle}} />
            <div className="sd-listen">
              {turn && (
                <button onClick={() => hear(turn.at - 5)}>
                  <Play size={13} fill="currentColor" />
                  <time>{fmt(turn.at - 5)}</time>对照 {fmt(turn.at)} 前后五秒，
                  {contrast(turn.before, turn.after)}。
                </button>
              )}
              {analysis.reprise && (
                <div className="sd-reprise">
                  {[analysis.reprise.first, analysis.reprise.second].map((n) => (
                    <button key={n} onClick={() => hear(n)}>
                      <Play size={12} />
                      <time>{fmt(n)}</time>
                    </button>
                  ))}
                  <span>比较这两处相似的十秒，听重音与尾音的变化。</span>
                </div>
              )}
            </div>
            <h3>和弦与色彩</h3>
            <div className="sd-colors">
              {colors?.map((c, i) => (
                <button
                  key={c.start}
                  className="sd-chord"
                  aria-pressed={i === color}
                  onClick={() => {
                    chooseColor(i)
                    hear(Math.max(0, c.start - 0.75))
                  }}
                >
                  <time>{fmt(c.start)}</time> {c.chord} <Play size={11} />
                </button>
              ))}
            </div>
            {pitch && (
              <p>
                <strong>
                  {pitch.chord}　{pitch.tones.join(' · ')}
                </strong>
                　{explanation[pitch.quality] || '把旋律和低音分开听，判断这些音是否同时支撑了和弦。'}
              </p>
            )}
            <h3>分轨和弦时间线</h3>
            <div className="sd-chords">
              {(score?.chords || []).map((c, i) => (
                <button
                  key={i}
                  aria-pressed={at >= c.time && at < c.time + c.duration}
                  onClick={() => hear(c.time)}
                >
                  <b>{c.name}</b>
                  <time>{fmt(c.time)}</time>
                </button>
              ))}
            </div>
            <p className="sd-muted">
              和弦条取自分轨音符的大、小三和弦候选。扩展和弦与实时显示来自原曲频谱，两者可能不同。空白处没有足够证据。
            </p>
          </div>
          <div className="sd-measure">
            <h3>
              <Activity size={16} /> 段落听感
            </h3>
            <div className="sd-bars">
              {analysis.sections.map((a, i) => (
                <button
                  key={i}
                  aria-pressed={section === a}
                  onClick={() => hear(a.start)}
                  title={fmt(a.start) + ' · ' + tone(a)}
                  style={{ flex: a.end - a.start }}
                >
                  <i style={{ height: Math.min(100, Math.max(8, 100 + a.db * 2.6)) + '%' }} />
                </button>
              ))}
            </div>
            {section && (
              <>
                <div className="sd-row">
                  <time>
                    {fmt(section.start)} – {fmt(section.end)}
                  </time>
                  <b>{tone(section)}</b>
                </div>
                {[
                  ['低频能量', section.bassPct + '%'],
                  ['频谱重心', section.centroidHz + ' Hz'],
                  ['侧声道能量', section.sidePct + '%'],
                  ['平均电平', section.db + ' dBFS'],
                  ['每秒起音', section.onsetsPerSec + ' 次'],
                ].map(([k, v]) => (
                  <div className="sd-row" key={k}>
                    <span>{k}</span>
                    <b>{v}</b>
                  </div>
                ))}
              </>
            )}
            <p className="sd-muted">
              点击柱形可跳转。低频取 35–160 Hz，侧声道比例反映左右差异。流派与作者气质为听感解读。
            </p>
          </div>
        </div>
      )}
      {view === 1 &&
        (score ? (
          <>
            <div className="sd-monitor">
              <div className="sd-sounds" role="group" aria-label="对照音色">
                <button aria-pressed={part==='original'} onClick={()=>swap('original')}>对照原曲</button>
                <button aria-pressed={part==='midi'&&!plain} onClick={()=>monitor(false)}>本曲采样</button>
                <button aria-pressed={part==='midi'&&plain} onClick={()=>monitor(true)}>纯 MIDI</button>
              </div>
            <button
              className="sd-ab"
              aria-pressed={fragment !== null}
              onClick={() => {
                if (fragment !== null) {
                  repeat(null)
                  return
                }
                const n = Math.min(at, duration - 10)
                setLoop(false)
                repeat(n)
                hear(n)
              }}
            >
              <Repeat size={15} />
              {fragment !== null
                ? '取消片段循环　' + fmt(fragment) + ' – ' + fmt(fragment + 10)
                : '从这里循环听 10 秒'}
            </button>
            </div>
            <MultiRoll score={score} at={at} jump={jump} playing={playing && part==='midi'}
              toggle={()=>part==='midi'?toggle():listen('midi')} muted={muted} onMute={mute} onChange={change}
              audition={(m,id,v)=>getPlayer().audition(m,id,v)}
              onExport={()=>save(prefix+' - 编辑版.mid', new Blob([midi(score)],{type:'audio/midi'}))} />
            <p className="sd-muted">{part==='original'?'正对照原曲。切换音色可在同一位置接着听。':plain?'纯 MIDI 使用独立合成音色，主唱旋律带弯音。':'每个音符触发本曲采样。切到纯 MIDI 可单独核对音高与节奏。'}静音与独奏只影响卷帘回放，导出会保留所有声部。{changed?'切歌前请导出编辑版。':'点音符试听，拖动修改时间或音高。'}</p>
          </>
        ) : (
          <p>正在准备转写结果。</p>
        ))}
      {view===2 && s.teto && <TetoEditor src={url('vocals.svp')} at={at} duration={duration} jump={jump}
        playing={playing && part==='teto'} toggle={()=>part==='teto'?toggle():listen('teto')} title={s.title}
        audition={m=>getPlayer().audition(m)} rendered={s.teto.rendered}/>}
      {view === 3 &&
        (score ? (
          <div className="sd-files">
            <div className="sd-row">
              <h3>对齐起点 · 44.1 kHz</h3>
              <a href={url('score.mid')} download={prefix + '.mid'}>
                多轨 MIDI <Download size={15} />
              </a>
            </div>
            {pagesMode && <p>{wavNotice}</p>}
            <p>
              先解压 ZIP，在 FL Studio 打开 score.mid，选“所有轨道”和“每个轨道创建一个通道”。核对速度为{' '}
              {score.bpm || 120} BPM。把 score 样式放在 Playlist 开头，与 reference.wav 和各声部 WAV
              左侧对齐，关闭拉伸。每次只听总谱、原曲或分轨混音中的一组。{!instrumental&&'人声 MIDI 的弯音范围设为 ±2 半音。'}
            </p>
            {score.tracks.map((t) => (
              <div className="sd-row" key={t.id}>
                <button
                  onClick={()=>{
                    if(t.audioFile)listen(t.id)
                    else {
                      const ids=score.tracks.filter(x=>x!==t).map(x=>x.id)
                      setMuted(ids)
                      listen('midi',Math.max(0,t.notes[0].time-.2))
                      midiPlayer.current?.mute(ids)
                      setView(1)
                    }
                  }}
                >
                  <Play size={14} /> {labels[t.id]}
                </button>
                <small>{t.notes.length} 个音符</small>
                <span style={{ flex: 1 }} />
                {t.id==='double' ? <button onClick={()=>save(prefix+' - double.mid', new Blob([midi(score,t.id)],{type:'audio/midi'}))}>
                    MIDI <Download size={14} />
                  </button> : t.midiFile && (
                  <a href={url(t.midiFile)} download={prefix + ' - ' + t.midiFile}>
                    MIDI <Download size={14} />
                  </a>
                )}
                {t.audioFile && (
                  <WavDownload job={s.jobId!} file={t.audioFile} download={prefix + ' - ' + t.audioFile}>
                    WAV <Download size={14} />
                  </WavDownload>
                )}
              </div>
            ))}
            {opts.filter(([id])=>['backing','arrangement','remix'].includes(id)&&(id!=='remix'||s.teto?.mix)).map(([id,name])=><div className="sd-row" key={id}>
                <button onClick={()=>listen(id)}><Play size={14}/>{name}</button>
                <WavDownload job={s.jobId!} file={id+'.wav'} download={prefix+' - '+name+'.wav'}>
                  WAV <Download size={14}/>
                </WavDownload>
            </div>)}
            {s.teto?.mix && (
              <a href={url('teto-mix.mp3')} download={prefix + ' - Teto.mp3'}>
                下载 Teto 加伴奏试听版 <Download size={15} />
              </a>
            )}
            <p className="sd-muted">
              {score.warnings.join(' ')} {score.tracks.some(t=>t.id==='double')&&'原唱 WAV 包含两层人声，低声部 MIDI 可在卷帘单独试听。'}{!instrumental&&'Synthesizer V 试唱使用分离主唱的旋律和动态，自动假名可能误听，未识别处以连音和元音代唱。'}
            </p>
          </div>
        ) : (
          <p>正在准备文件。</p>
        ))}
      {view===0 && analysis?.comparison && <Compare comparison={analysis.comparison} {...{playing,part,at,listen,toggle}}/>}
    </div>
  )
}
function Sessions() {
  const [songs, setSongs] = useState<Session[]>([]),
    [active, setActive] = useState(songNumber),
    [search, filter] = useState(''),
    [open, setOpen] = useState(false),
    [error, setError] = useState('')
  const [mode, select] = useState('全部')
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true
    const refresh = () =>
      api<Session[]>('sessions')
        .then((x) => {
          if (live) {
            setSongs(x.slice(0,10))
            setError('')
          }
        })
        .catch((e) => {
          if (live) setError(e.message)
        })
    void refresh()
    const id = pagesMode ? undefined : setInterval(refresh, 30000)
    const read = () => setActive(songNumber())
    window.addEventListener('hashchange', read)
    return () => {
      live = false
      clearInterval(id)
      window.removeEventListener('hashchange', read)
    }
  }, [])
  const chosen = songs.find((x) => x.number === active) || songs[0]
  const visible = songs.filter(
    (s) =>
      (mode === '全部' || (mode === '已扒谱' ? s.jobId : s.teto?.rendered)) &&
      [s.title, s.artist, s.style, pad(s.number)]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase().trim()),
  )
  function go(n: number) {
    const address=new URL(location.href)
    if(address.searchParams.has('at')){
      address.searchParams.delete('at')
      history.replaceState(null,'',address)
    }
    location.hash = 'track-' + n
    setActive(n)
    setOpen(false)
  }
  function move(step: number) {
    const list = visible.length ? visible : songs
    const i = list.findIndex((s) => s.number === active)
    go(list[(i + list.length + step) % list.length].number)
  }
  useEffect(() => {
    panel.current?.scrollTo(0, 0)
    document.querySelector('.sd-song[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
  }, [chosen?.number])
  return (
    <div className="sd" style={{ '--mint': '#85ebc4' } as CSSProperties}>
      <div className="sd-top">
        <div className="sd-brand">
          <span>
            <AudioLines size={22} />
          </span>
          SoundDecode
        </div>
        <button className="sd-mobile" onClick={() => setOpen(!open)}>
          <ListMusic size={18} /> 选曲 <ChevronDown size={14} />
        </button>
        <div className="sd-counter">
          <span>
            原曲 <b>{songs.length}</b>
          </span>
          <span>
            分轨 <b>{songs.filter((s) => s.jobId).length}</b>
          </span>
          <span>
            Teto 试唱 <b>{songs.filter((s) => s.teto?.rendered).length}</b>
          </span>
        </div>
        <a href={pagesMode ? './?view=library' : '/?view=library'}>
          <Library size={16} /> 曲库 <ArrowUpRight size={14} />
        </a>
      </div>
      <div className="sd-shell">
        <div className={'sd-left' + (open ? ' sd-open' : '')}>
          <div className="sd-filters">
            <div className="sd-row">
              <h3>
                优先歌单 <small>{visible.length}</small>
              </h3>
              <button className="sd-mobile" onClick={() => setOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <label>
              <Search size={16} />
              <input
                placeholder="搜索歌曲、艺人、风格"
                value={search}
                onChange={(e) => filter(e.target.value)}
              />
              {search && (
                <button aria-label="清空搜索" onClick={() => filter('')}>
                  <X size={15} />
                </button>
              )}
            </label>
            <div className="sd-sort">
              {['全部', '已扒谱', 'Teto'].map((m) => (
                <button key={m} aria-pressed={mode === m} onClick={() => select(m)}>
                  {m}
                </button>
              ))}
            </div>
          </div>
          <div className="sd-catalog">
            {visible.map((s) => (
              <button
                className="sd-song"
                key={s.songId}
                aria-current={s.number === chosen?.number}
                onClick={() => go(s.number)}
              >
                <time>{pad(s.number)}</time>
                <span>
                  <b title={s.title}>{s.title}</b>
                  <small>{s.artist}</small>
                </span>
                {s.number === chosen?.number ? <AudioLines size={17} /> : <time>{fmt(s.duration)}</time>}
              </button>
            ))}
            {!visible.length && <p>{songs.length ? '没有匹配的曲目' : '正在载入歌单…'}</p>}
          </div>
        </div>
        <div className="sd-main" ref={panel}>
          {error && (
            <p className="sd-warn">
              {location.port === '4317' ? (
                <a href={'http://127.0.0.1:4319/?view=sessions' + location.hash}>
                  打开新版分轨与赏析工作室 <ArrowUpRight size={16} />
                </a>
              ) : (
                pagesMode ? '在线曲目载入失败，请刷新页面重试。' : '无法读取分轨歌单，请用项目中的 start.cmd 启动本地服务。'
              )}
            </p>
          )}
          {chosen ? (
            <Desk key={chosen.songId} s={chosen} move={move} />
          ) : error ? null : (
            <div className="sd-load">
              <Music2 size={34} /> {pagesMode ? '正在载入曲目' : '正在读取本地音源'}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
export function mountSessions() {
  createRoot(document.getElementById('root')!).render(<Sessions />)
}
