import type { Entry, Score, Track } from './types'
import type { SongExplanation } from './musicology'
export const demo: Entry = {
  id: 'demo',
  title: '落日航线',
  artist: 'SoundDecode',
  duration: 60,
  coverUrl: '/twilight.png',
  liked: false,
  priority: 0,
  playlistIds: [],
  folders: [],
  priorityReasons: [],
  style: { genre: '电子流行', tags: ['Synth Pop', '原创示例'], confidence: '高', evidence: ['原创编曲'] },
}
const beat = 60 / 128
export const bar = beat * 4
const voicings: Record<string, number[]> = {
  Dmaj9: [38, 54, 57, 61, 64],
  E6: [40, 56, 59, 61, 64],
  'C♯m7': [37, 52, 56, 59, 64],
  'F♯m7': [42, 52, 57, 61, 66],
  Bm7: [35, 54, 57, 59, 62],
  E7: [40, 52, 56, 59, 62],
  Amaj9: [33, 52, 56, 59, 61],
  A6: [33, 52, 54, 57, 61],
  Dmaj7: [38, 54, 57, 61, 62],
  'C♯7': [37, 53, 56, 59, 61],
  Esus4: [40, 52, 57, 59, 64],
  A: [33, 52, 57, 61, 64],
}
const first = ['Dmaj9', 'E6', 'C♯m7', 'F♯m7', 'Bm7', 'E7', 'Amaj9', 'A6']
const second = ['Dmaj9', 'E6', 'C♯7', 'F♯m7', 'Bm7', 'Esus4', 'E7', 'Amaj9']
const prog = [
  ...first,
  ...second,
  'F♯m7',
  'C♯m7',
  'Dmaj7',
  'A6',
  'Bm7',
  'Dmaj9',
  'Esus4',
  'E7',
  ...first.slice(0, 7),
  'A',
]
const melody = [
  [76, 73, 69, 71, 73],
  [71, 73, 76, 80],
  [76, 73, 68, 71],
  [69, 73, 76, 73, 69],
  [71, 66, 69, 73, 71],
  [68, 71, 74, 73],
  [71, 73, 76, 80, 76],
  [73, 71, 69],
  [81, 80, 76, 73, 76],
  [80, 76, 71, 73, 76],
  [77, 80, 83, 80],
  [81, 76, 73, 69],
  [74, 78, 76, 73, 71],
  [76, 81, 83, 81],
  [80, 76, 74, 71],
  [73, 76, 69],
  [69, 68, 66],
  [64, 68, 71, 68],
  [66, 69, 73],
  [71, 69, 64],
  [66, 71, 74, 73],
  [69, 73, 76, 78],
  [81, 76, 71, 76],
  [80, 83, 80, 76, 74],
  [76, 73, 69, 71, 73],
  [71, 73, 76, 80],
  [83, 80, 76, 73, 71],
  [69, 73, 76, 78, 81],
  [78, 74, 71, 73, 74],
  [76, 74, 71, 68],
  [69, 73, 76, 80, 83],
  [81],
]
function arrange(): Score {
  const tracks: Track[] = ['铃音主旋律', '电钢琴', '合成贝斯', '琶音合成器', '电子鼓组'].map((name, i) => {
    const id = ['lead', 'piano', 'bass', 'arp', 'drums'][i]
    return { id, name, instrument: id, notes: [] }
  })
  for (let b = 0; b < prog.length; b++) {
    const [root, ...chord] = voicings[prog[b]]
    const quiet = b < 4 || (b >= 16 && b < 20),
      end = b === 31
    function hit(t: number, at: number, midi: number, d: number, v: number) {
      tracks[t].notes.push({ time: (b * 4 + at) * beat, duration: beat * d, midi, velocity: v })
    }
    const phrase = melody[b]
    const starts =
      phrase.length === 5
        ? b % 2
          ? [0, 0.75, 1.5, 2, 3.25]
          : [0, 0.5, 1.5, 2.75, 3.5]
        : phrase.length === 4
          ? [0.25, 1, 2, 2.5]
          : [0, 1.5, 2.25]
    phrase.forEach((pitch, i) => {
      const at = starts[i],
        d = i === phrase.length - 1 ? 4 - at : starts[i + 1] - at
      hit(0, at, pitch, d * 0.82, 0.71 + (i % 2 ? -0.1 : 0.04))
    })
    chord.forEach((n, i) => {
      hit(1, i * 0.018, n, end ? 3.92 : quiet ? 3.68 : 1.24, 0.54 - i * 0.03)
      if (!quiet && !end) {
        hit(1, 1.5 + i * 0.008, n, 0.74, 0.38)
        hit(1, 2.75 + i * 0.014, n, 1.03, 0.48)
      }
    })
    if (b >= 2) {
      hit(2, 0, root, quiet || end ? 3.65 : 1.24, 0.82)
      if (!quiet && !end) {
        hit(2, 1.5, root + 12, 0.34, 0.54)
        hit(2, 2, root, 0.57, 0.7)
        hit(2, 2.75, root + 7, 0.45, 0.56)
        hit(2, 3.5, root, 0.36, 0.63)
      }
    }
    if (((b >= 8 && b < 16) || b >= 20) && !end) {
      const pat = b % 2 ? [3, 2, 0, 1, 2, 1, 3, 1] : [0, 2, 1, 3, 2, 0, 3, 1]
      pat.forEach((i, j) => hit(3, j * 0.5 + 0.125, chord[i] + 12, 0.23, j % 2 ? 0.34 : 0.24))
    }
    if (!quiet && !end) {
      const kicks = b % 4 === 3 ? [0, 1.5, 2, 2.75, 3.5] : [0, 1.5, 2, 2.75]
      kicks.forEach((t) => hit(4, t, 36, 0.26, 0.88))
      for (const t of [1, 3]) hit(4, t, 38, 0.24, 0.72)
      for (let t = 0; t < 4; t += 0.5) hit(4, t, t === 3.5 && b % 2 ? 46 : 42, 0.15, t % 1 ? 0.42 : 0.22)
      if (b % 4 === 3) for (const t of [3.25, 3.75]) hit(4, t, 38, 0.16, 0.31)
    } else if (b === 3 || b === 19) {
      for (let i = 0; i < 4; i++) hit(4, 3 + i / 4, 38, 0.15, 0.25 + 0.12 * i)
    } else if (end) hit(4, 0, 36, 0.3, 0.71)
  }
  tracks.forEach((t) => t.notes.sort((a, b) => a.time - b.time))
  return {
    mode: 'demo',
    duration: bar * 32,
    bpm: 128,
    key: 'A major',
    tracks,
    chords: prog.map((name, i) => ({ time: i * bar, duration: bar, name })),
    warnings: [],
  }
}
export const original = arrange()
export const moments = [0, 4, 8, 10, 16, 24]
export const lesson: SongExplanation = {
  summary:
    '为什么前奏像悬在空中，鼓一进来就有了往前走的劲？这首一分钟的电子流行练习曲始终保持每分钟 128 拍。试着听下面六处变化，你会发现，推动音乐的是每一层声音进来的时机。',
  sections: [
    {
      title: '亮而柔和的开头',
      body: '第一小节的电钢琴从低到高弹出 F♯、A、C♯、E。这里贝斯还没进入，若补上省略的根音 D，就得到 Dmaj9。最上方的 E 和第一颗铃音同名，主旋律像是从和弦里自然浮了出来。第二小节换成 E6，C♯ 和 E 仍然留在原位，所以换和弦时有连贯感。',
      listenFor: '先独听电钢琴，再加回铃音。比较持续的和声和短促的旋律。',
    },
    {
      title: '同一个速度，突然有了弹跳感',
      body: '第 5 小节，底鼓落在第 1 拍、第 2 拍后半、第 3 拍和第 3 拍的最后四分之一处。每次都有贝斯和它同时起音。再听军鼓，它稳定地落在第 2、4 拍。一个声部稳住拍子，另两个声部在拍子之间跳跃，这就是切分带来的推动力。',
      listenFor: '独听鼓组，用手匀速拍四下。再加回贝斯，听第 2 拍之后紧挨着的两下。',
    },
    {
      title: '让高音穿过缝隙',
      body: '第 9 小节开始，琶音合成器把和弦拆成一颗颗短音。它每半拍弹一次，但整体晚了八分之一拍，约 59 毫秒。鼓和铃音先响，短音随后跟上。电子流行里常用这种方法让声部有前后层次。',
      listenFor: '静音琶音再恢复，比较高频的闪烁感。试着在 FL Studio 中把这条轨道整体向左挪 59 毫秒。',
    },
    {
      title: '一个变化音让下一步更确定',
      body: '第 3 小节是 C♯m7。相同的位置到了第 11 小节，电钢琴把 E 升到 E♯，也就是键盘上的 F，变成 C♯7。这个临时升高的音靠近 F♯，让后面的 F♯m7 听起来更像一次落地。',
      listenFor: '把第 3、11 小节各听两次，关注相同低音上的明暗差别。',
    },
    {
      title: '给耳朵留出空间',
      body: '第 17 小节暂时拿掉鼓和琶音，电钢琴改成长音，旋律也移向低处。到了第 20 小节末，四下渐强的军鼓像倒数一样，把接下来重新出现的节奏衬得更重。',
      listenFor: '看卷帘里哪两行突然留白。自己编曲时，也可以把副歌前四小节最忙的两轨暂时静音。',
    },
    {
      title: '回到熟悉的旋律',
      body: '第 25 小节重新使用开头的旋律和和声，下面却有鼓、贝斯和琶音支撑。最后一小节只留下一个长长的高音 A，低音也停在 A，钢琴回到简单的 A 大三和弦。减少变化音，让句子有明确的句号。',
      listenFor: '直接对照第 1 和第 25 小节。用同一段旋律，试着只靠加减伴奏写两个段落。',
    },
  ],
  glossary: [
    { term: 'BPM', definition: '每分钟有多少拍。128 BPM 时，每一拍约 0.47 秒。' },
    { term: '小节', definition: '拍子的分组。这首曲子每四拍一小节，约 1.88 秒。' },
    { term: '和弦', definition: '几个音一起响。最下面的音会影响你对整组音的感受。' },
    { term: '琶音', definition: '把和弦里的音按顺序一个个弹出来。' },
    { term: '切分', definition: '把重音放在通常较弱的位置，产生推拉感。' },
    { term: '声部', definition: '可以单独跟唱或跟拍的一层音乐，比如低音线或旋律。' },
  ],
}
