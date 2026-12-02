// 波次导演：刷怪上限、预警期间的清波保护、波间切换与最终胜利
import test from 'node:test'
import assert from 'node:assert/strict'
import { WaveDirector, RUN_WAVES, DEFAULT_MAX_ALIVE } from './director.js'

const POINTS = [
  { x: 0, z: 0 },
  { x: 20, z: 0 },
  { x: 0, z: -20 },
  { x: 0, z: 20 }
]

function makeDirector(overrides = {}) {
  return new WaveDirector({
    waves: [{ id: 1, label: '测试波', entries: [{ type: 'grunt', count: 4 }] }],
    spawnPoints: POINTS,
    maxAlive: 2,
    rng: () => 0,
    firstSpawnDelay: 0,
    spawnInterval: 0.1,
    minSpawnDistance: 10,
    ...overrides
  })
}

function confirmAll(d) {
  while (d.inFlight > 0) d.confirmSpawn()
}

test('默认波次数据是 6 波、共 33 名敌人，且最后一波有 Boss', () => {
  assert.equal(RUN_WAVES.length, 6)
  let total = 0
  for (const wave of RUN_WAVES) {
    assert.ok(wave.entries.length > 0)
    assert.ok(wave.entries.every((e) => e.count > 0))
    total += wave.entries.reduce((n, e) => n + e.count, 0)
  }
  assert.equal(total, 33)
  assert.ok(RUN_WAVES[RUN_WAVES.length - 1].entries.some((e) => e.type === 'boss'))
})

test('单波可以覆写同屏上限与刷怪间隔', () => {
  const d = new WaveDirector({
    waves: [{
      id: 1,
      label: '覆写',
      entries: [{ type: 'grunt', count: 3 }],
      maxAlive: 1,
      spawnInterval: 0.5
    }],
    spawnPoints: POINTS,
    maxAlive: 5,
    rng: () => 0,
    firstSpawnDelay: 0,
    spawnInterval: 1.35
  })
  d.start()
  const events = d.update(1, { aliveCount: 0 })
  assert.equal(d.waveMaxAlive, 1)
  assert.equal(d.waveSpawnInterval, 0.5)
  assert.equal(events.filter((e) => e.type === 'spawn').length, 1)
  assert.equal(d.inFlight, 1)
})

test('start 进入第一波，初始状态正确', () => {
  const d = makeDirector()
  const snap = d.start()
  assert.equal(snap.wave, 1)
  assert.equal(snap.totalWaves, 1)
  assert.equal(snap.phase, 'fighting')
  assert.equal(snap.total, 4)
  assert.equal(d.isFighting, true)
})

test('同时存活 + 预警中的数量不超过 maxAlive', () => {
  const d = makeDirector()
  d.start()
  const events = d.update(0.5, { aliveCount: 0, playerPosition: { x: 0, z: 0 }, playerYaw: 0 })
  assert.equal(events.filter((e) => e.type === 'spawn').length, 2)
  assert.equal(d.inFlight, 2)
  assert.equal(d.queue.length, 2)

  const more = d.update(0.5, { aliveCount: 0 })
  assert.equal(more.filter((e) => e.type === 'spawn').length, 0, '槽位满了就不能再刷')

  confirmAll(d)
  const after = d.update(0.1, { aliveCount: 0 })
  assert.equal(after.filter((e) => e.type === 'spawn').length, 2)
})

test('刷怪预警未确认时不会被误判清波', () => {
  const d = makeDirector({ maxAlive: 5 })
  d.start()
  const events = d.update(10, { aliveCount: 0 })
  assert.equal(events.filter((e) => e.type === 'spawn').length, 4)
  assert.equal(d.inFlight, 4)
  const next = d.update(0.1, { aliveCount: 0 })
  assert.equal(next.length, 0, '还有 4 个在预警里，不能结束')
  assert.equal(d.phase, 'fighting')
})

test('全部生成并清空后进入波间休整', () => {
  const d = makeDirector({
    waves: [
      { id: 1, label: '一', entries: [{ type: 'grunt', count: 4 }] },
      { id: 2, label: '二', entries: [{ type: 'grunt', count: 2 }] }
    ]
  })
  d.start()
  d.update(1, { aliveCount: 0 })
  confirmAll(d)
  d.update(1, { aliveCount: 0 })
  confirmAll(d)
  const events = d.update(0.1, { aliveCount: 0 })
  assert.deepEqual(events.find((e) => e.type === 'intermission'), {
    type: 'intermission', wave: 1, nextWave: 2
  })
  assert.equal(d.isIntermission, true)
})

test('最后一波清空后直接判胜', () => {
  const d = makeDirector()
  d.start()
  d.update(1, { aliveCount: 0 })
  confirmAll(d)
  d.update(1, { aliveCount: 0 })
  confirmAll(d)
  const events = d.update(0.1, { aliveCount: 0 })
  assert.deepEqual(events.find((e) => e.type === 'won'), { type: 'won', wave: 1 })
  assert.equal(d.isWon, true)
})

test('beginNextWave 只在波间有效，并推进到下一波', () => {
  const d = new WaveDirector({
    waves: [
      { id: 1, label: '一', entries: [{ type: 'grunt', count: 1 }] },
      { id: 2, label: '二', entries: [{ type: 'grunt', count: 2 }] }
    ],
    spawnPoints: POINTS,
    maxAlive: 2,
    rng: () => 0,
    firstSpawnDelay: 0,
    spawnInterval: 0.1
  })
  d.start()
  assert.equal(d.beginNextWave(), false, '战斗中还不能跳波')
  d.update(1, { aliveCount: 0 })
  confirmAll(d)
  const events = d.update(0.1, { aliveCount: 0 })
  assert.equal(events[0].type, 'intermission')
  assert.equal(d.beginNextWave(), true)
  assert.equal(d.waveNumber, 2)
  assert.equal(d.isFighting, true)
  assert.equal(d.total, 2)

  d.update(1, { aliveCount: 0 })
  confirmAll(d)
  const won = d.update(0.1, { aliveCount: 0 })
  assert.equal(won[0].type, 'won')
  assert.equal(d.beginNextWave(), false, '已经赢了不能再开波')
})

test('出生点优先选远的，并尽量避开玩家正前方', () => {
  const d = new WaveDirector({
    spawnPoints: [
      { x: 0, z: 2 },      // 太近
      { x: 0, z: -20 },    // 正前方
      { x: 0, z: 20 }      // 背后
    ],
    minSpawnDistance: 10,
    rng: () => 0
  })
  const point = d.chooseSpawn({ x: 0, z: 0 }, 0)
  assert.deepEqual(point, { x: 0, z: 20 })
})

test('没有足够远的点时退回到全部出生点，不会崩溃', () => {
  const d = new WaveDirector({
    spawnPoints: [{ x: 1, z: 1 }, { x: 2, z: 2 }],
    minSpawnDistance: 100,
    rng: () => 0
  })
  const point = d.chooseSpawn({ x: 0, z: 0 }, 0)
  assert.ok(point.x === 1 || point.x === 2)
})

test('非战斗状态 update 不产生事件', () => {
  const d = makeDirector()
  assert.deepEqual(d.update(1, { aliveCount: 0 }), [])
  d.start()
  d.phase = 'intermission'
  assert.deepEqual(d.update(1, { aliveCount: 0 }), [])
  assert.equal(DEFAULT_MAX_ALIVE, 5)
})
