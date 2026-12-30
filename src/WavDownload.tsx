import { useState, type ReactNode } from 'react'
import { save } from './export'
import { fileUrl, pagesMode } from './types'

export const wavNotice = '单轨 WAV 由在线 MP3 试听音频解码。FL Studio 导入包内保留原始 WAV 分轨。'

async function previewWav(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw new Error('Audio download failed')
  const context = new OfflineAudioContext(2, 1, 44100)
  const audio = await context.decodeAudioData(await response.arrayBuffer())
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i))
  const frameBytes = channels.length * 2
  const dataBytes = audio.length * frameBytes
  const header = new DataView(new ArrayBuffer(44))
  header.setUint32(0, 0x52494646) // RIFF
  header.setUint32(4, 36 + dataBytes, true)
  header.setUint32(8, 0x57415645) // WAVE
  header.setUint32(12, 0x666d7420) // fmt
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true) // PCM
  header.setUint16(22, channels.length, true)
  header.setUint32(24, audio.sampleRate, true)
  header.setUint32(28, audio.sampleRate * frameBytes, true)
  header.setUint16(32, frameBytes, true)
  header.setUint16(34, 16, true)
  header.setUint32(36, 0x64617461) // data
  header.setUint32(40, dataBytes, true)

  // Yield between chunks so the player stays responsive during long exports.
  const parts = [new Blob([header])]
  const frames = 524288
  for (let from = 0; from < audio.length; from += frames) {
    const count = Math.min(frames, audio.length - from)
    const data = new DataView(new ArrayBuffer(count * frameBytes))
    for (let c = 0; c < channels.length; c++) {
      const samples = channels[c]
      for (let i = 0; i < count; i++) {
        const sample = Math.round(samples[from + i] * 32768)
        data.setInt16(i * frameBytes + c * 2, Math.max(-32768, Math.min(32767, sample)), true)
      }
    }
    parts.push(new Blob([data]))
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  return new Blob(parts, { type: 'audio/wav' })
}

type Props = {
  job: string
  file: string
  download: string
  children: ReactNode
  className?: string
}

export function WavDownload({ job, file, download, children, className }: Props) {
  const [state, setState] = useState<'ready' | 'working' | 'failed'>('ready')
  const url = fileUrl(job, file)
  if (!pagesMode)
    return (
      <a className={className} href={url} download={download}>
        {children}
      </a>
    )
  async function exportTrack() {
    setState('working')
    try {
      save(download, await previewWav(url))
      setState('ready')
    } catch {
      setState('failed')
    }
  }
  return (
    <button
      type="button"
      className={className}
      data-wav={new URL(url, document.baseURI).href}
      title={wavNotice}
      aria-live="polite"
      disabled={state === 'working'}
      onClick={exportTrack}
    >
      {state === 'working' ? '正在导出…' : state === 'failed' ? '导出失败，重试' : children}
    </button>
  )
}
