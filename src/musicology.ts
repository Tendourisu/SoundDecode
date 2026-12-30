/** Offline listening notes. The classifier never reads audio or invents audio measurements. */
export type SongMetadata = {
  title: string
  artist: string
  album?: string
  genres?: readonly string[]
}
export type Classification = {
  genre: string
  confidence: '高' | '中' | '低' | '未知'
  evidence: string[]
  tags: string[]
}
type Note = { time: number; duration: number; midi: number; velocity?: number }
type Part = { name: string; instrument?: string; id?: string; audioFile?: string; notes: readonly Note[] }
type Chord = { time: number; duration: number; name: string }
type Features = {
  beatConfidence?: number | null
  keyConfidence?: number | null
  lowEnergyRatio?: number | null
  highEnergyRatio?: number | null
  dynamicRangeDb?: number | null
  onsetRate?: number | null
  spectralCentroidHz?: number | null
  rmsDb?: number | null
  waveform?: readonly number[]
}
export type AudioAnalysis = {
  duration?: number
  bpm?: number | null
  key?: string | null
  tracks?: readonly Part[]
  chords?: readonly Chord[]
  features?: Features | null
}
export type CompareAction = {
  label: string
  time: number
  tracks?: string[]
  audioFile?: string
}
type Section = {
  title: string
  body: string
  listenFor?: string
  time?: number
  bar?: number
  compare?: CompareAction[]
}
export type SongExplanation = {
  summary: string
  sections: Section[]
  glossary: { term: string; definition: string }[]
}

// More specific terms go first. Latin word boundaries prevent matches like "trap" in "soundtrap".
type Lesson = [genre: string, aliases: RegExp, idea: string, exercise: string]
const lessons: Lesson[] = [
  [
    'Jersey Club',
    /\bjersey\s*club\b|泽西俱乐部|泽西舞曲/,
    'Jersey Club 常见速度约 130–140 BPM，弹跳感常来自不均匀的底鼓间隔。几下紧挨的低鼓把身体往前推，随后的空隙又让脚步落稳。把人声切成短音节，插在鼓声空隙里，就能做出一问一答的节奏。',
    '脚下保持均匀四拍，手只模仿低沉的鼓声。注意手和脚在哪几下分开，又在哪里碰头。',
  ],
  [
    'Drum & Bass',
    /\b(?:dnb|d\s*&\s*b|drum\s*(?:&|and|n)\s*bass|d\s*n\s*b)\b|鼓打贝斯/,
    '快速且错落的鼓点与延续较久的低音可以给出两种速度感。鼓声里细碎的轻击连接主重音，低音则可以跨过好几下鼓声。',
    '先跟着低音慢慢点头，再用指尖补上快速的鼓声。试着只删掉轻击，听节奏是否变得更直。',
  ],
  [
    'UK Garage',
    /\b(?:uk\s*garage|ukg|2\s*step)\b|英式车库/,
    '这种舞曲常把相邻两个短音的间隔处理成长短不一，产生摇摆感。底鼓偶尔空掉一拍，可以把耳朵引向反拍上的细碎鼓声。',
    '保持大拍均匀，哼出两拍之间的小音符。试着把它们均分，再把后一个稍微拖迟。',
  ],
  [
    'Kawaii Future Bass',
    /\bkawaii\s*(?:future\s*)?bass\b|カワイイベース/,
    '可以对照两层合成器。短而亮的高音听起来像小颗粒，下面宽而起伏的和弦把它们托住。让高音在和弦暂时收小的位置出现，会显得格外清楚。',
    '在高音最密的地方听底鼓。试着缩短高音的尾巴，比较它和下一下鼓声相接时的清晰度。',
  ],
  [
    'Future Bass',
    /\bfuture\s*bass\b|未来贝斯/,
    '宽厚的合成器和弦能像呼吸一样起伏。可以让底鼓触发侧链压缩，鼓响时和弦音量短暂收小，随后恢复。再让高频一起变亮，就能把一整块和声变成节奏。',
    '听鼓声之后和弦是否逐渐浮上来。做练习时先保持一个和弦不换，只画音量曲线。',
  ],
  [
    'Dubstep',
    /\b(?:dubstep|brostep)\b|回响贝斯/,
    '很宽的军鼓间隔能让人慢慢点头，变化很快的低音音色又让细节显得忙碌。音高保持不动时，开合滤波器也能产生类似说话的起伏。',
    '跟着响亮的军鼓拍手，同时听低音在两次拍手之间变化了几次。',
  ],
  [
    'Trap',
    /\btrap\b|陷阱音乐/,
    '长尾的低鼓或低音可以同时承担冲击与音高。上方的踩镲用快速连击填进空隙，于是同一段里会同时听见沉重与轻巧。',
    '先只听最亮的沙沙声。比较它突然加密和停顿的位置，低频有没有同步变快。',
  ],
  [
    'House',
    /\b(?:house|deep\s*house|tech\s*house|future\s*house|progressive\s*house)\b|浩室|豪斯音乐/,
    '四拍里每拍一个底鼓常用来稳住脚步。两下鼓正中间的踩镲给出反拍，贝斯可以提前或推后一点，让平稳的大拍有了弹性。',
    '脚踩四拍，手在脚抬起来时轻拍。找找贝斯更靠近脚落地还是手拍下。',
  ],
  [
    'Techno',
    /\btechno\b|铁克诺/,
    '重复的鼓声给耳朵一个参照。让同一段合成器的高频慢慢打开，或逐渐缩短回声，就能在旋律几乎不变时制造推进。',
    '选一层持续重复的声音，数十六拍，留意它的边缘是逐渐清楚还是逐渐变远。',
  ],
  [
    'Trance',
    /\btrance\b|出神音乐/,
    '把和弦里的音依次弹成琶音，可以让缓慢的和声变化托住密集的高音。逐渐收走鼓声再放回来，常能延长等待感。',
    '跟着最亮的重复短音听一轮，下一轮只跟底下缓慢变动的低音。',
  ],
  [
    'City Pop',
    /\bcity\s*pop\b|城市流行|シティポップ/,
    '可以从行进的贝斯和短促的吉他或键盘入手。贝斯在和弦之间加经过音，伴奏在空隙里应答，就能做出松弛又有方向的律动。',
    '哼唱每次换和弦时的最低音，第二遍再补上中间短暂绕开的音。',
  ],
  [
    '日系摇滚',
    /\b(?:j|japanese)\s*rock\b|日(?:系|本|语|式)摇滚|邦ロック/,
    '可以听电吉他、贝斯和鼓怎样分工。主歌里短而收住的吉他给歌声留位置，副歌换成长一些的扫弦时，即使速度相同也可能突然开阔。',
    '从副歌前一句开始听，比较吉他的尾音、镲片的长度和人声的音区，找出最先变化的一层。',
  ],
  [
    '日系流行',
    /\b(?:j|japanese)\s*pop\b|日(?:系|本|语|式)流行|邦楽ポップ/,
    '日系流行包含多种编曲。可以先追踪主歌到副歌的过渡。伴奏逐渐加密，歌声却改用更长、更高的音，常会带来视野一下打开的感觉。',
    '哼进副歌的最后一句，再听下方的贝斯。分辨是歌声先抬高，还是伴奏先换了和弦。',
  ],
  [
    '韩系流行',
    /\bk\s*pop\b|韩(?:语|国|系)流行/,
    '可以听不同段落如何交接。说唱、长旋律和反复的短句之间，制作人可以用一小段停顿或换掉鼓组来转场，同时保留一个熟悉的音色。',
    '选两次相邻的换段，找一件一直没变的声音，再找一件突然消失的声音。',
  ],
  [
    '华语流行',
    /\b(?:mando|canto)\s*pop\b|华语流行|国语流行|粤语流行/,
    '可以留意字的重音和伴奏的关系。句尾的字被拉长时，钢琴或弦乐可以接一句小旋律，既填补了停顿，也让下一句的开头更清楚。',
    '只听歌手换气的空隙，找出伴奏接话或刻意留白的位置。',
  ],
  [
    'R&B',
    /\br\s*(?:&|n|and)\s*b\b|节奏(?:布鲁斯|蓝调)/,
    '可以留意人声怎样略早或略晚地进入稳固的鼓点。键盘给和弦多添一个音，尾音上的歌声再轻轻转弯，两层变化会互相衬托。',
    '跟着鼓点拍手，听每句第一个字落在拍手之前、同时还是稍后。',
  ],
  [
    'Hip-Hop',
    /\b(?:hip\s*hop|rap)\b|嘻哈|说唱/,
    '鼓和贝斯建立循环，声音里的重读、押韵和停顿可以组成另一层节奏。换气位置稍稍移动，听起来就可能从放松变成追赶。',
    '第一轮只拍鼓点，第二轮模仿重读字的节奏。找出一句跨过鼓声重音的位置。',
  ],
  [
    'Lo-fi',
    /\blo\s*fi\b|低保真/,
    '柔和的高频、微小的音高晃动和底噪都可能让声音有距离感。鼓点松一点，短循环也可以听起来很自然。',
    '找一个延续较久的音，听音高是否轻微晃动，再注意它结束后有没有环境声留下。',
  ],
  [
    '氛围',
    /\bambient\b|氛围音乐|环境音乐/,
    '声音的进入、消散和空间感本身就能构成段落。几层延续很久的音缓慢交叠，会让和声在没有明显鼓点时也能移动。',
    '戴耳机追踪一层长音，注意它何时被另一层声音盖住，尾音又留了多久。',
  ],
  [
    '爵士',
    /\bjazz\b|爵士/,
    '可以从伴奏与旋律之间的应答入手。和弦换了，某些音还留在原位，另一些只走一小步，连续的颜色变化就能听得很顺滑。',
    '选一次和弦变化，跟着中间最稳定的那个音哼，听周围的声音怎么换。',
  ],
  [
    '金属',
    /\bmetal\b|金属乐|重金属/,
    '失真的低音吉他与底鼓同时收放，可以把短句的每个边缘刻得很清楚。两次强音之间突然静下来的空隙，也能增加冲击力。',
    '只跟着短促的低音点头，听鼓和吉他有没有同时刹住。',
  ],
  [
    '民谣',
    /\bfolk\b|民谣|民謠/,
    '人声和简单的弹拨伴奏能把注意力放在叙述上。低音先落，高音随后散开，同一个和弦就能有前后层次。',
    '把拨弦分成最低音和其余音两层。听句子结束时哪一层还在继续。',
  ],
  [
    '古典',
    /\bclassical\b|古典音乐|古典乐/,
    '可以先把最容易哼出来的旋律当成线索。相同的短句转到不同音区、交给不同乐器，或换上不同的和声，就会产生新的表情。',
    '记住一个很短的节奏，听它再次出现时是在高处还是低处，由哪一层声音接手。',
  ],
  [
    '配乐',
    /\b(?:ost|soundtrack)\b|影视原声|游戏原声|原声带|电影配乐/,
    '配乐说明用途，实际编曲可以横跨多种风格。留意低音延续时上方乐器怎样一层层加入，音色和音区的变化也能制造转折。',
    '在你觉得情绪变化最明显的地方停下，回听前十秒，找出最早进入的新声音。',
  ],
  [
    '摇滚',
    /\brock\b|摇滚|搖滾/,
    '吉他的长短和鼓的重音可以互相强化。短促的闷音让节奏轮廓清楚，放开弦让声音延续，就会占满原先的空隙。',
    '找吉他停下来的瞬间，听贝斯和鼓是在继续走，还是也一起停下来。',
  ],
  [
    '电子流行',
    /\b(?:synth|electro|electronic)\s*pop\b|电子流行|合成器流行/,
    '一条容易哼唱的旋律可以由歌声或合成器来唱。短促的高音和延续的和弦分占不同的音区，鼓声出现时让和弦短暂变轻，能使原本平滑的旋律产生弹性。',
    '先哼主旋律，再数下面每次重复的短音。对比旋律停下来时，伴奏怎样把节拍接下去。',
  ],
  [
    '电子',
    /\b(?:electronic|electronica|edm|electro)\b|电子|电音|日系电|電子|電音/,
    '电子音乐是个大类。即使音高和速度不变，合成器也能靠改变亮度、尾音和音量来推进段落。把滤波器逐渐打开，重复的声音就会越来越近。',
    '先听底鼓是否每拍都出现，再听鼓响起时和弦的音量有没有短暂降低。这两件事比单看速度更有辨识度。',
  ],
  [
    '流行',
    /\bpop\b|流行(?:音乐|乐|曲)?/,
    '先找最容易记住的那一句。重复的节奏、拉长的句尾和伴奏突然留白，都能把注意力带到这句话上。',
    '对照第一次和第二次副歌，听同一句背后有没有新加的和声或高音。',
  ],
  [
    '合成歌声',
    /\b(?:vocaloid\d*|vocaro|synthesizer\s*v|synth\s*v|utau)\b|术力口|ボカロ|v家|合成歌声|歌声合成/,
    '合成歌声描述演唱方式，伴奏仍可以属于摇滚、电子等曲风。相邻音之间是直接跳过去，还是先滑一点再落稳，会改变咬字的力度和连贯感。',
    '挑一个延长的元音，听起音有没有滑入，尾音从何时开始轻微颤动。用自己的录音对照直唱与滑入。',
  ],
]

/** Available manual labels. Use an empty selection to return to automatic classification. */
export const genreOptions: string[] = lessons.map(([label]) => label)

export function genreLesson(name: string) {
  const lesson = lessons.find(([label]) => label === name)
  return lesson && { name, body: lesson[2], listen: lesson[3] }
}

const genreRank = (genre: string) =>
  genre === '合成歌声' || genre === '配乐' ? 0 : ['流行', '摇滚', '电子'].includes(genre) ? 1 : 2
const normalize = (str: string) =>
  str
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[-_~〜—–‐‑\s]+/g, ' ')
    .trim()
const artistProfiles = new Map<string, string[]>()
const addArtists = (genre: string, names: string[]) => {
  for (const name of names) {
    const id = normalize(name)
    artistProfiles.set(id, [...(artistProfiles.get(id) ?? []), genre])
  }
}
// Exact credit matches are weak hints, never confirmation of the track's instrumentation.
addArtists('合成歌声', [
  '初音ミク',
  '初音未来',
  'Hatsune Miku',
  '镜音铃',
  '镜音连',
  '鏡音リン',
  '鏡音レン',
  '巡音ルカ',
  '重音テト',
  '可不',
  '洛天依',
  '洛天依Official',
  '星尘',
  'GUMI',
  'IA',
  'v flower',
  '歌愛ユキ',
  'KAITO',
  'MEIKO',
  '音街ウナ',
  '可不(KAFU)',
  '星界',
  '裏命',
  '結月ゆかり',
  '乐正绫',
  '言和',
  'VY1',
  'VY2',
  '弦巻マキ',
  'DECO*27',
  'ピノキオピー',
  'PinocchioP',
  'MIMI',
  '東京真中',
  '吐息',
  '烏托邦P',
  '乌托邦P',
  'Giga',
  'picco',
  '虻瀬',
  '虻瀬犬',
  '雨良 Amala',
  '夏山よつぎ',
  '煮ル果実',
  '柿崎ユウタ',
  'Magens',
  'TsukiP',
  'Orangestar',
  'Guiano',
  '*Luna',
  '23.exe',
  '内緒のピアス',
  'ナユタン星人',
  'wowaka',
  'kz(livetune)',
])
addArtists('日系摇滚', [
  'ヨルシカ',
  'Yorushika',
  'あたらよ',
  'トゲナシトゲアリ',
  'ツユ',
  'n-buna',
  'HoneyWorks',
  'CHiCO with HoneyWorks',
  'Mrs. GREEN APPLE',
  '緑黄色社会',
  'サカナクション',
  'ONE OK ROCK',
  'BUMP OF CHICKEN',
  'RADWIMPS',
  'ASIAN KUNG-FU GENERATION',
  '結束バンド',
])
addArtists('Future Bass', ['beignet'])
addArtists('日系流行', [
  'YOASOBI',
  'Vaundy',
  '米津玄師',
  '米津玄师',
  '宇多田ヒカル',
  'Aimer',
  'Ado',
  'にしな',
  'ASOBI同盟',
  '七音阿卡莉',
  'ナナヲアカリ',
  'ナナヲ アカリ',
  'NANAOAKARI',
  'Akki',
  'beignet',
  'Anly',
  '汐れいら',
  '浜野はるき',
  'Tani Yuuki',
  '菅原圭',
  'Sou',
  'ずっと真夜中でいいのに。',
  'ずっと真夜中でいいのに',
  'ZUTOMAYO',
  '鹿乃',
  '『ユイカ』',
  '花譜',
  '花谱',
  'ナナツカゼ',
  '7co',
  '和ぬか',
  'ハコニワリリィ',
  'Kotoha',
  '水瀬いのり',
  '春茶',
  'yama',
  'MAISONdes',
  'ななひら',
  '久保ユリカ',
  'Reol',
  'MORE MORE JUMP！',
  '初星学園',
  'ラブリーサマーちゃん',
  '戸松遥',
  '早見沙織',
  'kobasolo',
  'DAZBEE',
  'imase',
  'さユり',
  '三月のパンタシア',
  '湊あくあ',
  'しぐれうい',
  'Kizuna AI',
  'tuki.',
  '八木海莉',
  'DUSTCELL',
  'asmi',
  'なるみや',
  '星街すいせい',
  '宝鐘マリン',
  '兎田ぺこら',
  '大神ミオ',
  '猫又おかゆ',
  'P丸様。',
  'ロクデナシ',
  'ナツノセ',
  'こはならむ',
  '鎖那',
  '明透',
  '藤井風',
  '幾田りら',
  'あいみょん',
  'Eve',
])
addArtists('电子', [
  'EmoCosine',
  'Yunomi',
  'PIKASONIC',
  'HoneyComeBear',
  'Snail’s House',
  "Snail's House",
  'Ujico*',
  'YUC’e',
  "YUC'e",
  'KOTONOHOUSE',
  'Aiobahn',
  'Tobu',
  'Avicii',
  'Calvin Harris',
  'Vicetone',
  'PSYQUI',
  'Neko Hacker',
  '23.exe',
  'picco',
  'Kirara Magic',
  'Giga',
  'かめりあ',
  'Synthion',
  'kz(livetune)',
  'tofubeats',
  "Pa's Lam System",
  'Freezer',
  'Mihka!',
  'Nyarons',
  '中村さんそ',
  'Moe Shop',
  'Kizuna AI',
  'Mitchie M',
  'TeddyLoid',
  'Perfume',
  'Skrillex',
  'Porter Robinson',
  'Madeon',
  'Martin Garrix',
  'ILLENIUM',
  'Alan Walker',
  'Daft Punk',
  'Zedd',
])
addArtists('R&B', ['7co', 'Furui Riho', 'SZA', 'The Weeknd', 'Frank Ocean', 'H.E.R.', 'Daniel Caesar'])
addArtists('配乐', [
  'Toby Fox',
  'VISUAL ARTS',
  '澤野弘之',
  '梶浦由記',
  '久石譲',
  'HOYO-MiX',
  '鸣潮先约电台',
  '塞壬唱片-MSR',
])
addArtists('韩系流行', ['NewJeans', 'aespa', 'LE SSERAFIM', 'TWICE', 'BLACKPINK', 'BTS', 'IVE', 'ILLIT'])
addArtists('华语流行', [
  '周杰伦',
  '周杰倫',
  '林俊杰',
  '林俊傑',
  '陈奕迅',
  '陳奕迅',
  '邓紫棋',
  'G.E.M.邓紫棋',
  '孙燕姿',
  '王菲',
  '蔡依林',
])
addArtists('流行', ['Taylor Swift', 'Ariana Grande', 'Dua Lipa', 'Ed Sheeran', 'Katy Perry', 'Billie Eilish'])
addArtists('摇滚', ['Linkin Park', 'Radiohead', 'Coldplay', 'Green Day', 'Nirvana', '五月天'])
addArtists('Hip-Hop', ['Kendrick Lamar', 'Travis Scott', 'Eminem', 'Kanye West', 'Creepy Nuts'])

// Public release labels, not listening claims. Sources are documented in docs/musicology.md.
const releaseLabels: [artist: string, album: string, source: string, labels: string[]][] = [
  ['Furui Riho', 'Hello', 'Apple Music', ['R&B']],
  ['G Sounds', 'RJ Pasin Samples 5', 'Apple Music', ['Hip-Hop']],
  ['7co', 'lonely night', 'Qobuz', ['R&B']],
  ['柿崎ユウタ', 'ラズベリー', 'TuneCore', ['日系流行', '电子']],
  ['Akki', 'たとえばのはなし (feat. めぐ)', 'TuneCore', ['日系流行', '摇滚']],
]

function matchGenres(raw: string) {
  const s = normalize(raw)
  const hits: string[] = []
  for (const [label, pattern] of lessons) {
    if (s !== label && !pattern.test(s)) continue
    // "J-Pop" and "J-Rock" contain a generic English label as a substring.
    if (label === '流行' && hits.some((h) => h.endsWith('流行') || h === 'City Pop')) continue
    if (label === '电子' && hits.includes('电子流行')) continue
    if (label === '摇滚' && hits.includes('日系摇滚')) continue
    if (label === 'Future Bass' && hits.includes('Kawaii Future Bass')) continue
    hits.push(label)
  }
  return hits
}

export function classifySong(song: SongMetadata, playlistNames: readonly string[] = []): Classification {
  const hits = new Map<string, { weight: number; evidence: string }>()
  function put(genre: string, weight: number, evidence: string) {
    if (weight > (hits.get(genre)?.weight ?? 0)) hits.set(genre, { weight, evidence })
  }
  for (const tag of song.genres ?? []) {
    for (const g of matchGenres(tag)) put(g, 4, '歌曲标签「' + tag + '」')
  }
  // Only named versions, never an incidental word from a title such as "House of Cards".
  for (const text of [song.title, song.album]) {
    if (!text) continue
    for (const [, version] of text
      .normalize('NFKC')
      .matchAll(/(?:[([【]|\s[-–—]\s)([^)\]】]{1,55})(?:[)\]】]|$)/g)) {
      if (!version || !/\b(?:remix|mix|edit|flip|version)\b|改编|混音/i.test(version)) continue
      for (const g of matchGenres(version)) put(g, 3, '版本标注「' + version + '」')
    }
  }
  for (const name of playlistNames) {
    if (/非(?:电音|电子|流行|摇滚)|不含|排除|\b(?:no|not|except)\b/i.test(name)) continue
    for (const g of matchGenres(name)) put(g, 2, '歌单「' + name + '」')
  }
  const artists = song.artist.split(/\s*(?:[,/&、;，；]|\bfeat(?:uring)?\.?\s+|\s+x\s+)\s*/i)
  if (song.album) {
    const primary = normalize(artists[0]!)
    const albumId = normalize(song.album)
    for (const [artist, album, source, labels] of releaseLabels) {
      if (primary !== normalize(artist) || albumId !== normalize(album)) continue
      for (const g of labels) put(g, 2.5, source + ' 将发行版《' + album + '》归入' + labels.join('、'))
    }
  }
  for (const artist of artists) {
    const hints = artistProfiles.get(normalize(artist)) ?? []
    for (const g of hints)
      put(g, 1, '艺人「' + artist.trim() + '」常见方向为' + hints.join('、') + '，单曲可能不同')
  }
  const ranked = [...hits].sort(
    ([a, x], [b, y]) =>
      Number(genreRank(b) > 0) - Number(genreRank(a) > 0) ||
      y.weight - x.weight ||
      genreRank(b) - genreRank(a),
  )
  if (!ranked.length) return { genre: '待分类', confidence: '未知', evidence: [], tags: [] }
  // A compatible artist hint can refine a broad electronic folder, at low confidence.
  if (ranked[0]![0] === '电子' && ranked[0]![1].weight === 2) {
    const sub = ranked.findIndex(([g]) => g === 'Future Bass' || g === 'Kawaii Future Bass')
    if (sub > 0) ranked.unshift(ranked.splice(sub, 1)[0]!)
  }
  const [genre, first] = ranked[0]!
  const ambiguous = ranked
    .slice(1)
    .some(([g, h]) => h.weight === first.weight && genreRank(g) === genreRank(genre))
  return {
    genre,
    confidence:
      first.weight === 4 && !ambiguous
        ? '高'
        : first.weight === 1 || (ambiguous && first.weight === 2)
          ? '低'
          : '中',
    evidence: [...new Set(ranked.map(([, hit]) => hit.evidence))],
    tags: ranked.map(([g]) => g),
  }
}

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
const ratio = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1
const percent = (v: number) => Math.round(100 * v) + '%'
const decimal = (n: number) => Number(n.toFixed(1))
const stamp = (sec: number) =>
  [Math.floor(sec / 60), Math.floor(sec % 60)].map((i) => String(i).padStart(2, '0')).join(':')
const isDrums = (part: Part) => /drum|percussion|鼓|打击乐/i.test(part.instrument || part.id || part.name)
const isBass = (part: Part) => /bass|贝斯|低音/i.test(part.instrument || part.id || part.name)
const pitch = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const pitchName = (midi: number) => pitch[midi % 12]! + (Math.floor(midi / 12) - 1)

// One bass attack can have multiple notes. Count near-simultaneous starts once.
function starts(notes: readonly Note[]) {
  const times: number[] = []
  for (const { time } of notes) {
    if (!times.length || time - times[times.length - 1]! > 0.03) times.push(time)
  }
  return times
}

const barOf = (sec: number, bpm: number | null | undefined) =>
  positive(bpm) && Number.isFinite(sec) && sec >= 0 ? Math.floor((sec * bpm) / 240) + 1 : undefined

function rhythm(parts: Part[], analysis: AudioAnalysis, genre: string): Section | null {
  const { bpm, features } = analysis
  const lines: string[] = []
  let cue = '先跟最稳的鼓声点头，再把点头的速度减半，看看哪一种更贴近乐句的停顿。'
  let anchorTime: number | undefined
  const compare: CompareAction[] = []
  if (positive(bpm)) {
    lines.push('估计速度约 ' + decimal(bpm) + ' BPM，每拍约 ' + Math.round(60000 / bpm) + ' 毫秒。')
    if (ratio(features?.beatConfidence) && features.beatConfidence < 0.5)
      lines.push('节拍线索偏弱，可能存在半速或倍速读法。')
  }
  if (positive(features?.onsetRate))
    lines.push('平均每秒检测到约 ' + decimal(features.onsetRate) + ' 次明显起音，一拍里可以有好几次起音。')

  const bass = parts.find(isBass)
  const drums = parts.find(isDrums)
  const kicks = drums ? starts(drums.notes.filter((n) => n.midi === 35 || n.midi === 36)) : []
  if (kicks.length >= 7 && positive(bpm)) {
    const gaps = kicks.slice(1).map((t, i) => ((t - kicks[i]!) * bpm) / 60)
    const regular = gaps.filter((n) => Math.abs(n - 1) <= 0.14).length / gaps.length
    const short = gaps.filter((n) => n < 0.75).length
    lines.push('底鼓间隔中约 ' + percent(regular) + ' 接近一拍。')
    if (regular >= 0.75) {
      lines.push(
        genre === 'Jersey Club'
          ? '谱上以等距踩拍为主，暂时无法从底鼓确认 Jersey Club 的弹跳感。可以再听人声切片。'
          : '底鼓大多等距落下，给上方旋律提供稳定的参照。',
      )
    } else if (short >= 2) {
      const i = gaps.findIndex((n) => n < 0.75)
      anchorTime = kicks[i]!
      lines.push(
        '其中有 ' +
          short +
          ' 次短间隔，不到四分之三拍。留意 ' +
          stamp(kicks[i]!) +
          ' 附近的快速连击。' +
          (genre === 'Jersey Club' ? '可以对照 Jersey Club 常见的紧凑连击和随后留白。' : ''),
      )
    }
  }
  if (bass && drums) {
    const bassTimes = starts(bass.notes)
    if (kicks.length >= 3 && bassTimes.length >= 4) {
      const tolerance = 0.06
      let k = 0
      const matches = bassTimes.filter((t) => {
        while (k < kicks.length && kicks[k]! < t - tolerance) k++
        return k < kicks.length && kicks[k]! <= t + tolerance
      })
      const share = matches.length / bassTimes.length
      lines.push(
        '在转写谱上，低音的 ' +
          bassTimes.length +
          ' 次起音中约 ' +
          percent(share) +
          ' 与底鼓相差不超过 60 毫秒。' +
          (share >= 0.6
            ? '两层一起发力时，底鼓给出冲击，低音把它延长。'
            : '错开的低音可以填进鼓声的空隙，让节奏更有起伏。'),
      )
      const anchor = matches[0] ?? bassTimes[0]!
      anchorTime ??= anchor
      cue =
        '从 ' + stamp(anchor) + ' 附近开始，只听鼓和低音。先静音其中一轨，再让两轨同时响，感受低音的轮廓。'
      if (drums.id) compare.push({ label: '只听鼓组', time: anchor, tracks: [drums.id] })
      if (drums.id && bass.id) compare.push({ label: '鼓加贝斯', time: anchor, tracks: [drums.id, bass.id] })
      if (drums.audioFile) compare.push({ label: '独听鼓组 WAV', time: anchor, audioFile: drums.audioFile })
      if (bass.audioFile) compare.push({ label: '独听贝斯 WAV', time: anchor, audioFile: bass.audioFile })
    }
  }
  if (!lines.length) return null
  return {
    title: '节奏为什么有推动力',
    body: lines.join(''),
    listenFor: cue,
    ...(anchorTime !== undefined ? { time: anchorTime, bar: barOf(anchorTime, bpm) } : {}),
    ...(compare.length ? { compare } : {}),
  }
}

// Interpret only labels whose intervals we know. No forced triads for suspended or extended chords.
function triad(label: string) {
  const match = /^([A-G]#?)(m?)$/.exec(label)
  if (!match) return []
  const root = pitch.indexOf(match[1]!)
  return root < 0 ? [] : [root, (root + (match[2] ? 3 : 4)) % 12, (root + 7) % 12]
}

function harmony(parts: Part[], analysis: AudioAnalysis): Section | null {
  const key = analysis.key
    ?.trim()
    .replace(/ major$/i, ' 大调')
    .replace(/ minor$/i, ' 小调')
  const chords = (analysis.chords ?? [])
    .filter(
      (c) => Number.isFinite(c.time) && c.time >= 0 && positive(c.duration) && /^[A-G][#b]?/.test(c.name),
    )
    .sort((a, b) => a.time - b.time)
  const lines: string[] = []
  let cue = '跟着最低音哼，留意乐句收尾时，哪个音让你觉得可以在这里停下。'
  let anchorTime: number | undefined
  const compare: CompareAction[] = []
  const harmonicIds = parts.filter((p) => !isDrums(p) && p.id).map((p) => p.id!)
  const otherStem = parts.find((p) => p.id === 'other' && p.audioFile)
  if (key && !/^(?:unknown|none|null|n\/?a|未知|—)$/i.test(key)) {
    const weak = analysis.features?.keyConfidence
    lines.push(
      '调性初估为 ' +
        key +
        '。' +
        (ratio(weak) && weak < 0.5 ? '调性线索偏弱，建议用乐句结尾的落音核对。' : ''),
    )
  }
  if (chords.length) {
    const index = chords.findIndex(
      (c, i) =>
        i > 0 &&
        c.name !== chords[i - 1]!.name &&
        Math.abs(c.time - chords[i - 1]!.time - chords[i - 1]!.duration) < 0.15,
    )
    if (index > 0) {
      const prev = chords[index - 1]!
      const next = chords[index]!
      anchorTime = prev.time
      const a = triad(prev.name)
      const b = triad(next.name)
      lines.push('在 ' + stamp(next.time) + ' 附近，和弦估计由 ' + prev.name + ' 换到 ' + next.name + '。')
      if (a.length && b.length) {
        const common = pitch.filter((_, i) => a.includes(i) && b.includes(i))
        if (common.length) {
          lines.push(
            '按三和弦理解，共同音是 ' +
              common.join('、') +
              '。编曲时可以让它们留在原位，只移动其余的音，换和弦也会很连贯。',
          )
          cue =
            '从 ' +
            stamp(prev.time) +
            ' 开始，试着在换和弦前后持续哼 ' +
            common[0] +
            '，听它与周围声音的关系怎么变。'
        } else {
          lines.push('按三和弦理解，两组音完全不同。可以让每个声部就近移动，减小听起来的跳跃感。')
          cue = '从 ' + stamp(prev.time) + ' 回听这次变化，先跟着最低音，再听最高音是否也朝同一方向走。'
        }
      }
      if (harmonicIds.length) compare.push({ label: '去鼓听换和弦', time: prev.time, tracks: harmonicIds })
      if (otherStem?.audioFile)
        compare.push({ label: '独听伴奏 WAV', time: prev.time, audioFile: otherStem.audioFile })
    } else {
      anchorTime = chords[0]!.time
      lines.push(
        '在 ' +
          stamp(chords[0]!.time) +
          ' 附近检测到 ' +
          chords[0]!.name +
          ' 和弦。暂时缺少清晰的连续换和弦线索。',
      )
    }
  }
  if (!lines.length) return null
  return {
    title: '和声怎样连接',
    body: lines.join(''),
    listenFor: cue,
    ...(anchorTime !== undefined ? { time: anchorTime, bar: barOf(anchorTime, analysis.bpm) } : {}),
    ...(compare.length ? { compare } : {}),
  }
}

function voicing(parts: Part[], bpm: number | null | undefined): Section | null {
  const layers = parts
    .filter((p) => !isDrums(p))
    .map((part) => {
      const notes = part.notes.map((n) => n.midi).sort((a, b) => a - b)
      const lengths = part.notes.map((n) => n.duration).sort((a, b) => a - b)
      const mid = Math.floor(notes.length / 2)
      const lo = Math.floor((notes.length - 1) / 2)
      return {
        id: part.id,
        name: part.name,
        firstTime: part.notes[0]?.time ?? 0,
        register: Math.round((notes[lo]! + notes[mid]!) / 2),
        length: (lengths[lo]! + lengths[mid]!) / 2,
      }
    })
    .sort((a, b) => a.register - b.register)
  if (!layers.length) return null
  const low = layers[0]!
  const top = layers[layers.length - 1]!
  const names = layers
    .slice(0, 5)
    .map((l) => l.name + '约在 ' + pitchName(l.register))
    .join('，')
  const lines = ['按每轨音高的中位数看，' + names + '。']
  let cue = '试着把短音连起来弹，再把长音缩短，听一句话的重心怎样移动。'
  const compare: CompareAction[] = []
  const anchorTime = Math.max(low.firstTime, top.firstTime)
  if (layers.length > 1) {
    const gap = top.register - low.register
    lines.push(
      '最高与最低两层的中心相隔 ' +
        gap +
        ' 个半音。' +
        (gap >= 12
          ? '上下分开至少一个八度，适合听清低音支撑和高音旋律各自的走向。'
          : '两层音区相近，编曲时可以错开起音，或让其中一层的音色更柔和。'),
    )
    cue = '先只听「' + low.name + '」，再叠上「' + top.name + '」。听它们是一起移动，还是一层保持、一层在动。'
    if (low.id) compare.push({ label: '只听' + low.name, time: anchorTime, tracks: [low.id] })
    if (low.id && top.id)
      compare.push({ label: low.name + ' + ' + top.name, time: anchorTime, tracks: [low.id, top.id] })
  } else {
    const length = positive(bpm)
      ? decimal((low.length * bpm) / 60) + ' 拍'
      : Math.round(low.length * 1000) + ' 毫秒'
    lines.push('音符时长的中位数约为 ' + length + '。时值长短会影响乐句给人的紧凑感。')
  }
  return {
    title: '高低声部怎样分工',
    body: lines.join(''),
    listenFor: cue,
    ...(compare.length ? { time: anchorTime, bar: barOf(anchorTime, bpm), compare } : {}),
  }
}

function vocal(parts: Part[], bpm: number | null | undefined): Section | null {
  const voice = parts.find((p) => /vocals?|人声/i.test(p.instrument || p.id || p.name))
  if (!voice) return null
  const longest = voice.notes.reduce((a, b) => (b.duration > a.duration ? b : a))
  if (longest.duration < 0.4) return null
  const compare: CompareAction[] = []
  if (voice.audioFile)
    compare.push({ label: '独听人声 WAV', time: Math.max(0, longest.time - 0.5), audioFile: voice.audioFile })
  if (voice.id)
    compare.push({ label: '人声乐谱回放', time: Math.max(0, longest.time - 0.5), tracks: [voice.id] })
  return {
    title: '人声长音怎样处理',
    body:
      '人声轨在 ' +
      stamp(longest.time) +
      ' 附近有一个 ' +
      pitchName(longest.midi) +
      '，转写长度约 ' +
      decimal(longest.duration) +
      ' 秒。谱面记录了大致音高和时长，咬字、滑音和颤音要回到人声里听。',
    listenFor: '先单听人声，再听同一处的谱面回放。留意开头是否滑向目标音，结尾是否有规律地颤动。',
    time: longest.time,
    bar: barOf(longest.time, bpm),
    ...(compare.length ? { compare } : {}),
  }
}

function contrast(
  parts: Part[],
  duration: number | undefined,
  bpm: number | null | undefined,
): Section | null {
  // Ignore partial windows and silence, and keep simultaneous notes on the same track together.
  const size = 8
  if (!positive(duration) || duration < size * 2) return null
  const windows = new Map<number, number>()
  for (const part of parts) {
    for (const time of starts(part.notes)) {
      const start = Math.floor(time / size) * size
      if (start + size <= duration) windows.set(start, (windows.get(start) ?? 0) + 1)
    }
  }
  const sorted = [...windows].sort((a, b) => a[1] - b[1])
  if (sorted.length < 2) return null
  const [quiet, sparse] = sorted[0]!
  const [busy, dense] = sorted[sorted.length - 1]!
  if (dense < sparse * 1.25 || dense - sparse < 4) return null
  return {
    title: '对照两个八秒片段',
    body:
      '从 ' +
      stamp(quiet) +
      ' 起的八秒里，各轨共约 ' +
      sparse +
      ' 次起音。从 ' +
      stamp(busy) +
      ' 起的八秒里则有 ' +
      dense +
      ' 次。起音更密时，听感可能更忙，实际拍速仍可能相同。',
    listenFor: '用同样的速度给两段打拍子。找一找，是新声部进来了，还是原来的声音弹得更碎了。',
    time: quiet,
    bar: barOf(quiet, bpm),
    compare: [
      { label: '听稀疏段 ' + stamp(quiet), time: quiet, tracks: [] },
      { label: '听密集段 ' + stamp(busy), time: busy, tracks: [] },
    ],
  }
}

function sound(features: Features | null | undefined): Section | null {
  if (!features) return null
  const { lowEnergyRatio, highEnergyRatio, dynamicRangeDb } = features
  const lines: string[] = []
  if (ratio(lowEnergyRatio)) lines.push('200 Hz 以下的低频能量约占 ' + percent(lowEnergyRatio) + '。')
  if (ratio(highEnergyRatio)) lines.push('4 kHz 以上的高频能量约占 ' + percent(highEnergyRatio) + '。')
  if (positive(dynamicRangeDb))
    lines.push('排除静音后，偏响与偏轻片段的电平相差约 ' + decimal(dynamicRangeDb) + ' dB。')
  if (!lines.length) return null
  return {
    title: '音色与强弱',
    body: lines.join('') + '这些数值描述整段录音，不能单独用来判断曲风。',
    listenFor:
      '低频常带来重量，高频会突出镲片和咬字的边缘。轮流把注意力放到这两处，听哪一层在换段时变化更大。',
  }
}

const definitions: [string, string][] = [
  ['Jersey Club', '源自美国新泽西州的舞曲风格。可以先听底鼓的疏密和留白，再听人声片段与它如何呼应。'],
  ['Drop', '舞曲铺垫之后集中释放能量的一段，鼓和低音常在这里变得突出。它有时与副歌分开。'],
  ['Drum and Bass', '一种常把快速、错落的鼓组与很深的低音结合起来的舞曲风格，也常写作 DnB。'],
  ['Future Bass', '常以分层的合成器和弦和起伏的音量为特色的电子音乐风格。可听长音如何随节拍伸缩。'],
  ['Dubstep', '常以低频和富于变化的贝斯音色吸引注意的电子舞曲风格。仅有一种相似音色也可能是局部借用。'],
  ['Trance', '常用循环旋律和渐进的音色变化制造沉浸感的电子舞曲。可以听同一段材料每次回来时多了什么。'],
  ['R&B', '节奏布鲁斯。听现代 R&B 可以先注意歌声怎样在鼓和低音之间自由伸缩。'],
  ['EDM', '电子舞曲的英文缩写，涵盖多种以电子声音和舞动节奏为主的音乐。'],
  ['热带浩室', 'House 舞曲的一个分支，常用轻盈的打击乐和明亮、短促的旋律营造放松感。'],
  ['Bootleg', '在混音文化中常指非正式发行的改编。单看曲名无法确认改编方式。'],
  ['混音版', '从已有歌曲的素材出发重新组织的版本，可能改变乐器、节奏和段落次序。'],
  ['声库', '为歌声合成软件提供特定演唱音色的数据。同一角色也可能在不同系统里有不同声库。'],
  ['调声', '给合成歌声调整发音、音高、衔接和呼吸等细节，让同一句话带出不同表情。'],
  ['辅音', '发音时气流被阻挡或摩擦形成的声音，如“沙”开头的 sh。它能把一个字的起点说清。'],
  ['元音', '例如 a、i、u。唱歌时常由这部分承载清楚而持久的音高。'],
  ['咬字', '演唱时怎样开始、延长和结束每个字。同一段旋律也可以唱得利落或连绵。'],
  ['合声', '伴随主唱的另一层或几层歌声，可以与主唱重叠，也可以在空隙里回答。'],
  ['声部', '一段音乐里可以单独追踪的一条声音线索。同一件乐器也可以同时演奏几个声部。'],
  ['和声', '同一刻各个音之间的关系，以及这些关系如何变化。可以留意伴奏换了以后，歌声的情绪有没有变。'],
  ['转调', '音乐的调性中心发生变化，听起来像是最安稳的落点换了地方。'],
  ['瞬态', '声音中非常短促的变化，敲击乐器最初的那一下往往最明显。'],
  ['包络', '一个声音随时间变化的轮廓。音量包络控制声音怎样冒出来、维持和消失。'],
  ['混响', '声音在房间里多次反射形成的余响。留意一句结束后，声音还在空间里停留多久。'],
  ['失真', '声音波形受到改变，容易带来粗糙、明亮或厚重的质感。吉他和鼓上都能听到。'],
  ['低频', '听起来低沉、厚实的声音范围，常由贝斯和底鼓占据。'],
  ['切分', '把注意力引到通常较弱的拍子或两拍之间，让节奏像在提前迈步。'],
  ['大拍', '你容易跟着点头或踏步的稳定节拍。大拍不变时，鼓点仍然可以有疏有密。'],
  ['副歌', '流行歌里往往反复出现、集中表达歌曲主题的部分。它不一定是全曲最响的地方。'],
  ['编曲', '决定一首歌由哪些声音演奏、何时进入或退出，以及各自怎样配合的过程。'],
  ['底鼓', '鼓组里低沉、有冲击的鼓声，常用来标记脚步般的脉冲。'],
  ['军鼓', '鼓组里短而响亮、带有沙沙尾音的鼓。常用来标记稳定的重音。'],
  ['反拍', '这里指两次大拍正中间的位置。试试脚落地时数拍，脚抬起时拍手。'],
  ['重音', '一句里特别突出的音。音量、长度、音高或留白都可以突出它。'],
  ['起音', '一个声音刚开始的瞬间。鼓击、拨弦、咬字都能形成起音。'],
  ['BPM', '每分钟的拍数。120 BPM 表示一拍约半秒。'],
  ['和弦', '一起发声或在短时间内组合起来的一组音。'],
  ['三和弦', '由根音、三音、五音组成的和弦。这里用它来近似描述和声。'],
  ['共同音', '相邻和弦里都包含的音。保持它不动能帮助两个和弦自然衔接。'],
  ['调性', '一组音围绕某个中心音组织起来的关系。可从乐句最后的落点开始找。'],
  ['音区', '一层声音主要活动的高低范围。这里用 C4 表示钢琴中央的 C。'],
  ['半音', '钢琴上相邻两键的音高差，白键和黑键都算。'],
  ['八度', '相隔十二个半音的两个音，音名相同，较高音的频率是较低音的两倍。'],
  ['贝斯', '常负责低音旋律的乐器或声部，能把鼓点和和声连起来。'],
  ['合成器', '通过产生和加工声音来创造音色的电子乐器。'],
  ['侧链压缩', '用一轨的声音触发另一轨的音量衰减。例如让底鼓一响，伴奏就轻一点。'],
  ['滤波器', '选择性减弱某段频率的工具，可以让声音变暗、变薄或逐渐明亮。'],
  ['琶音', '把和弦中的几个音依次弹出，让和声有了流动的节奏。'],
  ['踩镲', '鼓组中一对可以开合的镲片，常发出细而短的金属声。'],
  ['音色', '同样的音高和响度下，仍能让你分辨钢琴与人声的声音特征。'],
  ['Hz', '赫兹，表示每秒振动多少次。频率越高通常听起来越尖亮。1 kHz 等于 1,000 Hz。'],
  ['dB', '分贝，这里用于表示两段声音的电平差。'],
]

export function glossaryFor(words: string) {
  const text = words.replace(/重音(?:テト|Teto)/gi, '')
  return definitions
    .filter(([term]) => text.includes(term))
    .map(([term, definition]) => ({ term, definition }))
}

export function explainSong(
  song: SongMetadata,
  classification: Classification,
  analysis?: AudioAnalysis | null,
): SongExplanation {
  const { genre, confidence, tags } = classification
  const lesson = lessons.find((l) => l[0] === genre)
  const sections: Section[] = [
    lesson
      ? {
          title: genre + ' · 听辨提示',
          body: lesson[2],
          listenFor: lesson[3],
        }
      : {
          title: '先找节奏与旋律',
          body: '先跟最稳的声音打拍子，再哼最容易记住的旋律。分辨它们是一起落下，还是旋律总在拍点之间进入。这个差别能帮助你理解律动。',
          listenFor: '选一个能跟着哼的片段，第一遍只听低音，第二遍听歌声或最亮的乐器。',
        },
  ]
  const intro = classification.evidence.includes('手动标记')
    ? '你把《' + song.title + '》标记为「' + genre + '」。'
    : lesson
      ? '《' + song.title + '》暂归「' + genre + '」，标签置信度' + confidence + '。'
      : '《' + song.title + '》的曲风线索不足，先保留为待分类。'
  const parts: Part[] = (analysis?.tracks ?? [])
    .map((p) => ({
      ...p,
      notes: p.notes
        .filter(
          (n) =>
            n.time >= 0 &&
            Number.isFinite(n.time) &&
            positive(n.duration) &&
            Number.isInteger(n.midi) &&
            n.midi >= 0 &&
            n.midi <= 127,
        )
        .sort((a, b) => a.time - b.time),
    }))
    .filter((p) => p.notes.length)
  if (analysis) {
    for (const section of [
      rhythm(parts, analysis, genre),
      harmony(parts, analysis),
      voicing(parts, analysis.bpm),
      vocal(parts, analysis.bpm),
      contrast(parts, analysis.duration, analysis.bpm),
      sound(analysis.features),
    ]) {
      if (section) sections.push(section)
    }
  }
  const measured = sections.length > 1
  const secondary =
    tags.includes('合成歌声') && genre !== '合成歌声'
      ? '合成歌声'
      : tags.find((t) => t !== genre && genreRank(t) === 2)
  const other = lessons.find((l) => l[0] === secondary)
  if (other) {
    sections.push({ title: other[0] + ' · 延伸听辨', body: other[2], listenFor: other[3] })
  }
  if (!measured) {
    sections.push({
      title: '试着拆开伴奏',
      body: '先找底鼓在哪几拍落下，再跟着贝斯哼。两者一起出现时，低音会更有冲击。错开时，贝斯可以在空拍上接话。最后留意换和弦时，有哪一层声音保持不动。',
      listenFor: '选前后两个段落，分别数一数同时能跟住几层声音。新增的声部往往比调大音量更能改变感觉。',
    })
  }
  const status = measured
    ? '以下测量和转写均为估计，听辨提示供对照。'
    : (analysis ? '暂时没有足够的测量结果。' : '尚未分析音频。') + '下面是听辨练习，具体编曲仍需核对。'
  const words = sections.map((s) => s.body + s.listenFor).join('')
  const glossary = glossaryFor(words)
  return { summary: intro + status, sections, glossary }
}
