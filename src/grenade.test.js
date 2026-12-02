// 墨水瓶手雷：充能、爆炸伤害/减速与击杀回调
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { GrenadeSystem } from './grenade.js'

function makeSystem(over = {}) {
  const scene = { add() {}, remove() {} }
  const enemies = { enemies: [] }
  const killed = []
  const g = new GrenadeSystem({
    scene,
    world: { solids: [] },
    effects: null,
    audio: null,
    enemies,
    getMods: () => ({}),
    onKilled: (e) => killed.push(e),
    ...over
  })
  return { g, enemies, killed }
}

function makeEnemy(hp = 100) {
  return {
    alive: true,
    position: { x: 0, y: 0, z: -2 },
    hp,
    slow: null,
    takeDamage(amount) {
      this.hp -= amount
      if (this.hp <= 0) {
        this.alive = false
        return { died: true, damage: amount }
      }
      return { died: false, damage: amount }
    },
    applySlow(factor, duration) {
      this.slow = { factor, duration }
    }
  }
}

test('投掷消耗一格，18 秒后补回', () => {
  const { g } = makeSystem()
  assert.equal(g.charges, 2)
  assert.equal(g.throwFrom(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1)), true)
  assert.equal(g.charges, 1)
  g.update(18)
  assert.equal(g.charges, 2)
  assert.equal(g.throwFrom(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1)), true)
  assert.equal(g.throwFrom(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1)), true)
  assert.equal(g.throwFrom(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1)), false, '没充能时不能投')
})

test('爆炸对范围内敌人造成伤害并减速', () => {
  const { g, enemies } = makeSystem()
  const e = makeEnemy(100)
  enemies.enemies.push(e)
  g._explode({ group: { position: new THREE.Vector3(0, 0, 0) } })
  assert.equal(e.hp, 30)
  assert.deepEqual(e.slow, { factor: 0.65, duration: 2 })
})

test('爆炸击杀会走 onKilled 回调，范围外不受伤', () => {
  const { g, enemies, killed } = makeSystem()
  const near = makeEnemy(30)
  const far = makeEnemy(100)
  far.position = { x: 90, y: 0, z: 0 }
  enemies.enemies.push(near, far)
  g._explode({ group: { position: new THREE.Vector3(0, 0, 0) } })
  assert.equal(near.alive, false)
  assert.equal(far.hp, 100)
  assert.deepEqual(killed, [near])
})

test('工兵印章提高上限并缩短充能', () => {
  const { g } = makeSystem({ getMods: () => ({ grenadeMaxBonus: 1, grenadeRechargeMult: 0.75 }) })
  assert.equal(g.maxCharges(), 3)
  g.onUpgrade()
  assert.equal(g.charges, 3)
  assert.ok(Math.abs(g.rechargeTime() - 13.5) < 1e-9)
  g.reset()
  assert.equal(g.charges, 3)
})
