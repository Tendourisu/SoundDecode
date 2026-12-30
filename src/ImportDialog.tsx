import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  AudioLines,
  Check,
  ChevronDown,
  FileAudio2,
  Layers3,
  Loader2,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react'
import { api, type Entry, type Job } from './types'
import {
  buildCandidates,
  fileProblem,
  formats,
  needsVersionCheck,
  searchKey,
  stem,
  uniqueRecording,
  uploadOrder,
} from './importFiles'
import './import.css'

type Props = { target?: Entry; songs: Entry[]; onClose: () => void; onUploaded: (jobs: Job[]) => void }
type Item = {
  key: string
  file: File
  song?: Entry
  title: string
  artist: string
  error?: string
  candidates?: Entry[]
}
type Status = { quick: boolean; separate: boolean }
const credit = (song: Entry) => [song.title, song.artist].filter(Boolean).join(' · ')

export function ImportDialog({ target, songs, onClose, onUploaded }: Props) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const pickerButton = useRef<HTMLButtonElement | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [editing, setEditing] = useState('')
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState('')
  const [dragging, setDragging] = useState(false)
  const [separate, setSeparate] = useState(false)
  const [status, setStatus] = useState<Status | null>()
  const [retry, setRetry] = useState(0)
  const [sending, setSending] = useState(0)
  const busy = sending > 0
  const pending = items.filter((i) => i.candidates?.length).length
  const ready = status?.quick && (!separate || status.separate) && !pending
  const library = useMemo(() => songs.filter((song) => song.id !== 'demo'), [songs])
  const match = useMemo(() => buildCandidates(library), [library])
  const results = useMemo(() => {
    if (!editing) return []
    const key = searchKey(query)
    const suggested = items.find((item) => item.key === editing)?.candidates
    if (!key && suggested?.length) return suggested
    return library
      .filter(
        (song) =>
          !key ||
          searchKey(song.title + song.artist).includes(key) ||
          searchKey(song.artist + song.title).includes(key),
      )
      .slice(0, 12)
  }, [editing, query, library, items])

  useEffect(() => {
    const el = dialog.current!
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    el.showModal()
    return () => {
      el.close()
      document.body.style.overflow = overflow
    }
  }, [])

  useEffect(() => {
    let current = true
    api<Status>('status')
      .then((data) => {
        if (current) setStatus(data)
      })
      .catch(() => {
        if (current) setStatus(null)
      })
    return () => {
      current = false
    }
  }, [retry])

  function addFiles(files: File[]) {
    if (busy || !files.length) return
    if (target && files.length > 1) return setNotice('当前已指定歌曲，请选择一个音频文件。')
    const keys = new Set(target ? [] : items.map((i) => i.key))
    const added: Item[] = []
    const skipped: string[] = []
    for (const file of files) {
      const key = JSON.stringify([file.name, file.size, file.lastModified])
      const error = fileProblem(file) || (keys.has(key) ? '已添加' : '')
      if (error) {
        skipped.push(file.name + ' · ' + error)
        continue
      }
      keys.add(key)
      const options = target ? [target] : match(file.name)
      const song = target ?? uniqueRecording(options)
      added.push({
        key,
        file,
        song,
        candidates: song || !options.length ? undefined : options,
        title: stem(file.name),
        artist: '',
      })
    }
    if (added.length) setItems(target ? added : [...items, ...added])
    setEditing('')
    setNotice(skipped.length ? '已跳过 ' + skipped.length + ' 个文件。' + skipped.slice(0, 3).join('，') : '')
  }

  function update(key: string, patch: Partial<Item>) {
    setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i)))
  }
  function hidePicker() {
    setEditing('')
    pickerButton.current?.focus()
  }
  function choose(key: string, song?: Entry) {
    update(key, { song, candidates: undefined })
    hidePicker()
  }
  async function submit() {
    if (!items.length || busy || !ready) return
    setNotice('')
    setEditing('')
    const jobs: Job[] = []
    const failed: Item[] = []
    for (const item of uploadOrder(items)) {
      setSending(jobs.length + failed.length + 1)
      const { file, song } = item
      const params = new URLSearchParams({
        title: song?.title ?? item.title.trim(),
        artist: song?.artist ?? item.artist.trim(),
        songId: song?.id ?? '',
        filename: file.name,
        separate: separate ? '1' : '0',
      })
      try {
        jobs.push(await api<Job>('jobs?' + params, file))
      } catch (error) {
        failed.push({ ...item, error: error instanceof Error ? error.message : '导入失败，请重试。' })
      }
    }
    setSending(0)
    setItems(failed)
    if (jobs.length) onUploaded(jobs)
    if (!failed.length) onClose()
    else setNotice('已提交 ' + jobs.length + ' 首，剩余 ' + failed.length + ' 首可重试。')
  }

  return (
    <dialog
      className="imp-dialog"
      ref={dialog}
      aria-labelledby={id + '-title'}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) editing ? hidePicker() : onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
      onDragOver={(event) => {
        event.preventDefault()
        if (!busy) setDragging(true)
      }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))
          setDragging(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        setDragging(false)
        addFiles([...event.dataTransfer.files])
      }}
    >
      <div className="imp-panel">
        <div className="imp-head">
          <div>
            <h2 id={id + '-title'}>{target ? '关联本地音频' : '导入本地音频'}</h2>
            <p>{target ? credit(target) : '按文件名匹配曲库，未匹配的音频将新建为本地项目。'}</p>
          </div>
          <button className="icon" type="button" aria-label="关闭导入窗口" disabled={busy} onClick={onClose}>
            <X size={19} />
          </button>
        </div>
        <div className="imp-body">
          <input
            hidden
            ref={input}
            type="file"
            accept={formats}
            multiple={!target}
            onChange={(e) => {
              addFiles(Array.from(e.currentTarget.files ?? []))
              e.currentTarget.value = ''
            }}
          />
          <button
            className="imp-drop"
            type="button"
            disabled={busy}
            autoFocus
            data-active={dragging}
            data-compact={!!items.length}
            onClick={() => input.current?.click()}
          >
            <Upload size={items.length ? 17 : 24} />
            <span>{items.length ? (target ? '更换音频' : '继续添加音频') : '拖入音频，或点击选择文件'}</span>
            {!items.length && <small>WAV、FLAC、MP3、M4A 等{target ? '' : '，支持多选'}</small>}
          </button>
          <p className="imp-limits">单个文件不超过 256 MiB，时长 0.25 秒至 15 分钟。</p>
          {target && needsVersionCheck(target) && (
            <p className="imp-alert">本发行包含多种语言版本，请核对录音语言和专辑曲序。</p>
          )}
          {pending > 0 && (
            <p className="imp-alert" role="alert">
              {pending} 个文件有同名或语言版本疑问，请点开对应行核对歌曲，也可以选择新建本地项目。
            </p>
          )}
          {notice && (
            <p className="imp-alert" role="alert">
              {notice}
            </p>
          )}
          {!!items.length && (
            <ul className="imp-list" aria-label="待导入的音频">
              {items.map((item) => (
                <li key={item.key}>
                  <div className="imp-file">
                    <FileAudio2 size={17} />
                    <strong title={item.file.name}>{item.file.name}</strong>
                    <small>{(item.file.size / 1048576).toFixed(1)} MiB</small>
                    <button
                      className="icon"
                      type="button"
                      aria-label={'移除 ' + item.file.name}
                      disabled={busy}
                      onClick={() => {
                        setItems(items.filter((i) => i !== item))
                        if (editing === item.key) setEditing('')
                      }}
                    >
                      <X size={15} />
                    </button>
                  </div>
                  {!target && (
                    <button
                      type="button"
                      className="imp-owner"
                      disabled={busy}
                      aria-expanded={editing === item.key}
                      aria-label={
                        item.file.name +
                        ' · 更改关联 · ' +
                        (item.song ? credit(item.song) : item.candidates ? '请核对版本' : '新建本地项目')
                      }
                      onClick={(event) => {
                        pickerButton.current = event.currentTarget
                        setEditing(editing === item.key ? '' : item.key)
                        setQuery('')
                      }}
                    >
                      {item.song ? <Check size={15} /> : <Plus size={15} />}
                      <span>
                        {item.song
                          ? '已关联 · ' + credit(item.song)
                          : item.candidates
                            ? '请核对版本 · ' + item.candidates[0].title
                            : '新建本地项目'}
                      </span>
                      <ChevronDown size={15} />
                    </button>
                  )}
                  {editing === item.key && (
                    <div className="imp-picker">
                      <label>
                        <Search size={15} />
                        <input
                          autoFocus
                          type="search"
                          value={query}
                          aria-label="搜索曲库"
                          onChange={(event) => setQuery(event.target.value)}
                          placeholder="搜索歌名或艺人"
                        />
                      </label>
                      <div className="imp-results">
                        <button type="button" onClick={() => choose(item.key)}>
                          <Plus size={15} />
                          新建本地项目
                        </button>
                        {results.map((song) => (
                          <button type="button" key={song.id} onClick={() => choose(item.key, song)}>
                            <span>
                              {credit(song)}
                              {song.album && ' · ' + song.album}
                            </span>
                            {item.song?.id === song.id && <Check size={15} />}
                          </button>
                        ))}
                        {!results.length && <small>没有匹配的曲目</small>}
                      </div>
                    </div>
                  )}
                  {!item.song && editing !== item.key && (
                    <div className="imp-fields">
                      <input
                        aria-label={item.file.name + ' 的歌名'}
                        disabled={busy}
                        value={item.title}
                        maxLength={300}
                        onChange={(e) => update(item.key, { title: e.target.value })}
                        placeholder="歌名"
                      />
                      <input
                        aria-label={item.file.name + ' 的艺人'}
                        disabled={busy}
                        value={item.artist}
                        maxLength={300}
                        onChange={(e) => update(item.key, { artist: e.target.value })}
                        placeholder="艺人（选填）"
                      />
                    </div>
                  )}
                  {item.error && <p className="imp-alert">{item.error}</p>}
                </li>
              ))}
            </ul>
          )}
          <fieldset className="imp-method" disabled={busy}>
            <legend>分析方式</legend>
            <div className="imp-options">
              <label>
                <input type="radio" name={id} checked={!separate} onChange={() => setSeparate(false)} />
                <AudioLines size={18} />
                <strong>快速分析</strong>
                <small>估算节奏、和弦和音符，按音区生成 MIDI。</small>
              </label>
              <label>
                <input
                  type="radio"
                  name={id}
                  checked={separate}
                  disabled={!status?.separate}
                  onChange={() => setSeparate(true)}
                />
                <Layers3 size={18} />
                <strong>四轨分离</strong>
                <small>
                  {status && !status.separate
                    ? '未安装分轨模型'
                    : '分离人声、鼓、贝斯和其他伴奏，逐轨转写，耗时较长。'}
                </small>
              </label>
            </div>
          </fieldset>
          {status === undefined ? (
            <p role="status" className="imp-limits">
              正在检查本机引擎…
            </p>
          ) : (
            !status?.quick && (
              <p role="alert" className="imp-alert">
                {status === null ? '无法连接本机引擎。' : '请先安装本机转写模型。'}
                <button
                  type="button"
                  onClick={() => {
                    setStatus(undefined)
                    setRetry((n) => n + 1)
                  }}
                >
                  重新检查
                </button>
              </p>
            )
          )}
        </div>
        <div className="imp-foot">
          <small role="status">
            {busy
              ? '正在提交 ' + sending + ' / ' + items.length
              : items.length > 1
                ? '按歌曲优先级依次提交'
                : '仅在本机处理'}
          </small>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!items.length || busy || !ready}
            onClick={submit}
          >
            {busy && <Loader2 className="imp-spinner" size={16} />}
            {busy ? '提交中' : items.length > 1 ? '分析 ' + items.length + ' 首' : '开始分析'}
          </button>
        </div>
      </div>
    </dialog>
  )
}
