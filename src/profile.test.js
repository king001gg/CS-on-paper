import test from 'node:test'
import assert from 'node:assert/strict'
import { createProfileStore, DEFAULT_SETTINGS, PROFILE_KEY } from './profile.js'

function memory() {
  const items = new Map()
  return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, v) }
}

test('本地设置和成绩可重新读取，空存储提供专业默认值', () => {
  const storage = memory()
  const p = createProfileStore(storage)
  assert.deepEqual(p.settings, DEFAULT_SETTINGS)
  p.updateSettings({ sensitivity: 1.5, volume: 0.3, muted: true, quality: 'low' })
  p.recordRun({ win: true, score: 9000, wave: 6, seconds: 120 })
  const restored = createProfileStore(storage)
  assert.deepEqual(restored.settings, p.settings)
  assert.deepEqual(restored.records, p.records)
  assert.equal(restored.records.clears, 1)
})

test('存储异常、坏 JSON、未知版本和空字段不会阻止游戏启动', () => {
  const throwing = { getItem() { throw Error('blocked') }, setItem() { throw Error('quota') } }
  assert.doesNotThrow(() => {
    const p = createProfileStore(throwing)
    p.updateSettings({ volume: 0 })
    p.recordRun({ score: 100 })
  })
  for (const raw of ['{bad', 'null', '[]', '{"version":2}', '{"version":1,"settings":null,"records":null}']) {
    const p = createProfileStore({ getItem: () => raw, setItem() {} })
    assert.deepEqual(p.settings, DEFAULT_SETTINGS)
    assert.equal(p.records.runs, 0)
  }
})

test('设置拒绝非法类型，限制灵敏度与音量，并隐藏内部状态引用', () => {
  const p = createProfileStore(null)
  p.updateSettings({ volume: 99, sensitivity: -1, quality: 'ultra', muted: 'yes' })
  assert.equal(p.settings.volume, 1)
  assert.equal(p.settings.sensitivity, 0.25)
  assert.equal(p.settings.quality, 'balanced')
  assert.equal(p.settings.muted, false)
  const copy = p.settings
  copy.volume = 0
  assert.equal(p.settings.volume, 1)
})

test('单人纪录累计场次、通关数、最高分与最快通关，失败不覆盖纪录', () => {
  const p = createProfileStore(null)
  p.recordRun({ win: true, score: 8000, wave: 6, seconds: 150 })
  p.recordRun({ win: false, score: 3000, wave: 3, seconds: 20 })
  p.recordRun({ win: true, score: 10000, wave: 6, seconds: 140 })
  assert.equal(p.records.runs, 3)
  assert.equal(p.records.clears, 2)
  assert.equal(p.records.bestScore, 10000)
  assert.equal(p.records.bestWave, 6)
  assert.equal(p.records.bestTime, 140)
})

test('恶意或旧版存档中的数值经过约束', () => {
  const storage = memory()
  storage.setItem(PROFILE_KEY, JSON.stringify({ version: 1, records: { runs: 2, clears: 200, bestWave: 999, bestScore: -20 } }))
  const p = createProfileStore(storage)
  assert.equal(p.records.clears, 2)
  assert.equal(p.records.bestWave, 6)
  assert.equal(p.records.bestScore, 0)
})
