// 纸上交锋 · PAPER STRIKE —— 墨瓶掉落（回血）
//
// 敌人倒下后概率掉落墨瓶，玩家走过去自动拾取。做法刻意很轻：
// 共享几何/材质、只做一个上下浮动和旋转，不引物理、不做磁吸。
import * as THREE from 'three'
import { PALETTE } from './world.js'
import * as TEX from './textures.js'

export const PICKUP_LIFE = 20
export const COLLECT_RADIUS = 1.35

export class PickupManager {
  constructor(scene) {
    this.scene = scene
    this.items = []
    this.bodyGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.24, 8)
    this.neckGeo = new THREE.CylinderGeometry(0.05, 0.06, 0.07, 8)
    this.capGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.05, 8)
    this.ringGeo = new THREE.RingGeometry(0.16, 0.26, 18)
    this.bodyMat = new THREE.MeshToonMaterial({
      color: new THREE.Color(PALETTE.aqua),
      gradientMap: TEX.toonGradientMap()
    })
    this.capMat = new THREE.MeshToonMaterial({
      color: new THREE.Color(PALETTE.pink),
      gradientMap: TEX.toonGradientMap()
    })
    this.ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.aqua),
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  }

  spawn(x, y = 0, z, amount = 15) {
    const group = new THREE.Group()

    const body = new THREE.Mesh(this.bodyGeo, this.bodyMat)
    body.position.y = 0.16
    body.castShadow = true
    group.add(body)

    const neck = new THREE.Mesh(this.neckGeo, this.capMat)
    neck.position.y = 0.31
    group.add(neck)

    const cap = new THREE.Mesh(this.capGeo, this.capMat)
    cap.position.y = 0.36
    group.add(cap)

    const ring = new THREE.Mesh(this.ringGeo, this.ringMat)
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.02
    group.add(ring)

    group.position.set(x, y + 0.05, z)
    group.userData = {
      amount,
      life: PICKUP_LIFE,
      baseY: y + 0.05,
      phase: this.items.length * 1.7
    }
    this.scene.add(group)
    this.items.push(group)
    return group
  }

  /**
   * 推进动画、寿命与拾取。返回本帧被捡起的 [{ amount, x, z }]。
   * 拾取判定不要求玩家正对物品 —— 走过去自动吃，避免 FPS 里还要低头点。
   */
  update(dt, player) {
    const collected = []
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i]
      const data = item.userData
      data.life -= dt
      data.phase += dt

      item.position.y = data.baseY + 0.2 + Math.sin(data.phase * 3) * 0.06
      item.rotation.y += dt * 1.6
      item.visible = data.life > 3 || Math.floor(data.life * 6) % 2 === 0

      if (data.life <= 0) {
        this._remove(i)
        continue
      }
      if (!player || player.dead) continue

      const dx = item.position.x - player.position.x
      const dz = item.position.z - player.position.z
      if (dx * dx + dz * dz <= COLLECT_RADIUS * COLLECT_RADIUS) {
        collected.push({ amount: data.amount, x: item.position.x, z: item.position.z })
        this._remove(i)
      }
    }
    return collected
  }

  _remove(index) {
    const item = this.items[index]
    if (!item) return
    this.scene.remove(item)
    this.items.splice(index, 1)
  }

  clear() {
    for (const item of this.items) this.scene.remove(item)
    this.items.length = 0
  }
}
