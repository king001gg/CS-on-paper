// 纸上交锋 · PAPER STRIKE —— 可爱的大头小豆人：造型、AI、导航与伤害
import * as THREE from 'three'
import { PALETTE, makeRng } from './sketch.js'
import * as TEX from './textures.js'
import { PHYS, integrateBody, nearestNode, findPath, smoothPath } from './world.js'
import { hasLineOfSight, resolveShot, raycastSolids } from './combat.js'

export const ENEMY_CONFIG = {
  maxHealth: 80,
  eyeHeight: 1.5,
  patrolSpeed: 2.4,
  chaseSpeed: 4.0,
  turnSpeed: 3.6,
  attackRange: 24,
  preferredRange: 11,
  detectRange: 26,
  fovDegrees: 62,
  closeRange: 5,
  telegraph: 0.85,
  minTelegraph: 0.6,
  cooldownMin: 2.3,
  cooldownMax: 3.6,
  cooldownFloor: 1.2,
  damage: 10,
  hitChanceNear: 0.53,
  hitChanceFar: 0.23,
  memory: 7,
  noiseRadius: 18,
  deathDuration: 1.15,
  separation: 1.02
}

/**
 * 敌人原型。grunt 保留 ENEMY_CONFIG 的全部旧数值，另外两种只覆写有差异的字段。
 *
 * 设计上每种原型只提出一个战术问题：
 *   grunt    中距离压制        → 点射/掩体
 *   rusher   近身冲锋          → 后撤/爆发/优先击杀
 *   marksman 远距离激光锁定    → 断视线/绕后/贴脸
 */
export const ENEMY_TYPES = {
  grunt: {
    ...ENEMY_CONFIG,
    id: 'grunt',
    name: '豆兵'
  },
  rusher: {
    ...ENEMY_CONFIG,
    id: 'rusher',
    name: '冲刺豆',
    maxHealth: 45,
    patrolSpeed: 2.9,
    chaseSpeed: 6.2,
    turnSpeed: 4.4,
    attackRange: 2.6,
    preferredRange: 0,
    detectRange: 26,
    closeRange: 2.6,
    telegraph: 0.55,
    minTelegraph: 0.55,
    cooldownMin: 1.6,
    cooldownMax: 2.2,
    cooldownFloor: 1.2,
    damage: 20,
    memory: 5,
    fovDegrees: 100,
    separation: 0.92
  },
  marksman: {
    ...ENEMY_CONFIG,
    id: 'marksman',
    name: '尺规狙',
    maxHealth: 60,
    patrolSpeed: 1.9,
    chaseSpeed: 3.3,
    turnSpeed: 3.4,
    attackRange: 34,
    preferredRange: 22,
    detectRange: 34,
    closeRange: 8,
    telegraph: 1.1,
    minTelegraph: 1.1,
    cooldownMin: 2.8,
    cooldownMax: 3.4,
    cooldownFloor: 2.2,
    damage: 25,
    memory: 8,
    fovDegrees: 70
  },
  shield: {
    ...ENEMY_CONFIG,
    id: 'shield',
    name: '铁皮本',
    maxHealth: 120,
    patrolSpeed: 2.0,
    chaseSpeed: 3.2,
    turnSpeed: 2.6,
    attackRange: 16,
    preferredRange: 9,
    detectRange: 26,
    closeRange: 5,
    telegraph: 0.8,
    minTelegraph: 0.8,
    cooldownMin: 2.6,
    cooldownMax: 3.4,
    cooldownFloor: 1.8,
    damage: 12,
    memory: 8,
    fovDegrees: 70,
    separation: 1.1
  },
  splitter: {
    ...ENEMY_CONFIG,
    id: 'splitter',
    name: '墨滴',
    maxHealth: 50,
    patrolSpeed: 2.8,
    chaseSpeed: 4.4,
    turnSpeed: 4.0,
    attackRange: 2.4,
    preferredRange: 0,
    detectRange: 24,
    closeRange: 2.4,
    telegraph: 0.5,
    minTelegraph: 0.5,
    cooldownMin: 1.6,
    cooldownMax: 2.2,
    cooldownFloor: 1.2,
    damage: 8,
    memory: 5,
    fovDegrees: 100,
    separation: 0.88
  },
  splitter_mini: {
    ...ENEMY_CONFIG,
    id: 'splitter_mini',
    name: '小墨滴',
    maxHealth: 20,
    patrolSpeed: 3.2,
    chaseSpeed: 5.6,
    turnSpeed: 5.0,
    attackRange: 2.0,
    preferredRange: 0,
    detectRange: 26,
    closeRange: 2.0,
    telegraph: 0.4,
    minTelegraph: 0.4,
    cooldownMin: 1.2,
    cooldownMax: 1.8,
    cooldownFloor: 1.0,
    damage: 6,
    memory: 4,
    fovDegrees: 110,
    separation: 0.7
  },
  boss: {
    ...ENEMY_CONFIG,
    id: 'boss',
    name: '墨水瓶大王',
    maxHealth: 900,
    patrolSpeed: 1.2,
    chaseSpeed: 1.8,
    turnSpeed: 2.0,
    attackRange: 34,
    preferredRange: 16,
    detectRange: 40,
    closeRange: 8,
    telegraph: 1.0,
    minTelegraph: 1.0,
    cooldownMin: 2.4,
    cooldownMax: 3.0,
    cooldownFloor: 1.6,
    damage: 8,
    memory: 12,
    fovDegrees: 120,
    separation: 1.5
  }
}

export const SHIRT_COLORS = [PALETTE.shirtOrange, PALETTE.shirtBlue, PALETTE.shirtYellow]
// 队色不再只是上衣：兜帽滚边、墨汁罐、触手头发、鞋头都跟着它走
const TEAM_INKS = [PALETTE.orange, PALETTE.blue, PALETTE.yellow]
const SKIN = PALETTE.skin
const FACE_STYLES = TEX.FACE_STYLES

export function hitChanceAt(distance) {
  const t = Math.max(0, Math.min(1, (distance - ENEMY_CONFIG.closeRange) / (ENEMY_CONFIG.attackRange - ENEMY_CONFIG.closeRange)))
  return ENEMY_CONFIG.hitChanceNear + (ENEMY_CONFIG.hitChanceFar - ENEMY_CONFIG.hitChanceNear) * t
}

// ---------------------------------------------------------------------------
// 造型
// ---------------------------------------------------------------------------
const matCache = new Map()
function toonMat(color, o = {}) {
  const key = color + '|' + JSON.stringify(o)
  if (!matCache.has(key)) {
    matCache.set(key, new THREE.MeshToonMaterial({
      color: new THREE.Color(color),
      gradientMap: TEX.toonGradientMap(),
      transparent: !!o.transparent,
      opacity: o.opacity ?? 1,
      alphaTest: o.alphaTest ?? 0,
      side: o.side ?? THREE.FrontSide
    }))
  }
  return matCache.get(key)
}
let outlineMat = null
function getOutlineMat() {
  if (!outlineMat) outlineMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE.ink), side: THREE.BackSide })
  return outlineMat
}

const SPHERE = new THREE.SphereGeometry(1, 18, 12)
const CYL = new THREE.CylinderGeometry(1, 1, 1, 12)
const BOX = new THREE.BoxGeometry(1, 1, 1)
const CONE = new THREE.ConeGeometry(1, 1, 8)
const TORUS = new THREE.TorusGeometry(1, 0.14, 6, 18)
const UP = new THREE.Vector3(0, 1, 0)
// 兜帽是个略超过半球的球冠；所有角色共用一份几何体
const HOOD_GEO = new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.54)

/**
 * 通用零件：缩放共享几何体、可选地再套一层 BackSide 墨线。
 * 材质参数与造型参数分开，避免 toonMat 的缓存键被无关选项撑爆。
 */
function part(parent, geo, color, x, y, z, sx, sy, sz, o = {}) {
  const { outline, pad, rx, ry, rz, ...matOpts } = o
  const mesh = new THREE.Mesh(geo, toonMat(color, matOpts))
  mesh.position.set(x, y, z)
  mesh.scale.set(sx, sy, sz)
  mesh.rotation.set(rx || 0, ry || 0, rz || 0)
  parent.add(mesh)
  if (outline) {
    const p = pad ?? 0.03
    const line = new THREE.Mesh(geo, getOutlineMat())
    line.position.copy(mesh.position)
    line.rotation.copy(mesh.rotation)
    line.scale.set(sx + p, sy + p, sz + p)
    parent.add(line)
  }
  return mesh
}

function ellipsoid(parent, rx, ry, rz, x, y, z, color, o = {}) {
  const mesh = new THREE.Mesh(SPHERE, toonMat(color, o))
  mesh.scale.set(rx, ry, rz)
  mesh.position.set(x, y, z)
  mesh.castShadow = false
  parent.add(mesh)
  if (o.outline !== false) {
    const line = new THREE.Mesh(SPHERE, getOutlineMat())
    const pad = o.pad ?? 0.045
    line.scale.set(rx + pad, ry + pad, rz + pad)
    line.position.set(x, y, z)
    parent.add(line)
  }
  return mesh
}

function capsule(parent, r, h, x, y, z, color, o = {}) {
  const mesh = new THREE.Mesh(CYL, toonMat(color, o))
  mesh.scale.set(r, h, r)
  mesh.position.set(x, y, z)
  parent.add(mesh)
  if (o.outline !== false) {
    const line = new THREE.Mesh(CYL, getOutlineMat())
    line.scale.set(r + 0.04, h + 0.04, r + 0.04)
    line.position.set(x, y, z)
    parent.add(line)
  }
  return mesh
}

/** 与头形一致的曲面贴片：把平面网格投影到头部椭球表面，五官不会悬空 */
function facePatchGeometry(halfW = 0.26, halfH = 0.27, rx = 0.43, ry = 0.45, rz = 0.38, seg = 10) {
  const positions = []
  const uvs = []
  const indices = []
  const top = 0.22
  const bottom = -0.3
  for (let j = 0; j <= seg; j++) {
    const v = j / seg
    const y = bottom + (top - bottom) * v
    for (let i = 0; i <= seg; i++) {
      const u = i / seg
      const x = -halfW + halfW * 2 * u
      const k = 1 - (x / rx) * (x / rx) - (y / ry) * (y / ry)
      const z = -rz * Math.sqrt(Math.max(0.06, k)) * 1.035
      positions.push(x, y, z)
      uvs.push(u, v)
    }
  }
  for (let j = 0; j < seg; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * (seg + 1) + i
      const b = a + 1
      const c = a + seg + 1
      const d = c + 1
      indices.push(a, c, b, b, c, d)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

let faceGeo = null

// 触手头发：四条逐渐收细的管子合成一份几何体（颜色层 + 墨线层各一次 draw call）。
// 控制点都在头部局部坐标里。后两条垂到墨汁罐上方，前两条从兜帽侧面垂到肩前。
const TENTACLE_CURVES = [
  // 后脑两条从兜帽背面穿出来，垂到墨汁罐两侧
  [[-0.18, 0.1, 0.36], [-0.32, -0.02, 0.48], [-0.38, -0.18, 0.46], [-0.34, -0.36, 0.36]],
  [[0.18, 0.1, 0.36], [0.32, -0.02, 0.48], [0.38, -0.18, 0.46], [0.34, -0.36, 0.36]],
  // 侧发只垂到下颌，向外甩开，别垂到胸口变成第三条胳膊
  [[-0.3, 0.12, 0.04], [-0.46, -0.02, 0.06], [-0.52, -0.14, 0.02], [-0.5, -0.26, -0.02]],
  [[0.3, 0.12, 0.04], [0.46, -0.02, 0.06], [0.52, -0.14, 0.02], [0.5, -0.26, -0.02]]
]

function taperedTube(points, r0, r1, segs = 9, radial = 6) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])))
  const frames = curve.computeFrenetFrames(segs, false)
  const positions = []
  const indices = []
  for (let i = 0; i <= segs; i++) {
    const t = i / segs
    const p = curve.getPointAt(t)
    const r = r0 + (r1 - r0) * t
    const N = frames.normals[i]
    const B = frames.binormals[i]
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2
      const sin = Math.sin(a)
      const cos = Math.cos(a)
      positions.push(
        p.x + r * (cos * N.x + sin * B.x),
        p.y + r * (cos * N.y + sin * B.y),
        p.z + r * (cos * N.z + sin * B.z)
      )
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j
      const b = a + radial + 1
      indices.push(a, a + 1, b, a + 1, b + 1, b)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(indices)
  return geo
}

const tentacleGeoCache = new Map()
function tentacleGeometry(expand = 0) {
  if (tentacleGeoCache.has(expand)) return tentacleGeoCache.get(expand)
  const positions = []
  const indices = []
  for (const pts of TENTACLE_CURVES) {
    const tube = taperedTube(pts, 0.062 + expand, 0.018 + expand * 0.5)
    const pos = tube.attributes.position.array
    const idx = tube.index.array
    const base = positions.length / 3
    for (let i = 0; i < pos.length; i++) positions.push(pos[i])
    for (let i = 0; i < idx.length; i++) indices.push(idx[i] + base)
    tube.dispose()
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  tentacleGeoCache.set(expand, geo)
  return geo
}

// 脸部材质必须按「表情 + 队色」分开缓存：toonMat 只按颜色缓存，
// 共用同一个材质再改 map 会让全场最后建出来的那张脸覆盖所有人。
const faceMatCache = new Map()
function faceMaterial(style, paint) {
  const key = style + '|' + paint
  if (!faceMatCache.has(key)) {
    const mat = new THREE.MeshToonMaterial({
      color: 0xffffff,
      map: TEX.faceTexture(style, paint),
      gradientMap: TEX.toonGradientMap(),
      transparent: true,
      alphaTest: 0.35,
      side: THREE.DoubleSide
    })
    faceMatCache.set(key, mat)
  }
  return faceMatCache.get(key)
}

export function createEnemyModel(variant = 0, styleIndex = 0, type = 'grunt') {
  const group = new THREE.Group()
  const shirt = SHIRT_COLORS[variant % SHIRT_COLORS.length]
  const inkColor = TEAM_INKS[variant % TEAM_INKS.length]
  const style = FACE_STYLES[styleIndex % FACE_STYLES.length]

  // 腿：短裤 + 裸露小腿 + 厚底球鞋。腿根仍是 ±0.17 / y 0.42，走路摆腿的枢轴不变
  const legs = []
  for (const side of [-1, 1]) {
    const leg = new THREE.Group()
    leg.position.set(side * 0.17, 0.42, 0)
    const limb = capsule(leg, 0.1, 0.31, 0, -0.16, 0, SKIN, { pad: 0.038 })
    part(leg, CYL, PALETTE.uiPanel, 0, 0.02, 0, 0.135, 0.17, 0.135)
    part(leg, CYL, inkColor, 0, -0.062, 0, 0.142, 0.035, 0.142)
    const shoe = ellipsoid(leg, 0.14, 0.105, 0.18, 0, -0.34, -0.06, PALETTE.dark, { outline: false })
    part(leg, BOX, PALETTE.cream, 0, -0.398, -0.05, 0.27, 0.055, 0.36)
    part(leg, SPHERE, inkColor, 0, -0.35, -0.17, 0.1, 0.075, 0.09)
    group.add(leg)
    legs.push({ group: leg, limb, shoe })
  }

  // 豆子形躯干：去掉旧的大白肚皮，换成队徽 + 背包背带
  const torso = ellipsoid(group, 0.36, 0.43, 0.29, 0, 0.79, 0, shirt, { pad: 0.05 })
  torso.castShadow = true
  ellipsoid(group, 0.125, 0.115, 0.028, 0, 0.885, -0.286, PALETTE.cream, { outline: false })
  ellipsoid(group, 0.055, 0.065, 0.018, 0, 0.885, -0.313, inkColor, { outline: false })
  for (const side of [-1, 1]) {
    // 胸前背带：上端向外、向后斜，贴着胸口的弧度
    part(group, CYL, PALETTE.uiPanelDeep, side * 0.15, 0.9, -0.24, 0.028, 0.38, 0.028, {
      rx: 0.35,
      rz: -side * 0.18
    })
    part(group, BOX, PALETTE.cream, side * 0.155, 0.8, -0.3, 0.06, 0.05, 0.025, { rx: 0.35 })
    // 跨过肩膀连到墨汁罐的背带
    part(group, CYL, PALETTE.uiPanelDeep, side * 0.2, 1.135, 0, 0.028, 0.2, 0.028, { rx: Math.PI / 2 })
  }

  // 手臂：肩部队色、深色手套 + 奶油色袖口
  const arms = []
  for (const side of [-1, 1]) {
    const arm = new THREE.Group()
    arm.position.set(side * 0.34, 1.0, 0)
    const sleeve = capsule(arm, 0.1, 0.24, 0, -0.12, 0, shirt)
    part(arm, SPHERE, inkColor, 0, 0.02, 0, 0.145, 0.105, 0.15)
    const hand = ellipsoid(arm, 0.125, 0.125, 0.12, 0, -0.275, -0.02, PALETTE.dark, { pad: 0.035 })
    part(arm, CYL, PALETTE.cream, 0, -0.215, -0.02, 0.115, 0.055, 0.115)
    arm.rotation.z = side * 0.18
    group.add(arm)
    arms.push({ group: arm, sleeve, hand, side })
  }

  // 大头 + 曲面五官
  const headGroup = new THREE.Group()
  headGroup.position.set(0, 1.53, 0)
  group.add(headGroup)
  const head = ellipsoid(headGroup, 0.43, 0.45, 0.38, 0, 0, 0, SKIN, { pad: 0.052 })
  head.castShadow = true
  // 兜帽后片：兜帽不是半顶帽子，补上这一块从背面看才是完整的头罩
  ellipsoid(headGroup, 0.37, 0.37, 0.22, 0, -0.02, 0.25, PALETTE.dark, { outline: false })
  // 后脑一枚队色墨滴，免得背面是一整块黑
  ellipsoid(headGroup, 0.055, 0.075, 0.025, 0, 0.08, 0.468, inkColor, { outline: false })
  if (!faceGeo) faceGeo = facePatchGeometry()
  const face = new THREE.Mesh(faceGeo, faceMaterial(style, inkColor))
  face.position.set(0, 0.02, 0)
  headGroup.add(face)

  // 兜帽 + 队色滚边 + 护目镜 + 触手头发
  const hat = new THREE.Group()
  hat.position.set(0, 0.14, 0)
  headGroup.add(hat)
  const dome = new THREE.Mesh(HOOD_GEO, toonMat(PALETTE.dark))
  dome.scale.set(0.46, 0.37, 0.44)
  dome.position.y = 0.07
  dome.castShadow = true
  hat.add(dome)
  const domeLine = new THREE.Mesh(HOOD_GEO, getOutlineMat())
  domeLine.scale.set(0.5, 0.41, 0.48)
  domeLine.position.y = 0.07
  hat.add(domeLine)
  // 兜帽下沿的队色滚边（一个薄圆盘，像压低的帽檐）
  part(hat, CYL, inkColor, 0, -0.005, 0, 0.445, 0.065, 0.405, { outline: true, pad: 0.04 })
  // 护目镜：奶油色镜框 + 深蓝镜片，架在兜帽正面
  for (const side of [-1, 1]) {
    part(hat, CYL, PALETTE.uiBlueDeep, side * 0.165, 0.145, -0.432, 0.1, 0.06, 0.1, { rx: Math.PI / 2 })
    part(hat, CYL, PALETTE.cream, side * 0.165, 0.145, -0.407, 0.128, 0.04, 0.128, { rx: Math.PI / 2 })
  }
  // 两只外翻的尖耳
  for (const side of [-1, 1]) {
    part(hat, CONE, inkColor, side * 0.4, 0.24, 0.02, 0.1, 0.22, 0.1, {
      rz: -side * 0.55,
      outline: true,
      pad: 0.028
    })
  }
  // 兜帽边缘挂着的两滴墨
  part(hat, SPHERE, inkColor, -0.33, -0.1, -0.26, 0.045, 0.075, 0.04)
  part(hat, SPHERE, inkColor, 0.3, -0.12, 0.22, 0.035, 0.06, 0.035)

  const hair = new THREE.Group()
  headGroup.add(hair)
  hair.add(new THREE.Mesh(tentacleGeometry(0), toonMat(inkColor)))
  hair.add(new THREE.Mesh(tentacleGeometry(0.026), getOutlineMat()))

  // 墨汁罐背包：半透明罐体 + 不透明墨柱 + 奶油色罐盖 / 表盘
  const tank = new THREE.Group()
  tank.position.set(0, 0.84, 0.345)
  group.add(tank)
  // 奶油色罐壳 + 队色观察窗：不透明外壳在任何上衣颜色前都立得住
  part(tank, CYL, PALETTE.cream, 0, 0.06, 0.02, 0.17, 0.46, 0.17)
  part(tank, SPHERE, inkColor, 0, -0.03, 0.19, 0.075, 0.16, 0.025)
  part(tank, CYL, PALETTE.dark, 0, 0.1, 0.215, 0.05, 0.03, 0.05, { rx: Math.PI / 2 })
  part(tank, CYL, inkColor, 0, 0.31, 0.02, 0.18, 0.07, 0.18)
  part(tank, CYL, PALETTE.dark, 0, -0.18, 0.02, 0.185, 0.06, 0.185)
  part(tank, CYL, PALETTE.cream, 0, 0.36, 0.02, 0.06, 0.07, 0.06)
  // 背面两条背带，从肩头绕到罐体两侧（别埋进玻璃罐里）
  for (const side of [-1, 1]) {
    part(group, CYL, PALETTE.uiPanelDeep, side * 0.195, 0.9, 0.235, 0.028, 0.34, 0.028, {
      rx: -0.32,
      rz: side * 0.16
    })
  }

  // 大号墨水枪：奶油色枪身 + 队色枪管和墨罐 + 深色枪口
  const gun = new THREE.Group()
  gun.position.set(0.42, 0.72, -0.16)
  const body = new THREE.Mesh(BOX, toonMat(PALETTE.cream))
  body.scale.set(0.1, 0.12, 0.3)
  gun.add(body)
  const bodyLine = new THREE.Mesh(BOX, getOutlineMat())
  bodyLine.scale.set(0.15, 0.17, 0.35)
  gun.add(bodyLine)
  part(gun, CYL, inkColor, 0, 0.02, -0.29, 0.043, 0.31, 0.043, { rx: Math.PI / 2 })
  part(gun, CYL, PALETTE.uiPanelDeep, 0, 0.02, -0.45, 0.062, 0.045, 0.062, { rx: Math.PI / 2 })
  part(gun, CYL, inkColor, 0, 0.095, -0.07, 0.055, 0.18, 0.055, { rx: Math.PI / 2 })
  part(gun, CYL, PALETTE.cream, 0, 0.095, 0.02, 0.065, 0.035, 0.065, { rx: Math.PI / 2 })
  part(gun, BOX, PALETTE.uiPanelDeep, 0, -0.1, 0.04, 0.06, 0.13, 0.08, { rx: 0.25 })
  group.add(gun)
  for (const a of arms) {
    if (a.side > 0) a.group.rotation.x = 0.45
  }

  // 手画气泡
  const bubbleMat = new THREE.SpriteMaterial({ map: TEX.bubbleTexture('!'), transparent: true, depthTest: true, depthWrite: false })
  const bubble = new THREE.Sprite(bubbleMat)
  bubble.position.set(0.45, 2.42, 0)
  bubble.scale.set(0.62, 0.62, 1)
  bubble.visible = false
  group.add(bubble)

  // ---- 原型道具：只加 1~2 件，远远就能认出来 ----
  let baseScale = 1
  if (type === 'rusher') {
    // 冲刺豆不端枪，改成红头带 + 前倾的冲刺姿态；墨汁罐也摘掉，显得更轻
    gun.visible = false
    tank.visible = false
    const band = new THREE.Mesh(TORUS, toonMat(PALETTE.pink))
    band.position.set(0, 0.29, 0)
    band.rotation.x = Math.PI / 2
    band.scale.setScalar(0.42)
    headGroup.add(band)
    const knot = new THREE.Mesh(SPHERE, toonMat(PALETTE.pink))
    knot.position.set(0, 0.32, 0.42)
    knot.scale.set(0.08, 0.1, 0.05)
    headGroup.add(knot)
  } else if (type === 'marksman') {
    // 尺规狙：长纸管 + 高倍镜 + 宽檐帽，轮廓和豆兵拉开
    part(gun, CYL, inkColor, 0, 0.02, -0.78, 0.034, 0.72, 0.034, { rx: Math.PI / 2 })
    part(gun, CYL, PALETTE.uiPanelDeep, 0, 0.02, -1.14, 0.05, 0.05, 0.05, { rx: Math.PI / 2 })
    part(gun, CYL, PALETTE.uiBlueDeep, 0, 0.17, -0.16, 0.075, 0.34, 0.075, { rx: Math.PI / 2 })
    part(gun, CYL, PALETTE.cream, 0, 0.17, -0.32, 0.085, 0.035, 0.085, { rx: Math.PI / 2 })

    const brim = new THREE.Mesh(CYL, toonMat(PALETTE.yellow))
    brim.position.set(0, 0.47, 0)
    brim.scale.set(0.62, 0.035, 0.62)
    brim.castShadow = true
    headGroup.add(brim)
    const crown = new THREE.Mesh(CYL, toonMat(PALETTE.yellow))
    crown.position.set(0, 0.56, 0)
    crown.scale.set(0.34, 0.16, 0.34)
    headGroup.add(crown)
  } else if (type === 'shield') {
    // 正面大纸板盾：正面挡身体，爆头/绕侧/绕后仍然有效
    const shieldGroup = new THREE.Group()
    shieldGroup.position.set(0, 0.95, -0.52)
    part(shieldGroup, BOX, PALETTE.cream, 0, 0, 0, 0.92, 1.2, 0.09, { outline: true, pad: 0.04 })
    part(shieldGroup, BOX, PALETTE.orange, 0, 0.08, -0.06, 0.54, 0.08, 0.03)
    part(shieldGroup, BOX, PALETTE.orange, 0, 0.08, -0.06, 0.08, 0.72, 0.03)
    group.add(shieldGroup)
  } else if (type === 'splitter' || type === 'splitter_mini') {
    // 墨滴：不端枪，头顶一滴滴落的墨，死亡后分裂
    gun.visible = false
    tank.visible = false
    baseScale = type === 'splitter_mini' ? 0.6 : 0.82
    part(headGroup, CONE, PALETTE.uiBlueDeep, 0, 0.47, 0, 0.22, 0.38, 0.22, {
      rx: Math.PI,
      outline: true,
      pad: 0.02
    })
  } else if (type === 'boss') {
    // 墨水瓶大王：整体放大，加金冠与披风
    baseScale = 1.7
    part(headGroup, CYL, PALETTE.yellow, 0, 0.6, 0, 0.42, 0.12, 0.42, { outline: true, pad: 0.03 })
    for (const side of [-0.26, 0, 0.26]) {
      part(headGroup, CONE, PALETTE.yellow, side, 0.78, 0, 0.1, 0.28, 0.1, { outline: true, pad: 0.02 })
    }
    part(group, BOX, PALETTE.uiBlueDeep, 0, 0.95, 0.38, 0.82, 1.15, 0.08, { outline: true, pad: 0.02 })
    tank.scale.setScalar(1.25)
  }
  group.scale.setScalar(baseScale)

  return { group, head, headGroup, hat, torso, legs, arms, gun, face, bubble, hair, tank, style, shirt, type, baseScale }
}

// ---------------------------------------------------------------------------
// 动画
// ---------------------------------------------------------------------------
/**
 * 纸片豆子小人的走路动画。原先是 Enemy.animate 的方法体，原样搬出来成为自由函数，
 * Enemy.animate 与 PlayerAvatar 都调它 —— 敌人和远端玩家的动作因此天然一致。
 *
 * state 需要提供 position / velocity / walkPhase / state / stateTime / headTilt，
 * 后两者会被就地修改。Enemy 实例本身就满足这个形状，直接传 this 即可。
 *
 * speed 必须由调用方传入，不能就地用 velocity 的长度代替：这是「想走多快」，
 * 而 velocity 是碰撞之后「实际走了多快」。撞墙时 speed=6.2 但 velocity≈0 ——
 * 原实现里 moving 看 speed、幅度 k 看 velocity，两者不同源是刻意的
 * （撞墙仍在迈步，只是幅度归零）。合并成一个会让撞墙时的摆臂变样。
 *
 * sync 是可选回调，在动画算完后调用，用于把模型摆到世界坐标（Enemy.syncModel）。
 * 它的调用顺序被刻意保留：sync 会把 group.position.y 覆盖回 position.y，
 * 于是上面那行「走路上下颠簸」实际不生效。这是改动前就有的行为，
 * 不要顺手"修好"——那会改变所有敌人和远端玩家的观感。
 */
export function animateBeanRig(model, dt, state, speed, sync = null) {
  if (!model) return
  const m = model
  const moving = speed > 0.05
  const k = Math.min(1, Math.hypot(state.velocity.x, state.velocity.z) / ENEMY_CONFIG.chaseSpeed)
  if (moving) state.walkPhase += dt * (6 + k * 8)
  const swing = Math.sin(state.walkPhase) * (0.25 + k * 0.5)
  m.legs[0].group.rotation.x = swing * 0.8
  m.legs[1].group.rotation.x = -swing * 0.8
  m.group.rotation.z = Math.sin(state.walkPhase * 0.5) * 0.05 * k
  m.group.position.y = state.position.y + Math.abs(Math.sin(state.walkPhase)) * 0.045 * k
  if (m.type === 'rusher' || m.type === 'splitter' || m.type === 'splitter_mini') {
    // 不端枪的原型：双臂像跑酷一样前后摆
    m.arms[0].group.rotation.x = -swing * 0.9
    m.arms[1].group.rotation.x = swing * 0.9
  } else if (m.type === 'marksman' && (state.state === 'attack' || state.state === 'alert')) {
    // 举枪瞄准：右臂抬高，左臂扶枪
    m.arms[0].group.rotation.x = -0.22
    m.arms[1].group.rotation.x = 0.95
  } else {
    m.arms[0].group.rotation.x = -swing * 0.5
    // 右臂前伸端枪；旧值 -0.5 是往后摆的，手套会落在枪身后头
    m.arms[1].group.rotation.x = 0.55 + swing * 0.25
  }
  const searching = state.state === 'search'
  const targetTilt = searching ? 0.24 : 0
  state.headTilt += (targetTilt - state.headTilt) * Math.min(1, dt * 3)
  m.headGroup.rotation.z = state.headTilt + Math.sin(state.walkPhase * 0.5) * 0.03 * k
  m.headGroup.rotation.y = searching ? Math.sin(state.stateTime * 1.3) * 0.28 : 0
  // 触手比头慢半拍，墨汁罐随着步子轻轻晃
  if (m.hair) {
    m.hair.rotation.z = Math.sin(state.walkPhase * 0.5 - 0.6) * 0.055
    m.hair.rotation.x = Math.sin(state.walkPhase - 0.4) * 0.035 * (0.35 + k)
  }
  if (m.tank) {
    m.tank.rotation.z = Math.sin(state.walkPhase * 0.5 - 0.8) * 0.03 * k
    m.tank.rotation.x = Math.cos(state.walkPhase) * 0.02 * k
  }
  if (m.bubble.visible) {
    m.bubble.position.y = 2.42 + Math.sin(state.stateTime * 6) * 0.05
  }
  if (sync) sync()
}

// ---------------------------------------------------------------------------
// 敌人个体
// ---------------------------------------------------------------------------
export class Enemy {
  constructor(world, index, spawn, opts = {}) {
    this.world = world
    this.index = index
    this.type = opts.type || 'grunt'
    this.cfg = ENEMY_TYPES[this.type] || ENEMY_TYPES.grunt
    this.hitProfile = opts.hitProfile || 'enemy'
    this.home = { x: spawn.x, z: spawn.z }
    this.variant = index % SHIRT_COLORS.length
    this.styleIndex = index % FACE_STYLES.length
    this.position = new THREE.Vector3(spawn.x, 0, spawn.z)
    this.velocity = new THREE.Vector3()
    this.onGround = true
    this.radius = opts.radius ?? PHYS.enemyRadius
    this.height = opts.height ?? PHYS.enemyHeight
    this.maxHealth = this.cfg.maxHealth
    this.health = this.maxHealth
    this.alive = true
    this.state = 'patrol'
    this.stateTime = 0
    this.initialYaw = opts.yaw ?? null
    this.yaw = opts.yaw ?? 0
    this.targetYaw = this.yaw
    this.path = []
    this.pathIndex = 0
    this.pathGoal = null
    this.pathTimer = 0
    this.lastSeen = new THREE.Vector3()
    this.memory = 0
    this.fireCooldown = 1.5 + index * 0.3
    this.telegraphTimer = 0
    this.pendingShot = false
    this.deathTimer = 0
    this.walkPhase = index * 0.7
    this.tilt = 0
    this.headTilt = 0
    this.bubbleTimer = 0
    this.bubbleSymbol = '!'
    this.patrolPause = 0
    this.slowFactor = 1
    this.slowTimer = 0
    this.aimTimer = 0
    this.laser = null
    this.laserPositions = null
    this.laserBeam = null
    this.phase = 0
    this.rage = false
    this.rng = makeRng(1000 + index * 977)
    this.model = opts.headless ? null : createEnemyModel(this.variant, this.styleIndex, this.type)
    this.modelBaseScale = this.model ? (this.model.baseScale || 1) : 1
    if (this.model) {
      world.scene.add(this.model.group)
      this.syncModel()
    }
    if (this.type === 'marksman' && !opts.headless) this._createLaser()
    this.reset(spawn)
  }

  reset(spawn) {
    this.home = { x: (spawn || this.home).x, z: (spawn || this.home).z }
    this.position.set(this.home.x, 0, this.home.z)
    this.velocity.set(0, 0, 0)
    this.onGround = true
    this.maxHealth = this.cfg.maxHealth
    this.health = this.maxHealth
    this.alive = true
    this.state = 'patrol'
    this.stateTime = 0
    // 默认朝向场地中心，避免出生时全部背对战场
    const toCenterX = -this.home.x
    const toCenterZ = -this.home.z
    const len = Math.hypot(toCenterX, toCenterZ) || 1
    this.yaw = this.initialYaw ?? Math.atan2(-toCenterX / len, -toCenterZ / len)
    this.targetYaw = this.yaw
    this.path = []
    this.pathIndex = 0
    this.pathGoal = null
    this.pathTimer = 0
    this.memory = 0
    this.fireCooldown = 1.5 + this.index * 0.3
    this.telegraphTimer = 0
    this.pendingShot = false
    this.deathTimer = 0
    this.tilt = 0
    this.headTilt = 0
    this.bubbleTimer = 0
    this.patrolPause = 0
    this.slowFactor = 1
    this.slowTimer = 0
    this.aimTimer = 0
    this.phase = 0
    this.rage = false
    this.hideLaser()
    if (this.model) {
      this.model.group.visible = true
      this.model.group.scale.setScalar(this.modelBaseScale || 1)
      this.model.group.rotation.set(0, 0, 0)
      this.model.bubble.visible = false
      this.model.headGroup.rotation.set(0, 0, 0)
      this.syncModel()
    }
  }

  get eyePosition() {
    const eye = this.type === 'boss'
      ? 2.4
      : this.type === 'splitter_mini'
        ? 0.8
        : this.type === 'splitter'
          ? 1.0
          : ENEMY_CONFIG.eyeHeight
    return { x: this.position.x, y: this.position.y + eye, z: this.position.z }
  }

  syncModel() {
    if (!this.model) return
    this.model.group.position.set(this.position.x, this.position.y, this.position.z)
    this.model.group.rotation.y = this.yaw
  }

  /** 尺规狙的瞄准线。预分配两个顶点，避免每帧 setFromPoints 产生垃圾 */
  _createLaser() {
    const positions = new Float32Array(6)
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const mat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#ff5a6a'),
      transparent: true,
      opacity: 0.55,
      depthWrite: false
    })
    this.laser = new THREE.Line(geo, mat)
    this.laser.frustumCulled = false
    this.laser.renderOrder = 3
    this.laser.visible = false
    this.world.scene.add(this.laser)
    this.laserPositions = positions

    // 1px 的 Line 在霓虹场景里偏细，再叠一根细圆柱当可见光束
    const beamMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff5a6a'),
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
    this.laserBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1, 6), beamMat)
    this.laserBeam.frustumCulled = false
    this.laserBeam.renderOrder = 3
    this.laserBeam.visible = false
    this.world.scene.add(this.laserBeam)
  }

  updateLaser(from, to, locked = false) {
    if (!this.laser || !this.laserPositions) return
    const p = this.laserPositions
    p[0] = from.x; p[1] = from.y; p[2] = from.z
    p[3] = to.x; p[4] = to.y; p[5] = to.z
    this.laser.geometry.attributes.position.needsUpdate = true
    this.laser.material.opacity = locked ? 0.95 : 0.52
    this.laser.material.color.setHex(locked ? 0xff2d55 : 0xff8a8a)
    this.laser.visible = true

    if (this.laserBeam) {
      const dir = new THREE.Vector3(to.x - from.x, to.y - from.y, to.z - from.z)
      const len = dir.length() || 0.001
      dir.multiplyScalar(1 / len)
      this.laserBeam.position.set((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2)
      this.laserBeam.scale.set(1, len, 1)
      this.laserBeam.quaternion.setFromUnitVectors(UP, dir)
      this.laserBeam.material.opacity = locked ? 0.72 : 0.3
      this.laserBeam.material.color.setHex(locked ? 0xff2d55 : 0xff8a8a)
      this.laserBeam.visible = true
    }
  }

  hideLaser() {
    if (this.laser) this.laser.visible = false
    if (this.laserBeam) this.laserBeam.visible = false
  }

  /** 墨迹印章的减速。取更强的减速与更长的剩余时间，不叠乘。 */
  applySlow(factor = 0.75, duration = 1.5) {
    if (!this.alive) return
    this.slowFactor = Math.min(this.slowFactor, Math.max(0.2, factor))
    this.slowTimer = Math.max(this.slowTimer, duration)
  }

  dispose() {
    if (this.model) this.world.scene.remove(this.model.group)
    if (this.laser) {
      this.world.scene.remove(this.laser)
      this.laser.geometry.dispose()
      this.laser.material.dispose()
      this.laser = null
      this.laserPositions = null
    }
    if (this.laserBeam) {
      this.world.scene.remove(this.laserBeam)
      this.laserBeam.geometry.dispose()
      this.laserBeam.material.dispose()
      this.laserBeam = null
    }
  }

  takeDamage(amount, part = 'body', opts = {}) {
    if (!this.alive) return { died: false, damage: 0 }

    // 铁皮本：正面纸板盾挡住身体；爆头、绕侧、绕后与爆炸不受影响。
    // 破甲印章通过 opts.pierce 把「完全格挡」变成「保留一部分伤害」。
    if (this.type === 'shield' && part !== 'head' && opts && opts.source) {
      const dx = opts.source.x - this.position.x
      const dz = opts.source.z - this.position.z
      const d = Math.hypot(dx, dz) || 1
      const fx = -Math.sin(this.yaw)
      const fz = -Math.cos(this.yaw)
      const front = (dx / d) * fx + (dz / d) * fz
      if (front > 0.25) {
        const pierce = Math.max(0, Math.min(1, opts.pierce || 0))
        if (pierce <= 0) return { died: false, damage: 0, part, blocked: true }
        amount *= pierce
      }
    }

    const dealt = Math.min(this.health, amount)
    this.health -= amount
    if (this.health <= 0) {
      this.health = 0
      this.alive = false
      this.state = 'dead'
      this.deathTimer = 0
      this.path = []
      this.hideLaser()
      if (this.model) this.model.bubble.visible = false
      return { died: true, damage: dealt, part }
    }
    // 被打中会立刻警觉：三种原型进入各自的第一反应状态
    if (this.state === 'patrol' || this.state === 'search') {
      this.state = this.type === 'rusher' ? 'charge' : this.type === 'marksman' ? 'alert' : 'attack'
      this.stateTime = 0
      this.fireCooldown = Math.max(this.fireCooldown, 0.5)
    }
    return { died: false, damage: dealt, part }
  }

  setPathTo(x, z, opts = {}) {
    const nav = this.world.nav
    if (!nav) return false
    const start = nearestNode(nav, this.position.x, this.position.z, { maxDist: 5 })
    const goal = nearestNode(nav, x, z, { maxDist: opts.maxDist ?? 7 })
    if (start < 0 || goal < 0) return false
    const raw = findPath(nav, start, goal)
    if (!raw) return false
    const sm = smoothPath(this.world.solids, nav, raw)
    this.path = sm.map((id) => ({ x: nav.nodes[id].x, y: nav.nodes[id].y, z: nav.nodes[id].z }))
    this.pathIndex = 0
    this.pathGoal = { x, z }
    this.pathTimer = opts.repath ?? 0.75
    return true
  }

  pickPatrolTarget() {
    const nav = this.world.nav
    if (!nav || !nav.mainComponent) return false
    for (let attempt = 0; attempt < 12; attempt++) {
      const id = nav.mainComponent[Math.floor(this.rng() * nav.mainComponent.length) % nav.mainComponent.length]
      const n = nav.nodes[id]
      const d = Math.hypot(n.x - this.home.x, n.z - this.home.z)
      if (d < 3 || d > 16) continue
      if (this.setPathTo(n.x, n.z)) return true
    }
    return this.setPathTo(this.home.x, this.home.z, { maxDist: 8 })
  }

  /** 视线检查：距离 + 视野角 + 实体遮挡 */
  checkSight(ctx) {
    if (!ctx.canFight) return false
    const player = ctx.player
    const ec = this.cfg
    const dx = player.position.x - this.position.x
    const dz = player.position.z - this.position.z
    const dist = Math.hypot(dx, dz)
    if (dist > ec.detectRange) return false
    const eye = this.eyePosition
    const chest = { x: player.position.x, y: player.position.y + 1.15, z: player.position.z }
    if (!hasLineOfSight(ctx.solids, eye, chest)) return false
    if (dist > ec.closeRange) {
      const fx = -Math.sin(this.yaw)
      const fz = -Math.cos(this.yaw)
      const dot = (dx / dist) * fx + (dz / dist) * fz
      const limit = Math.cos((ec.fovDegrees * Math.PI) / 180)
      if (dot < limit && this.state !== 'attack') return false
    }
    return true
  }

  /** 沿寻路点前进，返回本帧的期望方向 */
  steerAlongPath(dt) {
    if (!this.path.length || this.pathIndex >= this.path.length) return null
    let node = this.path[this.pathIndex]
    let dx = node.x - this.position.x
    let dz = node.z - this.position.z
    let d = Math.hypot(dx, dz)
    while (d < 0.6 && this.pathIndex < this.path.length - 1) {
      this.pathIndex++
      node = this.path[this.pathIndex]
      dx = node.x - this.position.x
      dz = node.z - this.position.z
      d = Math.hypot(dx, dz)
    }
    if (this.pathIndex >= this.path.length - 1 && d < 0.6) return { arrived: true, x: 0, z: 0 }
    return { arrived: false, x: dx / (d || 1), z: dz / (d || 1) }
  }

  turnTowards(x, z, dt, speed = (this.cfg ? this.cfg.turnSpeed : ENEMY_CONFIG.turnSpeed)) {
    const target = Math.atan2(-x, -z)
    let diff = target - this.yaw
    while (diff > Math.PI) diff -= Math.PI * 2
    while (diff < -Math.PI) diff += Math.PI * 2
    const step = Math.min(Math.abs(diff), speed * dt) * Math.sign(diff)
    this.yaw += step
    return Math.abs(diff) < 0.1
  }

  update(dt, ctx) {
    if (!this.alive) {
      this.updateDeath(dt)
      return
    }
    if (this.slowTimer > 0) {
      this.slowTimer -= dt
      if (this.slowTimer <= 0) {
        this.slowTimer = 0
        this.slowFactor = 1
      }
    }
    if (!ctx.canFight) {
      this.stateTime += dt
      this.animate(dt, 0, ctx)
      return
    }
    this.stateTime += dt
    // 两种新原型走各自的决策，豆兵保留原来的状态机
    if (this.type === 'rusher' || this.type === 'splitter' || this.type === 'splitter_mini') {
      this.updateRusher(dt, ctx)
      return
    }
    if (this.type === 'marksman') {
      this.updateMarksman(dt, ctx)
      return
    }
    if (this.type === 'boss') {
      this.updateBoss(dt, ctx)
      return
    }
    const ec = this.cfg
    const player = ctx.player
    const dx = player.position.x - this.position.x
    const dz = player.position.z - this.position.z
    const dist = Math.hypot(dx, dz)
    const seen = this.checkSight(ctx)
    if (seen) {
      this.lastSeen.set(player.position.x, player.position.y, player.position.z)
      this.memory = ec.memory
      if (this.state === 'patrol' || this.state === 'search') {
        this.state = 'alert'
        this.stateTime = 0
        this.telegraphTimer = ec.telegraph
        this.showBubble('!', ec.telegraph)
      }
    } else if (this.memory > 0) {
      this.memory = Math.max(0, this.memory - dt)
    }

    let wishX = 0
    let wishZ = 0
    let speed = 0

    switch (this.state) {
      case 'patrol': {
        if (this.patrolPause > 0) {
          this.patrolPause -= dt
          break
        }
        this.pathTimer -= dt
        if (!this.path.length || this.pathIndex >= this.path.length - 1) {
          if (this.pathTimer <= 0) {
            if (!this.pickPatrolTarget()) this.patrolPause = 1.4
            this.patrolPause = 0.6 + this.rng() * 1.6
          }
          break
        }
        const steer = this.steerAlongPath(dt)
        if (steer && !steer.arrived) {
          wishX = steer.x
          wishZ = steer.z
          speed = ec.patrolSpeed
        }
        this.turnTowards(wishX, wishZ, dt, 2.6)
        break
      }
      case 'alert': {
        this.turnTowards(dx, dz, dt, 5.0)
        this.telegraphTimer -= dt
        if (this.telegraphTimer <= 0) {
          // 预警结束立刻打出第一发（0.85 秒的可见预警），随后进入冷却
          this.state = 'attack'
          this.stateTime = 0
          this.fire(ctx)
          this.fireCooldown = Math.max(ec.cooldownFloor, ec.cooldownMin + this.rng() * (ec.cooldownMax - ec.cooldownMin))
        }
        break
      }
      case 'attack': {
        const los = seen
        if (!los && this.memory <= 0) {
          this.state = 'search'
          this.stateTime = 0
          this.setPathTo(this.lastSeen.x, this.lastSeen.z)
          this.showBubble('?', 1.2)
          break
        }
        this.turnTowards(dx, dz, dt, 6.0)
        if (dist > ec.preferredRange || !los) {
          this.pathTimer -= dt
          if (this.pathTimer <= 0 || !this.path.length) {
            this.setPathTo(los ? player.position.x : this.lastSeen.x, los ? player.position.z : this.lastSeen.z, { repath: 0.7 })
          }
          const steer = this.steerAlongPath(dt)
          if (steer && !steer.arrived) {
            wishX = steer.x
            wishZ = steer.z
            speed = ec.chaseSpeed
          }
        } else if (dist < ec.preferredRange * 0.55 && los) {
          // 保持交火距离：稍微后撤
          wishX = -dx / (dist || 1)
          wishZ = -dz / (dist || 1)
          speed = ec.patrolSpeed * 0.8
        }
        this.fireCooldown -= dt
        if (this.fireCooldown <= ec.minTelegraph && !this.pendingShot && los) {
          this.pendingShot = true
          this.telegraphTimer = ec.minTelegraph
          this.showBubble('!', ec.minTelegraph)
        }
        if (this.pendingShot) {
          this.telegraphTimer -= dt
          if (this.telegraphTimer <= 0) {
            this.pendingShot = false
            this.fire(ctx)
            this.fireCooldown = Math.max(ec.cooldownFloor, ec.cooldownMin + this.rng() * (ec.cooldownMax - ec.cooldownMin))
          }
        }
        break
      }
      case 'search': {
        this.pathTimer -= dt
        if (this.pathTimer <= 0) {
          if (!this.path.length || this.pathIndex >= this.path.length - 1) {
            this.headTiltTarget = 1
            if (this.stateTime > ec.memory) {
              this.state = 'patrol'
              this.stateTime = 0
              this.pathTimer = 0
              this.showBubble('?', 0.8)
            }
          } else if (!this.path.length) {
            this.setPathTo(this.lastSeen.x, this.lastSeen.z)
          }
        }
        const steer = this.steerAlongPath(dt)
        if (steer && !steer.arrived) {
          wishX = steer.x
          wishZ = steer.z
          speed = ec.chaseSpeed * 0.85
          this.turnTowards(wishX, wishZ, dt, 3.2)
        } else {
          this.yaw += Math.sin(this.stateTime * 1.6) * dt * 1.2
        }
        break
      }
      default:
        break
    }

    this.finishFrame(dt, ctx, wishX, wishZ, speed)
  }

  /** 三种原型共用的收尾：气泡倒计时 → 移动 → 动画 */
  finishFrame(dt, ctx, wishX, wishZ, speed) {
    if (this.bubbleTimer > 0) {
      this.bubbleTimer -= dt
      if (this.bubbleTimer <= 0 && this.model) this.model.bubble.visible = false
    }
    this.move(dt, wishX, wishZ, speed, ctx)
    this.animate(dt, speed, ctx)
  }

  /**
   * 冲刺豆：巡逻 → 发现 → 直线冲锋 → 近身前摇 → 撞击 → 僵直。
   * 没有远程攻击，所有压力都来自「你必须移动」。
   */
  updateRusher(dt, ctx) {
    const ec = this.cfg
    const player = ctx.player
    const dx = player.position.x - this.position.x
    const dz = player.position.z - this.position.z
    const dist = Math.hypot(dx, dz)
    const seen = this.checkSight(ctx)

    if (seen) {
      this.lastSeen.set(player.position.x, player.position.y, player.position.z)
      this.memory = ec.memory
    } else if (this.memory > 0) {
      this.memory = Math.max(0, this.memory - dt)
    }

    let wishX = 0
    let wishZ = 0
    let speed = 0

    switch (this.state) {
      case 'patrol': {
        if (this.patrolPause > 0) {
          this.patrolPause -= dt
          break
        }
        this.pathTimer -= dt
        if (!this.path.length || this.pathIndex >= this.path.length - 1) {
          if (this.pathTimer <= 0) {
            if (!this.pickPatrolTarget()) this.patrolPause = 1.4
            this.patrolPause = 0.6 + this.rng() * 1.2
          }
          break
        }
        const steer = this.steerAlongPath(dt)
        if (steer && !steer.arrived) {
          wishX = steer.x
          wishZ = steer.z
          speed = ec.patrolSpeed
        }
        this.turnTowards(wishX, wishZ, dt, 2.8)
        if (seen) {
          this.state = 'charge'
          this.stateTime = 0
          this.showBubble('!', 0.6)
          if (ctx.audio) ctx.audio.enemyAlert()
        }
        break
      }
      case 'charge': {
        this.turnTowards(dx, dz, dt, 6.0)
        if (!seen && this.memory <= 0) {
          this.state = 'search'
          this.stateTime = 0
          this.setPathTo(this.lastSeen.x, this.lastSeen.z)
          this.showBubble('?', 1.0)
          break
        }
        if (dist <= ec.attackRange) {
          this.state = 'windup'
          this.stateTime = 0
          this.telegraphTimer = ec.telegraph
          this.showBubble('!', ec.telegraph)
          if (ctx.audio) ctx.audio.enemyCharge()
          break
        }
        if (!seen) {
          this.pathTimer -= dt
          if (this.pathTimer <= 0 || !this.path.length) {
            this.setPathTo(this.lastSeen.x, this.lastSeen.z, { repath: 0.5 })
          }
          const steer = this.steerAlongPath(dt)
          if (steer && !steer.arrived) {
            wishX = steer.x
            wishZ = steer.z
            speed = ec.chaseSpeed
          }
        } else {
          wishX = dx / (dist || 1)
          wishZ = dz / (dist || 1)
          speed = ec.chaseSpeed
        }
        break
      }
      case 'windup': {
        this.turnTowards(dx, dz, dt, 6.0)
        this.telegraphTimer -= dt
        if (this.telegraphTimer <= 0) {
          this.melee(ctx)
          this.state = 'recover'
          this.stateTime = 0
        }
        break
      }
      case 'recover': {
        if (this.stateTime >= 0.75) {
          this.state = 'charge'
          this.stateTime = 0
        }
        break
      }
      case 'search': {
        if (seen) {
          this.state = 'charge'
          this.stateTime = 0
          this.showBubble('!', 0.5)
          break
        }
        this.pathTimer -= dt
        if (this.stateTime > ec.memory) {
          this.state = 'patrol'
          this.stateTime = 0
          this.pathTimer = 0
          break
        }
        if (this.pathTimer <= 0 || !this.path.length) {
          this.setPathTo(this.lastSeen.x, this.lastSeen.z, { repath: 0.7 })
        }
        const steer = this.steerAlongPath(dt)
        if (steer && !steer.arrived) {
          wishX = steer.x
          wishZ = steer.z
          speed = ec.chaseSpeed * 0.8
          this.turnTowards(wishX, wishZ, dt, 3.5)
        }
        break
      }
      default:
        this.state = 'charge'
        break
    }

    this.finishFrame(dt, ctx, wishX, wishZ, speed)
  }

  /** 撞击判定：前摇结束时再看一次距离与遮挡，玩家后撤/绕柱就能躲开 */
  melee(ctx) {
    const ec = this.cfg
    const player = ctx.player
    const dx = player.position.x - this.position.x
    const dz = player.position.z - this.position.z
    const dist = Math.hypot(dx, dz)
    const eye = this.eyePosition
    const chest = { x: player.position.x, y: player.position.y + 1.0, z: player.position.z }
    const clear = hasLineOfSight(ctx.solids, eye, chest)
    if (dist <= ec.attackRange + 0.55 && clear) {
      if (ctx.onPlayerHit) ctx.onPlayerHit(ec.damage, this)
      if (ctx.effects) {
        ctx.effects.spawnPuff(
          new THREE.Vector3(player.position.x, player.position.y + 1.0, player.position.z),
          new THREE.Vector3(0, 1, 0),
          1.4
        )
      }
      if (ctx.audio) ctx.audio.enemyMelee()
      return true
    }
    this.showBubble('?', 0.5)
    return false
  }

  /**
   * 尺规狙：保持距离 → 红色瞄准线锁定 1.1 秒 → 开火。
   * 开火瞬间重新检查遮挡，所以「看到红线就找掩体」真的有用。
   */
  updateMarksman(dt, ctx) {
    const ec = this.cfg
    const player = ctx.player
    const dx = player.position.x - this.position.x
    const dz = player.position.z - this.position.z
    const dist = Math.hypot(dx, dz)
    const seen = this.checkSight(ctx)

    if (seen) {
      this.lastSeen.set(player.position.x, player.position.y, player.position.z)
      this.memory = ec.memory
      if (this.state === 'patrol' || this.state === 'search') {
        this.state = 'alert'
        this.stateTime = 0
        this.telegraphTimer = 0.6
        this.showBubble('!', 0.6)
        if (ctx.audio) ctx.audio.enemyAlert()
      }
    } else if (this.memory > 0) {
      this.memory = Math.max(0, this.memory - dt)
    }

    let wishX = 0
    let wishZ = 0
    let speed = 0
    let aiming = false

    switch (this.state) {
      case 'patrol': {
        if (this.patrolPause > 0) {
          this.patrolPause -= dt
          break
        }
        this.pathTimer -= dt
        if (!this.path.length || this.pathIndex >= this.path.length - 1) {
          if (this.pathTimer <= 0) {
            if (!this.pickPatrolTarget()) this.patrolPause = 1.4
            this.patrolPause = 0.8 + this.rng() * 1.6
          }
          break
        }
        const steer = this.steerAlongPath(dt)
        if (steer && !steer.arrived) {
          wishX = steer.x
          wishZ = steer.z
          speed = ec.patrolSpeed
        }
        this.turnTowards(wishX, wishZ, dt, 2.2)
        break
      }
      case 'alert': {
        this.turnTowards(dx, dz, dt, 5.0)
        this.telegraphTimer -= dt
        if (this.telegraphTimer <= 0) {
          this.state = 'attack'
          this.stateTime = 0
          this.fireCooldown = 0.25
        }
        break
      }
      case 'attack': {
        if (!seen && this.memory <= 0) {
          this.hideLaser()
          this.state = 'search'
          this.stateTime = 0
          this.setPathTo(this.lastSeen.x, this.lastSeen.z)
          this.showBubble('?', 1.0)
          break
        }
        this.turnTowards(dx, dz, dt, 4.5)

        // 贴脸就后撤，逼玩家主动缩短距离
        if (dist < ec.closeRange) {
          wishX = -dx / (dist || 1)
          wishZ = -dz / (dist || 1)
          speed = ec.patrolSpeed * 0.9
          this.aimTimer = 0
          this.fireCooldown = Math.max(this.fireCooldown, 0.6)
          break
        }
        // 没视线就绕去最后看见的位置
        if (!seen) {
          this.aimTimer = 0
          this.pathTimer -= dt
          if (this.pathTimer <= 0 || !this.path.length) {
            this.setPathTo(this.lastSeen.x, this.lastSeen.z, { repath: 0.6 })
          }
          const steer = this.steerAlongPath(dt)
          if (steer && !steer.arrived) {
            wishX = steer.x
            wishZ = steer.z
            speed = ec.chaseSpeed * 0.8
          }
          break
        }

        // 有视线、距离合适：停下瞄准
        this.fireCooldown -= dt
        if (this.fireCooldown <= 0) {
          if (this.aimTimer <= 0) {
            this.aimTimer = ec.telegraph
            if (ctx.audio) ctx.audio.marksmanCharge()
          }
          this.aimTimer -= dt
          aiming = true
          if (this.aimTimer <= 0) {
            this.firePrecise(ctx)
            this.fireCooldown = ec.cooldownMin + this.rng() * (ec.cooldownMax - ec.cooldownMin)
            this.aimTimer = 0
            aiming = false
          }
        }
        break
      }
      case 'search': {
        if (seen) {
          this.state = 'alert'
          this.stateTime = 0
          this.telegraphTimer = 0.5
          break
        }
        this.pathTimer -= dt
        if (this.stateTime > ec.memory) {
          this.state = 'patrol'
          this.stateTime = 0
          this.pathTimer = 0
          break
        }
        if (this.pathTimer <= 0 || !this.path.length) {
          this.setPathTo(this.lastSeen.x, this.lastSeen.z, { repath: 0.7 })
        }
        const steer = this.steerAlongPath(dt)
        if (steer && !steer.arrived) {
          wishX = steer.x
          wishZ = steer.z
          speed = ec.chaseSpeed * 0.85
          this.turnTowards(wishX, wishZ, dt, 3.2)
        }
        break
      }
      default:
        this.state = 'alert'
        break
    }

    if (aiming && seen) this.updateAimLaser(ctx)
    else this.hideLaser()

    this.finishFrame(dt, ctx, wishX, wishZ, speed)
  }

  updateAimLaser(ctx) {
    const player = ctx.player
    const from = new THREE.Vector3(
      this.position.x - Math.sin(this.yaw) * 0.9,
      this.position.y + 1.25,
      this.position.z - Math.cos(this.yaw) * 0.9
    )
    const to = new THREE.Vector3(player.position.x, player.position.y + 1.05, player.position.z)
    const dir = to.clone().sub(from)
    const dist = dir.length() || 1
    dir.multiplyScalar(1 / dist)
    const wall = raycastSolids(from, dir, ctx.solids, dist + 0.5)
    const end = wall && wall.t < dist ? wall.point : to
    this.updateLaser(from, end, this.aimTimer > 0 && this.aimTimer < 0.28)
  }

  /**
   * 墨水瓶大王：慢速逼近 → 1 秒预警 → 三发扇形墨弹。
   * 阶段切换与召唤小墨滴由 main.js 按血量阈值处理，敌人本体只负责攻击。
   */
  updateBoss(dt, ctx) {
    const ec = this.cfg
    const player = ctx.player
    const dx = player.position.x - this.position.x
    const dz = player.position.z - this.position.z
    const dist = Math.hypot(dx, dz)
    const seen = this.checkSight(ctx)

    if (seen) {
      this.lastSeen.set(player.position.x, player.position.y, player.position.z)
      this.memory = ec.memory
      if (this.state === 'patrol' || this.state === 'search') {
        this.state = 'alert'
        this.stateTime = 0
        this.telegraphTimer = 0.8
        this.showBubble('!', 0.8)
        if (ctx.audio) ctx.audio.enemyAlert()
      }
    } else if (this.memory > 0) {
      this.memory = Math.max(0, this.memory - dt)
    }

    let wishX = 0
    let wishZ = 0
    let speed = 0

    switch (this.state) {
      case 'patrol': {
        if (this.patrolPause > 0) {
          this.patrolPause -= dt
          break
        }
        this.pathTimer -= dt
        if (!this.path.length || this.pathIndex >= this.path.length - 1) {
          if (this.pathTimer <= 0) {
            if (!this.pickPatrolTarget()) this.patrolPause = 1.4
            this.patrolPause = 0.8 + this.rng() * 1.4
          }
          break
        }
        const steer = this.steerAlongPath(dt)
        if (steer && !steer.arrived) {
          wishX = steer.x
          wishZ = steer.z
          speed = ec.patrolSpeed
        }
        this.turnTowards(wishX, wishZ, dt, 1.8)
        break
      }
      case 'alert': {
        this.turnTowards(dx, dz, dt, 3.0)
        this.telegraphTimer -= dt
        if (this.telegraphTimer <= 0) {
          this.state = 'attack'
          this.stateTime = 0
          this.fireCooldown = 0.8
        }
        break
      }
      case 'attack': {
        if (!seen && this.memory <= 0) {
          this.state = 'search'
          this.stateTime = 0
          this.setPathTo(this.lastSeen.x, this.lastSeen.z)
          this.showBubble('?', 1.0)
          break
        }
        this.turnTowards(dx, dz, dt, 2.8)

        if (!seen) {
          this.pathTimer -= dt
          if (this.pathTimer <= 0 || !this.path.length) {
            this.setPathTo(this.lastSeen.x, this.lastSeen.z, { repath: 0.7 })
          }
          const steer = this.steerAlongPath(dt)
          if (steer && !steer.arrived) {
            wishX = steer.x
            wishZ = steer.z
            speed = ec.chaseSpeed * 0.8
          }
          break
        }

        if (dist > ec.preferredRange + 4) {
          this.pathTimer -= dt
          if (this.pathTimer <= 0 || !this.path.length) {
            this.setPathTo(player.position.x, player.position.z, { repath: 0.8 })
          }
          const steer = this.steerAlongPath(dt)
          if (steer && !steer.arrived) {
            wishX = steer.x
            wishZ = steer.z
            speed = ec.chaseSpeed
          }
        } else if (dist < ec.closeRange) {
          wishX = -dx / (dist || 1)
          wishZ = -dz / (dist || 1)
          speed = ec.patrolSpeed
        }

        this.fireCooldown -= dt
        if (this.fireCooldown <= ec.minTelegraph && !this.pendingShot) {
          this.pendingShot = true
          this.telegraphTimer = ec.telegraph
          this.showBubble('!', ec.telegraph)
        }
        if (this.pendingShot) {
          this.telegraphTimer -= dt
          if (this.telegraphTimer <= 0) {
            this.pendingShot = false
            this.fireBossVolley(ctx)
            this.fireCooldown = this.rage
              ? 1.5 + this.rng() * 0.5
              : ec.cooldownMin + this.rng() * (ec.cooldownMax - ec.cooldownMin)
          }
        }
        break
      }
      case 'search': {
        if (seen) {
          this.state = 'alert'
          this.stateTime = 0
          this.telegraphTimer = 0.5
          break
        }
        this.pathTimer -= dt
        if (this.stateTime > ec.memory) {
          this.state = 'patrol'
          this.stateTime = 0
          this.pathTimer = 0
          break
        }
        if (this.pathTimer <= 0 || !this.path.length) {
          this.setPathTo(this.lastSeen.x, this.lastSeen.z, { repath: 0.8 })
        }
        const steer = this.steerAlongPath(dt)
        if (steer && !steer.arrived) {
          wishX = steer.x
          wishZ = steer.z
          speed = ec.chaseSpeed * 0.7
          this.turnTowards(wishX, wishZ, dt, 2.2)
        }
        break
      }
      default:
        this.state = 'alert'
        break
    }

    this.finishFrame(dt, ctx, wishX, wishZ, speed)
  }

  fireBossVolley(ctx) {
    const ec = this.cfg
    const player = ctx.player
    const from = new THREE.Vector3(
      this.position.x - Math.sin(this.yaw) * 1.2,
      this.position.y + 2.2,
      this.position.z - Math.cos(this.yaw) * 1.2
    )
    const to = new THREE.Vector3(player.position.x, player.position.y + 1.05, player.position.z)
    const base = to.clone().sub(from).normalize()
    const right = new THREE.Vector3(-base.z, 0, base.x).normalize()
    const dist = from.distanceTo(to)

    for (const offset of [-0.08, 0, 0.08]) {
      const dir = base.clone().addScaledVector(right, offset).normalize()
      const wall = raycastSolids(from, dir, ctx.solids, 80)
      const clear = !wall || wall.t >= dist - 0.05
      if (ctx.effects) {
        ctx.effects.spawnTracer(from, clear ? to : wall.point)
        if (!clear) ctx.effects.impact(wall.point, wall.normal, 0.7)
      }
      if (clear && ctx.onPlayerHit) ctx.onPlayerHit(ec.damage, this)
    }
    if (ctx.audio) ctx.audio.enemyShot(dist)
    this.showBubble('!', 0.3)
  }

  /** 精准射击：没有随机命中率，靠 1.1 秒预警与掩体来平衡 */
  firePrecise(ctx) {
    const ec = this.cfg
    const player = ctx.player
    const from = new THREE.Vector3(
      this.position.x - Math.sin(this.yaw) * 0.9,
      this.position.y + 1.25,
      this.position.z - Math.cos(this.yaw) * 0.9
    )
    const to = new THREE.Vector3(player.position.x, player.position.y + 1.05, player.position.z)
    const dir = to.clone().sub(from)
    const dist = dir.length() || 1
    dir.multiplyScalar(1 / dist)
    const wall = raycastSolids(from, dir, ctx.solids, dist + 0.5)
    const clear = !wall || wall.t >= dist - 0.05

    if (clear) {
      if (ctx.onPlayerHit) ctx.onPlayerHit(ec.damage, this)
      if (ctx.effects) ctx.effects.spawnTracer(from, to)
    } else {
      if (ctx.effects) {
        ctx.effects.spawnTracer(from, wall.point)
        ctx.effects.impact(wall.point, wall.normal, 0.6)
      }
    }
    if (ctx.audio) ctx.audio.enemyShot(dist)
    this.showBubble('!', 0.25)
    return clear
  }

  move(dt, wishX, wishZ, speed, ctx) {
    const moveSpeed = speed * this.slowFactor
    const targetX = wishX * moveSpeed
    const targetZ = wishZ * moveSpeed
    const accel = this.onGround ? 30 : 8
    this.velocity.x += Math.max(-accel * dt, Math.min(accel * dt, targetX - this.velocity.x))
    this.velocity.z += Math.max(-accel * dt, Math.min(accel * dt, targetZ - this.velocity.z))
    if (speed === 0 && this.onGround) {
      this.velocity.x *= Math.max(0, 1 - 8 * dt)
      this.velocity.z *= Math.max(0, 1 - 8 * dt)
    }
    // 同伴之间保持距离，避免叠在一起
    for (const other of ctx.enemies) {
      if (other === this || !other.alive) continue
      const ox = this.position.x - other.position.x
      const oz = this.position.z - other.position.z
      const d2 = ox * ox + oz * oz
      const minD = this.cfg.separation
      if (d2 > 1e-6 && d2 < minD * minD) {
        const d = Math.sqrt(d2)
        this.velocity.x += (ox / d) * (minD - d) * 3.2
        this.velocity.z += (oz / d) * (minD - d) * 3.2
      }
    }
    this.velocity.y = Math.max(-46, this.velocity.y - PHYS.gravity * dt)
    const res = integrateBody(ctx.solids, this.position, this.velocity, dt, {
      radius: this.radius,
      height: this.height,
      stepHeight: PHYS.stepHeight,
      onGround: this.onGround
    })
    this.onGround = res.onGround
  }

  fire(ctx) {
    const ec = this.cfg
    const player = ctx.player
    const from = new THREE.Vector3(this.position.x - Math.sin(this.yaw) * 0.42, this.position.y + 1.32, this.position.z - Math.cos(this.yaw) * 0.42)
    const to = new THREE.Vector3(player.position.x, player.position.y + 1.05, player.position.z)
    const dist = Math.hypot(to.x - from.x, to.z - from.z)
    // 正式开火前再次检查遮挡
    const clear = hasLineOfSight(ctx.solids, from, to)
    const dir = to.clone().sub(from).normalize()
    const roll = ctx.random ? ctx.random() : Math.random()
    const willHit = clear && roll < hitChanceAt(dist)
    if (!willHit) {
      // 打偏：弹道散布
      const spread = 0.05 + 0.02 * Math.min(1, dist / ec.attackRange)
      dir.x += (roll - 0.5) * spread * 2
      dir.y += (ctx.random ? ctx.random() : Math.random() - 0.5) * spread
      dir.z += (roll - 0.5) * spread * 2
      dir.normalize()
    }
    const shot = resolveShot(from, dir, { solids: ctx.solids, enemies: [], maxDist: 120 })
    const end = shot.type === 'wall' ? shot.point : from.clone().addScaledVector(dir, 60)
    if (ctx.effects) {
      ctx.effects.spawnTracer(from, end)
      if (shot.type === 'wall') ctx.effects.impact(shot.point, shot.normal, 0.7)
    }
    if (ctx.audio) ctx.audio.enemyShot(dist)
    if (willHit && ctx.onPlayerHit) ctx.onPlayerHit(ec.damage, this)
    return willHit
  }

  showBubble(symbol, duration = 1) {
    this.bubbleSymbol = symbol
    this.bubbleTimer = duration
    if (!this.model) return
    this.model.bubble.material.map = TEX.bubbleTexture(symbol)
    this.model.bubble.material.needsUpdate = true
    this.model.bubble.visible = true
  }

  updateDeath(dt) {
    this.deathTimer += dt
    const t = this.deathTimer
    const total = ENEMY_CONFIG.deathDuration
    if (!this.model) {
      if (t > total) this.model = null
      return
    }
    const g = this.model.group
    if (t < 0.4) {
      const k = t / 0.4
      g.rotation.z = k * 1.15
      g.rotation.x = -k * 0.25
      g.position.y = this.position.y + Math.sin(k * Math.PI) * 0.12
    } else {
      const k = Math.min(1, (t - 0.4) / (total - 0.4))
      g.rotation.z = 1.15 + k * 0.35
      g.scale.setScalar(Math.max(0.02, (this.modelBaseScale || 1) * (1 - k)))
      g.position.y = this.position.y - k * 0.25
      if (k >= 1) g.visible = false
    }
  }

  animate(dt, speed, ctx) {
    // 动画体已抽成自由函数（见上方 animateBeanRig）—— 远端玩家要用同一套动作。
    // 传 this 当状态对象：Enemy 的字段形状正好满足它。
    animateBeanRig(this.model, dt, this, speed, () => this.syncModel())
  }
}

// ---------------------------------------------------------------------------
// 管理器
// ---------------------------------------------------------------------------
export class EnemyManager {
  constructor(world, scene, opts = {}) {
    this.world = world
    this.scene = scene
    world.scene = scene
    this.opts = opts
    this.rng = makeRng(7)
    this.kills = 0
    this.pathBudget = 0
    // spawns 允许外部覆盖：决斗模式要一块空场地，传 [] 即可。
    // 注意传 [] 会让 aliveCount 为 0 —— 调用方的胜负判定必须先按模式分支，
    // 否则会在开局瞬间宣告胜利（见 match.js 的 checkVictory 与 match.test.js 的回归用例）。
    this.enemies = []
    this.nextIndex = 0
    this.setSpawns(opts.spawns || world.enemySpawns)
  }

  /**
   * 换一批出生点，按新列表重建敌人。
   *
   * 单人局与决斗局之间来回切换时要靠它 —— 决斗场地是空的，不能只是把旧的敌人
   * 标记成死亡（那样模型还立在场上，而且 reset() 会把它们复活）。
   *
   * ⚠️ 重建会换掉 this.enemies 这个数组本身。任何按引用缓存过它的地方都必须重新取：
   * 这里是 match.setEnemies() 与 main.js 的 enemyCtx.enemies。
   * （enemyCtx.enemies 其实是冗余的 —— EnemyManager.update 会用 this.enemies 覆盖它 ——
   *   但保持它正确，免得以后有人在别处读它时踩坑。）
   */
  setSpawns(spawns) {
    for (const e of this.enemies) {
      if (typeof e.dispose === 'function') e.dispose()
      else if (e.model && this.scene) this.scene.remove(e.model.group)
    }
    this.nextIndex = 0
    this.enemies = (spawns || []).map((spawn, i) => new Enemy(this.world, i, spawn, this.opts))
    this.nextIndex = this.enemies.length
    this.kills = 0
    return this
  }

  /**
   * 导演动态刷怪。只 push，不替换 this.enemies 数组 ——
   * match.setEnemies 与 enemyCtx.enemies 缓存的引用因此继续有效。
   */
  spawn(type = 'grunt', spawn = { x: 0, z: 0 }, extra = {}) {
    const env = type === 'boss'
      ? { radius: 0.82, height: 3.05, hitProfile: 'boss' }
      : type === 'splitter_mini'
        ? { radius: 0.34, height: 1.2, hitProfile: 'mini' }
        : type === 'splitter'
          ? { radius: 0.4, height: 1.55, hitProfile: 'splitter' }
          : type === 'shield'
            ? { radius: 0.55, height: 2.05 }
            : {}
    const enemy = new Enemy(this.world, this.nextIndex++, spawn, {
      ...this.opts,
      ...env,
      ...extra,
      type
    })
    this.enemies.push(enemy)
    return enemy
  }

  get aliveCount() {
    return this.enemies.reduce((n, e) => n + (e.alive ? 1 : 0), 0)
  }

  get hitTargets() {
    return this.enemies
  }

  reset() {
    this.kills = 0
    for (const e of this.enemies) e.reset()
  }

  /** 枪声等噪音让附近敌人警觉 */
  alertNoise(position, radius = ENEMY_CONFIG.noiseRadius) {
    for (const e of this.enemies) {
      if (!e.alive) continue
      const d = Math.hypot(e.position.x - position.x, e.position.z - position.z)
      if (d > radius) continue
      if (e.state === 'patrol' || e.state === 'search') {
        e.state = 'alert'
        e.stateTime = 0
        e.telegraphTimer = ENEMY_CONFIG.telegraph
        e.lastSeen.set(position.x, position.y ?? 0, position.z)
        e.memory = ENEMY_CONFIG.memory
        e.showBubble('!', ENEMY_CONFIG.telegraph)
      }
    }
  }

  update(dt, ctx) {
    const full = { ...ctx, enemies: this.enemies }
    for (const e of this.enemies) e.update(dt, full)
  }
}
