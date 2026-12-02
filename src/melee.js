// 近战扩展命中采样；距离、角色命中盒与实体遮挡复用枪械的权威解算。
import * as THREE from 'three'
import { resolveShot } from './combat.js'

/** 一次只命中一个目标；优先准心，未直中时在前方窄扇面内取最近可见目标。 */
export function resolveMelee(origin, direction, { solids = [], targets = [], maxDist = 2.2 } = {}) {
  const center = resolveShot(origin, direction, { solids, targets, maxDist })
  if (center.type === 'enemy') return center
  const right = new THREE.Vector3().crossVectors(direction, new THREE.Vector3(0, 1, 0))
  if (right.lengthSq() < 1e-8) right.set(1, 0, 0)
  right.normalize()
  const up = new THREE.Vector3().crossVectors(right, direction).normalize()
  const ray = new THREE.Vector3()
  let best = null
  for (const yaw of [-0.42, -0.28, -0.14, 0, 0.14, 0.28, 0.42]) {
    for (const pitch of [-0.12, 0, 0.12]) {
      if (yaw === 0 && pitch === 0) continue
      ray.copy(direction).addScaledVector(right, Math.tan(yaw)).addScaledVector(up, Math.tan(pitch)).normalize()
      const hit = resolveShot(origin, ray, { solids, targets, maxDist })
      if (hit.type === 'enemy' && (!best || hit.distance < best.distance)) best = hit
    }
  }
  return best || center
}
