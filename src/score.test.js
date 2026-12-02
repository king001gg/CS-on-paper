// 连杀、得分与评级：窗口、倍率、类型加成与评级边界
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createScoreState, updateScore, registerKill, registerWaveClear, rankFor,
  COMBO_WINDOW, MAX_COMBO
} from './score.js'

test('首次击杀从 ×1 开始，并立刻开启连杀窗口', () => {
  const s = createScoreState()
  const r = registerKill(s, { part: 'body', enemyType: 'grunt' })
  assert.equal(r.combo, 1)
  assert.equal(r.multiplier, 1)
  assert.equal(r.gained, 100)
  assert.equal(s.comboTimer, COMBO_WINDOW)
  assert.equal(s.kills, 1)
})

test('窗口内连续击杀提高倍率，爆头与威胁类型额外加分', () => {
  const s = createScoreState()
  registerKill(s, { part: 'body', enemyType: 'grunt' })
  const r = registerKill(s, { part: 'head', enemyType: 'marksman' })
  assert.equal(r.combo, 2)
  assert.equal(r.multiplier, 1.25)
  // (100 + 50 爆头 + 40 狙击手) × 1.25 = 237.5 → 238
  assert.equal(r.gained, 238)
  assert.equal(s.headshots, 1)
})

test('连杀倍率有上限', () => {
  const s = createScoreState()
  for (let i = 0; i < 10; i++) registerKill(s)
  assert.equal(s.combo, MAX_COMBO)
  assert.equal(s.bestCombo, MAX_COMBO)
})

test('超过窗口后连杀清零，下一杀重新从 ×1 开始', () => {
  const s = createScoreState()
  registerKill(s)
  updateScore(s, COMBO_WINDOW + 0.01)
  assert.equal(s.combo, 0)
  const r = registerKill(s)
  assert.equal(r.combo, 1)
  assert.equal(r.multiplier, 1)
})

test('清波奖励按波次递增', () => {
  const s = createScoreState()
  assert.equal(registerWaveClear(s, 1), 200)
  assert.equal(registerWaveClear(s, 3), 600)
  assert.equal(s.score, 800)
})

test('评级按分数阈值返回', () => {
  assert.equal(rankFor(0), 'C')
  assert.equal(rankFor(5499), 'C')
  assert.equal(rankFor(5500), 'B')
  assert.equal(rankFor(7500), 'A')
  assert.equal(rankFor(9000), 'S')
  assert.equal(rankFor(99999), 'S')
})
