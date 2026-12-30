// Every example comes from the project's original demo. Bar offsets are zero-based.
type Example = [label: string, start: number, tracks: string[]]
export type Comparison = { prompt: string; a: Example; b: Example }
export const examples: Record<string, Comparison> = {
  节奏与律动: {
    prompt: '脚下保持同样的拍子。加回贝斯后，哪几下听起来更往前冲？',
    a: ['只听鼓组', 4, ['drums']],
    b: ['鼓加贝斯', 4, ['drums', 'bass']],
  },
  歌声与咬字: {
    prompt: '这段用铃音练习辨认乐句。跟着铃音轻哼，听停顿在加回伴奏后还清不清楚。',
    a: ['铃音独奏', 4, ['lead']],
    b: ['加入伴奏', 4, []],
  },
  音色与空间: {
    prompt: '听高处的短音一层层闪起来。注意加回琶音后，哪些声音仍然清楚。',
    a: ['关掉琶音', 8, ['drums', 'piano', 'lead', 'bass']],
    b: ['加回琶音', 8, []],
  },
  编曲与声部: {
    prompt: '先辨认持续的电钢琴和声，再听短促的铃音怎样浮到它上面。',
    a: ['只听电钢琴', 0, ['piano']],
    b: ['加上铃音', 0, ['lead', 'piano']],
  },
  结构与段落: {
    prompt: '两处旋律相同。比较开头与后面再现时的伴奏，听哪个段落像在收尾。',
    a: ['开头', 0, []],
    b: ['旋律再现', 24, []],
  },
  旋律与和声: {
    prompt:
      '两段从相同的低音开始。第二段弹得更密，开头的和弦里也有一个音升高了半音。听下一小节落下时的感觉。',
    a: ['第 3 小节起', 2, ['piano', 'bass']],
    b: ['第 11 小节起', 10, ['piano', 'bass']],
  },
}
