import assert from 'node:assert/strict'
import test from 'node:test'
import { withGuides } from './study-list.mjs'
import { catalog } from '../src/catalog.ts'

const song = (id, priority) => ({
  id,
  title: '示例' + id,
  artist: '示例艺人',
  liked: true,
  playlistIds: ['home'],
  priority,
  priorityReasons: [],
})
const guide = (id) => ({
  id,
  topic: '音色与空间',
  focus: '问题' + id,
  fact: '资料' + id,
  insight: '解释',
  listen: '听辨',
  tryIt: '练习',
  sources: [{ label: '署名', url: 'https://example.com/about' }],
})
const frozen = [song('42', 75), song('21', 60)]
const library = {
  songs: [song('21', 70), song('42', 40), song('90', 90)],
  playlists: [{ id: 'home', kind: 'liked' }],
}
const guides = [guide('21'), { ...guide('42'), sources: [] }]

test('导读按歌曲编号和最初清单排序，排行榜可独立变化', () => {
  const joined = withGuides(library, frozen, guides)
  assert.equal(library.study, undefined)
  assert.equal(joined.study[0].guide.focus, '问题42')
  const jobs = [
    { id: 'failed', status: 'error', songId: '42' },
    { id: 'latest', status: 'done', songId: '21' },
    { id: 'older', status: 'done', songId: '21' },
  ]
  const result = catalog(joined, jobs, {})
  assert.deepEqual(
    result.study.map((s) => s.id),
    ['42', '21'],
  )
  assert.equal(result.study[0].priority, 40)
  assert.equal(result.study[1].job.id, 'latest')
  assert.equal(result.study.filter((s) => s.job).length, 1)
  assert.equal(result.byId.get('90').guide, undefined)
  assert.equal(result.scores[1].guide, guides[0])
})

test('取消红心的曲目留在原清单，切换账号不显示原账号的导读', () => {
  const updated = withGuides({ ...library, songs: [library.songs[0]] }, frozen, guides)
  const result = catalog(updated, [], {})
  assert.equal(result.liked.length, 1)
  assert.equal(result.study.length, 2)
  assert.equal(result.byId.get('42').liked, false)
  const other = { ...library, playlists: [{ id: 'another', kind: 'liked' }] }
  assert.equal(withGuides(other, frozen, guides), other)
})

test('拒绝漏项、重复、空白正文或危险的出处链接', () => {
  for (const bad of [
    [guides[0]],
    [guides[0], guides[0]],
    [{ ...guides[0], fact: ' ' }, guides[1]],
    [
      { ...guides[0], classification: { scope: '单曲', source: 1, tags: ['电子'], evidence: '说明' } },
      guides[1],
    ],
    [{ ...guides[0], sources: [{ label: '跳转', url: 'javascript:void(0)' }] }, guides[1]],
    [{ ...guides[0], sources: [{ label: '访问', url: 'https://example.net@evil.invalid/' }] }, guides[1]],
  ])
    assert.throws(() => withGuides(library, frozen, bad))
})

test('单曲的资料标签可检索，保留人工调整，其他艺人的线索不能被当作单曲实测', () => {
  const classification = { scope: '单曲', tags: ['House', '电子'], evidence: '访谈', source: 0 }
  const joined = withGuides(library, frozen, [{ ...guides[0], classification }, guides[1]])
  const item = (overrides = {}) => catalog(joined, [], overrides).byId.get('21')
  assert.equal(item().style.genre, 'House')
  assert.ok(item().style.evidence[0].includes('访谈'))
  assert.equal(item({ 21: '摇滚' }).style.genre, '摇滚')
  classification.scope = '艺人'
  assert.equal(item().style.confidence, '低')
})
