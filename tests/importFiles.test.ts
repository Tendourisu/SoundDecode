import test from 'node:test'
import assert from 'node:assert/strict'
import { buildMatcher, fileProblem, stem, uploadOrder, needsVersionCheck } from '../src/importFiles.ts'

test('同专辑双语版的无标注曲名须确认版本，时长和艺人一致也不自动关联', () => {
  const original = { id: '1', title: '晨光', artist: 'Moon', album: '晨光（Korean ver.）' }
  const marked = { ...original, title: original.album, id: '2' }
  const match = buildMatcher([original, marked])
  assert.equal(needsVersionCheck(original), true)
  assert.equal(match('Moon - 晨光.wav'), undefined)
  assert.equal(match('02. 晨光.flac'), undefined)
  assert.equal(match('01. 晨光(Korean ver.).wav')?.id, '2')
  assert.equal(needsVersionCheck({ ...original, album: '晨光' }), false)
})

test('文件名匹配全角、艺人前后缀和序号，拒绝同名歧义与部分命中', () => {
  const songs = [
    { id: '1', title: '夏天', artist: '月亮 / 星星' },
    { id: '2', title: '夏天', artist: '太阳' },
    { id: '3', title: 'Air', artist: 'Sora' },
    { id: '4', title: '01. Intro', artist: 'Moon' },
    { id: '5', title: 'Intro', artist: 'Sun' },
  ]
  const find = buildMatcher(songs)
  assert.equal(find('夏天.wav'), undefined)
  assert.equal(find('月亮、星星 - 夏天.mp3')?.id, '1')
  assert.equal(find('夏天_太阳.FLAC')?.id, '2')
  assert.equal(find('03. SORA - Ａｉｒ.ogg')?.id, '3')
  assert.equal(find('01. Intro.aac')?.id, '4')
  assert.equal(find('Air (Live).opus'), undefined)
  assert.equal(find('其他艺人 - Air.mp3'), undefined)
  assert.equal(stem('Me. And. You.aiff'), 'Me. And. You')
})

test('文件格式、空文件和大小上限与服务端一致', () => {
  const max = 256 * 1024 * 1024
  for (const ext of 'wav FLAC mp3 m4a aac ogg opus aif aiff ape webm wma'.split(' ')) {
    assert.equal(fileProblem({ name: 'demo.' + ext, size: max }), '')
  }
  assert.ok(fileProblem({ name: 'demo.wav', size: max + 1 }))
  assert.ok(fileProblem({ name: 'demo.ogg', size: 0 }))
  assert.ok(fileProblem({ name: 'demo.ncm', size: 10 }))
  assert.ok(fileProblem({ name: '.wav', size: 10 }))
})

test('按关联歌曲优先级提交，等分时保留选择顺序，不更改预览数组', () => {
  const files = [
    { id: 0 },
    { id: 1, song: { priority: 80 } },
    { id: 2, song: { priority: 80 } },
    { id: 3, song: { priority: 90 } },
  ]
  assert.deepEqual(
    uploadOrder(files).map((x) => x.id),
    [3, 1, 2, 0],
  )
  assert.equal(files[0].id, 0)
})
