import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { resolveMelee } from './melee.js'
import { resolveShot } from './combat.js'
import { createLoadout } from './loadout.js'
import { Player } from './player.js'
import { Enemy } from './enemies.js'
import { Match, MODE, TEAM } from './match.js'
import { WeaponView } from './weapons.js'
import { WEAPONS } from './weapon-state.js'

const V = (x, y, z) => new THREE.Vector3(x, y, z)
const forward = V(0, 0, -1)
const target = (id, x, z, extra = {}) => ({ id, position: V(x, 0, z), alive: true, ...extra })
const arena = { solids: [], playerSpawn: { x: 0, z: 0 }, nav: null }
const attack = { firePressed: true, fireHeld: true }

test('纸刃以命中盒接触点限距，2.2 米内可命中，边界外不命中', () => {
  const origin = V(0, 0.79, 0)
  // 身体椭球前表面距中心 0.32 米；测接触距离，不能误把中心距离当射程。
  const inside = target('inside', 0, -(WEAPONS.knife.range + 0.32 - 0.001))
  const outside = target('outside', 0, -(WEAPONS.knife.range + 0.32 + 0.001))
  const hit = resolveMelee(origin, forward, { targets: [inside] })
  assert.equal(hit.enemy, inside)
  assert.equal(hit.part, 'body')
  assert.ok(Math.abs(hit.distance - 2.199) < 1e-8)
  assert.equal(resolveMelee(origin, forward, { targets: [outside] }).type, 'none')
})

test('纸刃不会命中身后或侧面的目标', () => {
  const targets = [target('behind', 0, 1.5), target('left', -1.5, 0), target('right', 1.5, 0)]
  assert.equal(resolveMelee(V(0, 1.55, 0), forward, { targets }).type, 'none')
})

test('准心未直中时，纸刃扇面可以命中左右侧前方', () => {
  for (const x of [-0.9, 0.9]) {
    const enemy = target('side', x, -1.8)
    const origin = V(0, 1.55, 0)
    assert.equal(resolveShot(origin, forward, { solids: [], targets: [enemy], maxDist: 2.2 }).type, 'none')
    const hit = resolveMelee(origin, forward, { targets: [enemy] })
    assert.equal(hit.enemy, enemy)
    assert.ok(hit.distance <= 2.2)
  }
})

test('完全遮挡扇面的箱体与圆柱均不能被纸刃穿透', () => {
  const targets = [target('center', 0, -1.9), target('side', 0.7, -1.8)]
  const covers = [
    { kind: 'box', minX: -2, maxX: 2, minY: -1, maxY: 4, minZ: -1.15, maxZ: -0.85 },
    { kind: 'cyl', x: 0, z: -1, r: 0.75, minY: -1, maxY: 4 }
  ]
  for (const cover of covers) {
    const hit = resolveMelee(V(0, 1.55, 0), forward, { solids: [cover], targets })
    assert.equal(hit.type, 'wall', `${cover.kind} 不应被侧向采样绕穿`)
    assert.equal(hit.hit.solid, cover)
  }
})

test('每条扇面采样独立查遮挡，墙后侧前方目标不能被扫中', () => {
  const origin = V(0, 1.55, 0)
  const enemy = target('covered-side', 0.9, -1.8)
  const wall = { kind: 'box', minX: 0.1, maxX: 1.4, minY: -1, maxY: 4, minZ: -1.25, maxZ: -0.75 }
  assert.equal(resolveMelee(origin, forward, { targets: [enemy] }).enemy, enemy)
  assert.notEqual(resolveMelee(origin, forward, { solids: [wall], targets: [enemy] }).type, 'enemy')
})

test('准心直中优先于更近的侧前方目标，结果与目标列表顺序无关', () => {
  const center = target('center', 0, -2)
  const side = target('near-side', 0.65, -1.1)
  const origin = V(0, 0.79, 0)
  const sideOnly = resolveMelee(origin, forward, { targets: [side] })
  assert.equal(sideOnly.enemy, side)
  for (const targets of [[side, center], [center, side]]) {
    const hit = resolveMelee(origin, forward, { targets })
    assert.equal(hit.enemy, center)
    assert.ok(sideOnly.distance < hit.distance)
  }
})

test('未直中时只返回最近的可见目标，死亡目标不参与挥砍', () => {
  const near = target('near', 0.65, -1.1)
  const far = target('far', -0.9, -1.8)
  const dead = target('dead', 0, -0.8, { alive: false })
  const hit = resolveMelee(V(0, 0.79, 0), forward, { targets: [far, dead, near] })
  assert.equal(hit.enemy, near)
})

function meleeLoadout(kind, part) {
  const shooter = new Player(arena, { id: 'shooter', team: TEAM.A })
  shooter.reset({ x: 0, z: 0 })
  shooter.pitch = Math.atan2((part === 'head' ? 1.55 : 0.79) - shooter.eyeY, 1.8)
  const enemy = kind === 'enemy'
    ? new Enemy(arena, 0, { x: 0, z: -1.8 }, { headless: true })
    : new Player(arena, { id: 'target', team: TEAM.B })
  if (kind === 'player') enemy.reset({ x: 0, z: -1.8 })
  const match = new Match({ world: arena, mode: kind === 'enemy' ? MODE.SOLO : MODE.DUEL })
  match.addPlayer(shooter)
  if (kind === 'enemy') match.setEnemies([enemy])
  else match.addPlayer(enemy)
  const calls = { damage: [], audio: [], swings: [], hits: [], tracers: [], noise: [] }
  const realDamage = match.damage.bind(match)
  match.damage = (...args) => { calls.damage.push(args); return realDamage(...args) }
  const loadout = createLoadout(shooter, {
    weaponId: 'knife', world: arena, match,
    weaponView: {
      fire: (id) => calls.swings.push(id),
      muzzleWorldPosition: () => assert.fail('纸刃不应请求枪口位置')
    },
    audio: {
      shoot: (id) => calls.audio.push(id), hitMarker() {}, enemyDown() {},
      reloadStart: () => assert.fail('纸刃不应开始换弹'),
      reloadEnd: () => assert.fail('纸刃不应结束换弹'),
      dryFire: () => assert.fail('纸刃不应触发空仓声')
    },
    effects: {
      spawnTracer: (...args) => calls.tracers.push(args),
      hitCharacter: (...args) => calls.hits.push(args), impact() {}
    },
    enemies: { alertNoise: (...args) => calls.noise.push(args) }
  })
  return { shooter, enemy, loadout, calls, match }
}

for (const kind of ['enemy', 'player']) {
  for (const part of ['body', 'head']) {
    test(`纸刃通过统一 loadout/Match 结算真实 ${kind} 的 ${part}，不产生枪械后坐或弹道`, () => {
      const { enemy, loadout, calls } = meleeLoadout(kind, part)
      const before = enemy.health
      const damage = Math.min(before, part === 'head' ? 90 : 55)
      let event
      loadout.updateCombat(0, attack, { onShot: (e) => { event = e } })
      assert.equal(event.weapon, 'knife')
      assert.equal(event.shot.enemy, enemy)
      assert.equal(event.shot.part, part)
      assert.equal(event.shot.damage, damage)
      assert.equal(enemy.health, before - damage)
      assert.equal(calls.damage.length, 1)
      assert.equal(calls.damage[0][0], enemy)
      assert.equal(calls.damage[0][1], part === 'head' ? 90 : 55)
      assert.equal(calls.damage[0][2], part)
      assert.deepEqual(calls.swings, ['knife'])
      assert.deepEqual(calls.audio, ['knife'])
      assert.equal(calls.hits.length, 1)
      assert.equal(calls.tracers.length, 0)
      assert.equal(calls.noise.length, 0)
      assert.equal(loadout.recoilVel, 0)
      assert.equal(loadout.recoilPitch, 0)
      assert.deepEqual(loadout.stats, { shots: 1, hits: 1, kills: damage === before ? 1 : 0, headshots: part === 'head' ? 1 : 0 })
    })
  }
}

test('单刀多目标只对准心目标结算一次伤害', () => {
  const { enemy, loadout, calls, match } = meleeLoadout('enemy', 'body')
  const side = new Enemy(arena, 1, { x: 0.7, z: -1.2 }, { headless: true })
  const sideHealth = side.health
  match.setEnemies([side, enemy])
  loadout.updateCombat(0, attack)
  assert.equal(calls.damage.length, 1)
  assert.equal(calls.damage[0][0], enemy)
  assert.equal(enemy.health, enemy.maxHealth - 55)
  assert.equal(side.health, sideHealth)
})

test('近战本地预测保留挥砍反馈，但不能扣血或累计命中', () => {
  const { enemy, loadout, calls } = meleeLoadout('player', 'body')
  loadout.updateCombat(0, attack, { predictOnly: true })
  assert.equal(enemy.health, 100)
  assert.equal(calls.damage.length, 0)
  assert.equal(calls.hits.length, 0)
  assert.equal(loadout.stats.hits, 0)
  assert.deepEqual(calls.swings, ['knife'])
  assert.equal(calls.tracers.length, 0)
})

test('纸刃未命中时攻击事件终点止于 2.2 米，无远程弹道', () => {
  const { enemy, loadout, calls } = meleeLoadout('player', 'body')
  enemy.position.z = -10
  let event
  loadout.updateCombat(0, attack, { onShot: (e) => { event = e } })
  assert.equal(event.shot.type, 'none')
  assert.ok(Math.abs(event.origin.distanceTo(event.endPoint) - 2.2) < 1e-9)
  assert.equal(enemy.health, 100)
  assert.equal(calls.tracers.length, 0)
})

test('第一人称纸刃挥砍只推进动作计时，不触发枪口火光与枪械后坐', () => {
  const view = { slashTimer: 0, recoilVel: 0, muzzleTimer: 0, boltT: 0, flash: { visible: false } }
  WeaponView.prototype.fire.call(view, 'knife')
  assert.equal(view.slashTimer, 0.4)
  assert.equal(view.recoilVel, 0)
  assert.equal(view.muzzleTimer, 0)
  assert.equal(view.boltT, 0)
  assert.equal(view.flash.visible, false)
})

test('从刚开火的枪切刀时立即清除残留枪口火光', () => {
  const view = {
    models: { smg: { visible: true }, sniper: { visible: false }, knife: { visible: false } },
    recoil: 1, recoilVel: 2, boltT: 0.3, reloadT: 0.2, slashTimer: 0,
    muzzleTimer: 0.055, flash: { visible: true }, baseFov: 75,
    updateCameraFov() {}
  }
  WeaponView.prototype.setWeapon.call(view, 'knife')
  assert.equal(view.current, 'knife')
  assert.equal(view.models.knife.visible, true)
  assert.equal(view.models.smg.visible, false)
  assert.equal(view.flash.visible, false)
  assert.equal(view.muzzleTimer, 0)
  assert.equal(view.recoil, 0)
  assert.equal(view.recoilVel, 0)
})
