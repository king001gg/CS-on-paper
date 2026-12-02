// 纸上交锋 · PAPER STRIKE —— 墨水瓶手雷
//
// 一个很轻的投掷物：抛物线 → 落地/引信归零 → 范围墨爆。
// 充能状态是纯数值，投掷物本身用 Three.js 基础几何体，不引入物理引擎。
import * as THREE from 'three'
import { PALETTE } from './world.js'
import { integrateBody } from './world.js'
import { hasLineOfSight } from './combat.js'
import * as TEX from './textures.js'

const BASE_CHARGES = 2
const BASE_RECHARGE = 18
const BASE_DAMAGE = 70
const BASE_RADIUS = 4
const FUSE = 1.6

export class GrenadeSystem {
  constructor({ scene, world, effects, audio, enemies, onKilled, getMods }) {
    this.scene = scene
    this.world = world
    this.effects = effects
    this.audio = audio
    this.enemies = enemies
    this.onKilled = onKilled || (() => {})
    this.getMods = getMods || (() => null)

    this.charges = BASE_CHARGES
    this.rechargeTimer = 0
    this.active = []

    this.bodyGeo = new THREE.CylinderGeometry(0.085, 0.11, 0.2, 8)
    this.capGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.06, 8)
    this.bodyMat = new THREE.MeshToonMaterial({
      color: new THREE.Color(PALETTE.aqua),
      gradientMap: TEX.toonGradientMap()
    })
    this.capMat = new THREE.MeshToonMaterial({
      color: new THREE.Color(PALETTE.pink),
      gradientMap: TEX.toonGradientMap()
    })
  }

  get mods() {
    return this.getMods() || {}
  }

  maxCharges() {
    return BASE_CHARGES + Math.max(0, this.mods.grenadeMaxBonus || 0)
  }

  rechargeTime() {
    return BASE_RECHARGE * (this.mods.grenadeRechargeMult || 1)
  }

  /** 0..1，HUD 用来画充能条；满充能时恒为 1 */
  rechargeRatio() {
    if (this.charges >= this.maxCharges()) return 1
    return Math.max(0, Math.min(1, this.rechargeTimer / this.rechargeTime()))
  }

  throwFrom(origin, dir) {
    if (this.charges <= 0) return false
    this.charges -= 1

    const group = new THREE.Group()
    const body = new THREE.Mesh(this.bodyGeo, this.bodyMat)
    body.castShadow = true
    group.add(body)
    const cap = new THREE.Mesh(this.capGeo, this.capMat)
    cap.position.y = 0.12
    group.add(cap)

    group.position.copy(origin).addScaledVector(dir, 0.5)
    this.scene.add(group)

    const velocity = dir.clone().multiplyScalar(14)
    velocity.y += 4.5
    this.active.push({
      group,
      velocity,
      fuse: FUSE,
      age: 0,
      onGround: false
    })
    if (this.audio) this.audio.grenadeThrow()
    return true
  }

  update(dt) {
    // 充能：先补当前槽，槽满后多余时间不会囤到下个槽
    const max = this.maxCharges()
    if (this.charges >= max) {
      this.charges = max
      this.rechargeTimer = 0
    } else {
      this.rechargeTimer += dt
      const need = this.rechargeTime()
      while (this.rechargeTimer >= need && this.charges < max) {
        this.rechargeTimer -= need
        this.charges += 1
      }
      if (this.charges >= max) this.rechargeTimer = 0
    }

    for (let i = this.active.length - 1; i >= 0; i--) {
      const item = this.active[i]
      item.age += dt
      item.fuse -= dt
      const res = integrateBody(this.world.solids, item.group.position, item.velocity, dt, {
        radius: 0.12,
        height: 0.24,
        stepHeight: 0.2,
        onGround: item.onGround
      })
      item.onGround = res.onGround
      item.group.rotation.x += dt * 8
      item.group.rotation.z += dt * 5

      if (item.fuse <= 0 || (item.age > 0.25 && item.onGround)) {
        this.active.splice(i, 1)
        this._explode(item)
      }
    }
  }

  _explode(item) {
    const center = item.group.position.clone()
    center.y += 0.2
    this.scene.remove(item.group)

    const mods = this.mods
    const damage = BASE_DAMAGE * (mods.grenadeDamageMult || 1)
    const radius = BASE_RADIUS * (mods.grenadeRadiusMult || 1)

    for (const enemy of [...this.enemies.enemies]) {
      if (!enemy.alive) continue
      const planar = Math.hypot(enemy.position.x - center.x, enemy.position.z - center.z)
      if (planar > radius) continue
      // 爆心到胸口有墙挡着就不吃伤害；爆炸不绕柱
      if (!hasLineOfSight(this.world.solids, center, {
        x: enemy.position.x,
        y: enemy.position.y + 1.0,
        z: enemy.position.z
      })) continue

      const result = enemy.takeDamage(damage, 'body')
      if (typeof enemy.applySlow === 'function' && !result.died) {
        enemy.applySlow(0.65, 2)
      }
      if (result.died) {
        this.onKilled(enemy)
      }
    }

    if (this.effects) {
      this.effects.spawnPuff(center, new THREE.Vector3(0, 1, 0), 3.2)
      this.effects.spawnWord(center, '墨爆')
    }
    if (this.audio) this.audio.grenadeBoom()
  }

  /** 工兵印章：上限提高时立即补一格 */
  onUpgrade() {
    const max = this.maxCharges()
    this.charges = Math.min(max, this.charges + 1)
  }

  reset() {
    for (const item of this.active) this.scene.remove(item.group)
    this.active.length = 0
    this.charges = this.maxCharges()
    this.rechargeTimer = 0
  }

  clearActive() {
    for (const item of this.active) this.scene.remove(item.group)
    this.active.length = 0
  }
}
