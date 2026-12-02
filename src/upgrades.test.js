// 印章：抽取去重、效果叠加与一次性领取
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  STAMP_POOL, createUpgradeState, rollStamps, takeStamp, applyEffect, stampById
} from './upgrades.js'

test('抽 3 张不重复', () => {
  const s = createUpgradeState()
  const cards = rollStamps(s, 3, () => 0.42)
  assert.equal(cards.length, 3)
  assert.equal(new Set(cards.map((c) => c.id)).size, 3)
})

test('不会抽到已经拿过的印章', () => {
  const s = createUpgradeState()
  takeStamp(s, 'redpen')
  const cards = rollStamps(s, 3, () => 0.1)
  assert.equal(cards.length, 3)
  assert.equal(cards.some((c) => c.id === 'redpen'), false)
})

test('剩余不足时只返回剩余的', () => {
  const s = createUpgradeState()
  for (const stamp of STAMP_POOL.slice(0, STAMP_POOL.length - 1)) takeStamp(s, stamp.id)
  const cards = rollStamps(s, 3, () => 0.1)
  assert.equal(cards.length, 1)
  assert.equal(cards[0].id, STAMP_POOL[STAMP_POOL.length - 1].id)
})

test('拿印章会叠加对应的修正值', () => {
  const s = createUpgradeState()
  takeStamp(s, 'redpen')
  takeStamp(s, 'tape')
  takeStamp(s, 'sketch')
  takeStamp(s, 'inkslow')
  assert.equal(s.mods.headshotMult, 1.5)
  assert.equal(s.mods.maxHealthBonus, 25)
  assert.ok(Math.abs(s.mods.moveSpeedMult - 1.12) < 1e-9)
  assert.deepEqual(s.mods.slowOnHit, { factor: 0.75, duration: 1.5 })
  assert.deepEqual(s.owned, ['redpen', 'tape', 'sketch', 'inkslow'])
})

test('1b 新增印章分别写入换弹/弹匣/吸血/回响修正值', () => {
  const s = createUpgradeState()
  takeStamp(s, 'fasthands')
  takeStamp(s, 'mag')
  takeStamp(s, 'lifesteal')
  takeStamp(s, 'burst')
  assert.equal(s.mods.reloadMult, 0.7)
  assert.equal(s.mods.magMult, 1.5)
  assert.equal(s.mods.headshotHeal, 5)
  assert.deepEqual(s.mods.killBurst, { damage: 50, radius: 3 })
  assert.deepEqual(s.owned, ['fasthands', 'mag', 'lifesteal', 'burst'])
})

test('P2 印章写入射速/破甲/减伤/手雷修正值', () => {
  const s = createUpgradeState()
  takeStamp(s, 'rapid')
  takeStamp(s, 'pierce')
  takeStamp(s, 'grit')
  takeStamp(s, 'engineer')
  assert.equal(s.mods.fireRateMult, 1.15)
  assert.equal(s.mods.shieldPierce, 0.5)
  assert.ok(Math.abs(s.mods.damageTakenMult - 0.85) < 1e-9)
  assert.equal(s.mods.grenadeMaxBonus, 1)
  assert.equal(s.mods.grenadeRechargeMult, 0.75)
  assert.deepEqual(s.owned, ['rapid', 'pierce', 'grit', 'engineer'])
})

test('同一枚印章不能拿两次', () => {
  const s = createUpgradeState()
  assert.ok(takeStamp(s, 'redpen'))
  assert.equal(takeStamp(s, 'redpen'), null)
  assert.equal(s.mods.headshotMult, 1.5)
})

test('未知 id 不改变状态', () => {
  const s = createUpgradeState()
  assert.equal(takeStamp(s, 'nope'), null)
  assert.equal(takeStamp(s, ''), null)
  assert.deepEqual(s.owned, [])
  assert.equal(s.mods.headshotMult, 1)
})

test('applyEffect 可以直接叠加数值型效果', () => {
  const mods = { headshotMult: 1, maxHealthBonus: 0, moveSpeedMult: 1, slowOnHit: null }
  applyEffect(mods, { headshotMult: 1.5 })
  applyEffect(mods, { headshotMult: 1.2 })
  assert.ok(Math.abs(mods.headshotMult - 1.8) < 1e-9)
})

test('stampById 对已知/未知 id 的行为', () => {
  assert.equal(stampById('redpen').name, '红笔批注')
  assert.equal(stampById('nope'), null)
})
