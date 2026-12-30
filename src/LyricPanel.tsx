import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Download, Mic2, Pause, Play, TextQuote } from 'lucide-react'
import { fmt } from './types'

export type LyricLine = {start:number;end:number;text:string;source:string}
type Test = {score:number;measures:{label:string;value:number}[]}
export type Comparison = {voice?:Test;arrangement:Test;mix?:Test;description:string}
type Playback = {at:number;playing:boolean;part:string;listen:(part:string,at?:number)=>void;toggle:()=>void}

export function Lyrics({lines,at,playing,part,listen,toggle,lrc}:Playback & {lines:LyricLine[];lrc:string}) {
  const box=useRef<HTMLDivElement>(null)
  const [follow,setFollow]=useState(true)
  const active=lines.findIndex(l=>l.start<=at && at<l.end)
  const next=lines.findIndex(l=>l.start>at)
  const cursor=active>=0?active:next
  useEffect(()=>{
    if(!follow||cursor<0||!box.current)return
    const el=box.current.children[cursor] as HTMLElement
    if(el)box.current.scrollTo({top:Math.max(0,el.offsetTop-(box.current.clientHeight-el.offsetHeight)*.44),behavior:playing?'smooth':'instant'})
  },[cursor,follow,playing])
  if(!lines.length)return <div className="sd-lyrics sd-empty-lines"><TextQuote size={17}/> 纯器乐 · 没有可跟读的歌词</div>
  return <section className="sd-lyrics">
    <div className="sd-lyric-head">
      <h3><TextQuote size={18}/> 歌词跟听</h3>
      <span>{lines[0].source==='听写'?'分段听写稿':'自动听写稿'} · {lines.length} 句</span>
      <button aria-pressed={follow} onClick={()=>setFollow(!follow)}>跟随播放</button>
      <a href={lrc} download="lyrics.lrc"><Download size={14}/>LRC</a>
    </div>
    <div className="sd-lyric-scroll" ref={box} onWheel={()=>setFollow(false)} onTouchMove={()=>setFollow(false)}>
      {lines.map((l,i)=><button key={i} aria-current={active===i} data-next={active<0&&next===i} onClick={()=>listen(part,l.start)}>
        <time>{fmt(l.start)}</time><span lang="ja">{l.text}</span>{l.source==='存疑'&&<small>待校</small>}{active===i&&<Mic2 size={15}/>}
      </button>)}
    </div>
    <div className="sd-lyric-controls">
      <button className="sd-mini-play" onClick={toggle} aria-label={playing?'跟听暂停':'跟听播放'}>{playing?<Pause size={14}/>:<Play size={14}/>}</button>
      {[['original','原曲'],['vocals','原唱'],['teto','Teto'],['backing','分离伴奏'],['arrangement','重放编曲']].map(([k,v])=>
        <button key={k} aria-pressed={part===k} onClick={()=>listen(k)}>{v}</button>)}
      <time>{fmt(at)}</time>
    </div>
    <div className="sd-lyric-note">点击歌词从该句试听，切换声部会保留时间。按本地录音听写，连读、外来词和叠唱可能有误，空白处可能有未识别的歌声。</div>
  </section>
}

export function Compare({comparison,playing,part,at,listen,toggle}:Playback & {comparison:Comparison}){
  const [open,setOpen]=useState(false)
  const [pin,setPin]=useState(0)
  const pairs=[
    ['voice','人声','vocals','分离原唱','teto','Teto 独唱'],
    ['arrangement','编曲','backing','分离伴奏','arrangement','重放编曲'],
    ['mix','合听','original','原曲','remix','Teto + 重放编曲'],
  ] as const
  return <details className="sd-compare" onToggle={e=>{setOpen(e.currentTarget.open);setPin(at)}}>
    <summary>展开校听记录 <ChevronDown size={15}/></summary>
    {open&&<>
      <div className="sd-match-head"><h3>辨识度参考</h3>
        <button onClick={()=>setPin(at)}>把 {fmt(at)} 设为对照起点</button>
        <button onClick={toggle}>{playing?'暂停对照':'继续播放'}</button>
      </div>
      <p>点 A 或 B 从 {fmt(pin)} 开始听同一段。下方分数基于已导出的全曲，网页草稿不会改变结果。</p>
      {pairs.map(([key,title,a,an,b,bn])=>{
        const result=comparison[key]
        return result?<div className="sd-match-row" key={key}>
          <div><b>{title}</b><span>{result.score}<small> / 100</small></span></div>
          <div>{result.measures.map(m=><span key={m.label}>{m.label} {m.value}</span>)}</div>
          <div><button aria-pressed={part===a} onClick={()=>listen(a,pin)}>A　{an}</button><button aria-pressed={part===b} onClick={()=>listen(b,pin)}>B　{bn}</button></div>
        </div>:null
      })}
      <p>编曲按转写音符，从本曲分轨取相应的鼓击与谐波重放。它沿用了原录音的音色，分数会受采样相似性的影响。{comparison.description}</p>
    </>}
  </details>
}
