import assert from 'node:assert/strict'
import test from 'node:test'
import { classifySong, explainSong, genreOptions, glossaryFor } from '../src/musicology.ts'

test('曲目导读中的术语会进入词典，避免把歌手名识别为节奏重音', () => {
  const terms = glossaryFor('重音テト用元音练习，听 Jersey Club 里的底鼓和侧链压缩。').map((v) => v.term)
  for (const word of ['元音', 'Jersey Club', '底鼓', '侧链压缩']) assert.ok(terms.includes(word))
  assert.ok(!terms.includes('重音'))
  assert.deepEqual(
    glossaryFor('唱出重音').map((v) => v.term),
    ['重音'],
  )
})

const song = { title: '练习片段', artist: '演示' }
const note = (time: number, midi: number) => ({ time, midi, duration: 0.2, velocity: 0.8 })

test('只从可解释的元数据取线索，陌生标题、语言和用途不决定曲风', () => {
  for (const title of ['House of Cards', 'Jersey', 'Popcorn', '東京の夜', 'Rock Star', 'This Is a Trap']) {
    const c = classifySong({ ...song, title }, ['我喜欢的音乐', '通勤', '学唱', 'Playlist'])
    assert.equal(c.genre, '待分类')
    assert.equal(c.confidence, '未知')
    assert.deepEqual(c.tags, [])
  }
})

test('歌曲标签优先，细分类保留，宽泛标签也可查', () => {
  const c = classifySong({ ...song, genres: ['Electronic', 'Jersey Club', 'jersey-club'] }, ['J-Pop'])
  assert.equal(c.genre, 'Jersey Club')
  assert.equal(c.confidence, '高')
  assert.ok(c.tags.includes('电子'))
  assert.equal(c.tags.filter((t) => t === 'Jersey Club').length, 1)
  assert.match(c.evidence[0]!, /歌曲标签/)
})

test('兼容歌单分隔符与多语言标签，允许细分风格优先', () => {
  for (const [label, genre] of [
    ['J~pop_1', '日系流行'],
    ['日系电', '电子'],
    ['日系摇滚', '日系摇滚'],
    ['Jersey club', 'Jersey Club'],
    ['术力口', '合成歌声'],
    ['V家曲', '合成歌声'],
    ['ボカロ', '合成歌声'],
    ['Drum & Bass', 'Drum & Bass'],
    ['Ｒ＆Ｂ', 'R&B'],
    ['Hip-Hop', 'Hip-Hop'],
    ['Future Bass', 'Future Bass'],
    ['K-pop', '韩系流行'],
    ['City Pop', 'City Pop'],
    ['UKG', 'UK Garage'],
  ] as const) {
    const c = classifySong(song, [label])
    assert.equal(c.genre, genre, label)
    assert.equal(c.confidence, '中')
    assert.match(c.evidence[0]!, /歌单/)
  }
  assert.equal(classifySong(song, ['电子', 'Jersey club']).genre, 'Jersey Club')
  assert.equal(classifySong(song, ['Jersey club', '电子']).genre, 'Jersey Club')
})

test('曲名里的明确风格混音才作为证据，艺人只能提供低置信线索', () => {
  assert.equal(classifySong({ ...song, title: '练习 (Jersey Club Remix)' }).genre, 'Jersey Club')
  const c = classifySong({ ...song, artist: 'YOASOBI' })
  assert.equal(c.confidence, '低')
  assert.equal(c.genre, '日系流行')
  assert.equal(classifySong({ ...song, artist: 'Like YOASOBI' }).genre, '待分类')
  assert.equal(classifySong({ ...song, artist: 'Yunomi' }, ['Jersey club']).genre, 'Jersey Club')
  const synth = classifySong({ ...song, artist: 'DECO*27 / 初音ミク', genres: ['J-Rock'] })
  assert.equal(synth.genre, '日系摇滚')
  assert.ok(synth.tags.includes('合成歌声'))
})

test('无音频时明确标出学习提示，不生成虚构测量或和弦', () => {
  const guide = explainSong(song, classifySong(song, ['Jersey Club']))
  assert.match(guide.summary, /未分析音频/)
  assert.match(guide.sections[0]!.body, /底鼓/)
  assert.ok(guide.glossary.some((g) => g.term === '底鼓'))
  assert.doesNotMatch(JSON.stringify(guide), /\d\d:\d\d|本曲使用/)
})

test('鼓和低音对齐、和弦共同音、频谱与段落比较均来自传入的分析', () => {
  const analysis = {
    duration: 16,
    bpm: 120,
    key: 'A minor',
    chords: [
      { time: 0, duration: 2, name: 'Am' },
      { time: 2, duration: 2, name: 'C' },
    ],
    tracks: [
      { name: '鼓', instrument: 'drums', notes: [0, 1, 2, 3, 9, 10].map((t) => note(t, 36)) },
      { name: '低音', instrument: 'bass', notes: [0, 1.02, 2, 3.5].map((t) => note(t, 45)) },
      { name: '人声', instrument: 'vocals', notes: [0, 1, 2, 3, 4, 5, 6, 7].map((t) => note(t, 72)) },
    ],
    features: { lowEnergyRatio: 0.42, highEnergyRatio: 0.08, dynamicRangeDb: 9.5 },
  }
  const before = JSON.stringify(analysis)
  const guide = explainSong(song, classifySong(song), analysis)
  const text = JSON.stringify(guide)
  assert.match(text, /120 BPM/)
  assert.match(text, /A 小调/)
  assert.match(text, /75%/)
  assert.match(text, /Am.*C.*共同音.*C、E/)
  assert.match(text, /42%/)
  assert.match(text, /00:08/)
  assert.doesNotMatch(text, /NaN|undefined|Infinity/)
  assert.equal(JSON.stringify(analysis), before)
})

test('保守处理空值、异常指标和仅有鼓轨的数据', () => {
  const guide = explainSong(song, classifySong(song), {
    bpm: NaN,
    key: null,
    features: { keyConfidence: 0, lowEnergyRatio: Infinity },
    tracks: [{ name: '鼓', instrument: 'drums', notes: [note(0, 36)] }],
    chords: [{ name: 'N', time: 0, duration: 2 }],
  })
  assert.doesNotMatch(JSON.stringify(guide), /NaN|undefined|Infinity|C2|N 和弦|0 BPM/)
  assert.ok(guide.sections.length >= 2)
})

test('同一 Jersey Club 标签下，等距与错落的底鼓有不同的听辨提示', () => {
  const c = classifySong(song, ['Jersey Club'])
  const guide = (times: number[]) =>
    explainSong(song, c, {
      bpm: 120,
      tracks: [{ name: '鼓', instrument: 'drums', notes: times.map((t) => note(t, 36)) }],
    })
      .sections.map((s) => s.body)
      .join('')
  assert.match(guide([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]), /底鼓间隔.*100%.*一拍.*等距/)
  assert.match(guide([0, 0.5, 0.75, 1, 2, 2.5, 2.75, 3]), /底鼓间隔.*短间隔/)
})

test('混音后缀、次标签、混合风格与互相冲突的歌单', () => {
  const c = classifySong({ ...song, title: '练习 – Jersey Club Edit', artist: '23.exe / 初音ミク' })
  assert.equal(c.genre, 'Jersey Club')
  assert.ok(c.tags.includes('电子'))
  assert.ok(c.tags.includes('合成歌声'))
  assert.equal(classifySong(song, ['Kawaii Future Bass']).genre, 'Kawaii Future Bass')
  assert.equal(classifySong(song, ['非电音']).genre, '待分类')
  assert.equal(classifySong(song, ['Jersey Club', 'House']).confidence, '低')
})

test('曲风选项可往返，所有可选风格都有听辨方法', () => {
  assert.equal(new Set(genreOptions).size, genreOptions.length)
  for (const genre of genreOptions) {
    const c = classifySong({ ...song, genres: [genre] })
    assert.equal(c.genre, genre)
    assert.ok(explainSong(song, c).sections[0]?.listenFor)
  }
})

test('发行资料需要同时命中艺人与专辑，歌单和艺人线索分别保留', () => {
  assert.equal(classifySong({ ...song, album: 'Hello' }).genre, '待分类')
  const release = classifySong({ ...song, album: 'Hello', artist: 'Furui Riho' }, ['日系摇滚'])
  assert.equal(release.genre, 'R&B')
  assert.match(release.evidence[0]!, /Apple Music/)
  assert.ok(release.tags.includes('日系摇滚'))
  const artist = classifySong({ ...song, artist: 'beignet' }, ['日系电'])
  assert.equal(artist.genre, 'Future Bass')
  assert.equal(artist.confidence, '低')
  assert.ok(artist.tags.includes('电子'))
  assert.equal(classifySong({ ...song, artist: 'beignet' }, ['Jersey Club']).genre, 'Jersey Club')
})

test('使用人声轨中的实际长音定位，不由钢琴音符推断唱法', () => {
  const c = classifySong({ ...song, genres: ['Synth Pop'] })
  assert.equal(c.genre, '电子流行')
  const guide = (instrument: string) =>
    explainSong(song, c, {
      tracks: [{ name: instrument, instrument, notes: [{ ...note(13.4, 72), duration: 1.4 }] }],
    })
  assert.match(JSON.stringify(guide('vocals')), /00:13.*C5.*1.4 秒/)
  assert.doesNotMatch(JSON.stringify(guide('piano')), /00:13/)
})
