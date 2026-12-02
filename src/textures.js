// 纸上交锋 · PAPER STRIKE —— Canvas 2D 手绘贴图库
// 全部贴图由代码绘制，不下载、不外链任何图片资源。
import * as THREE from 'three'
import {
  PALETTE, makeRng, rand, roughLine, roughRect, hatch, paperGrain, handText, makeCanvas,
  watercolorWash, inkSplat, displayFont
} from './sketch.js'

const cache = new Map()

function canvasTexture(canvas, o = {}) {
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = THREE.RepeatWrapping
  t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  if (o.nearest) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false }
  t.needsUpdate = true
  return t
}

function cached(key, build) {
  if (!cache.has(key)) cache.set(key, build())
  return cache.get(key)
}

export function disposeTextureCache() {
  for (const t of cache.values()) if (t && t.dispose) t.dispose()
  cache.clear()
}

/** 2 阶色调分层用的渐变贴图（卡通明暗带：[115,178,230,255]） */
export function toonGradientMap() {
  return cached('toon', () => {
    const data = new Uint8Array([115, 178, 230, 255])
    const t = new THREE.DataTexture(data, 4, 1, THREE.RedFormat)
    t.minFilter = THREE.NearestFilter
    t.magFilter = THREE.NearestFilter
    t.generateMipmaps = false
    t.needsUpdate = true
    return t
  })
}

// ---------------------------------------------------------------------------
// 天空：手画太阳与云
// ---------------------------------------------------------------------------
export function skyTexture() {
  return cached('sky', () => {
    const w = 1024
    const h = 512
    const c = makeCanvas(w, h)
    const ctx = c.getContext('2d')
    const rng = makeRng(101)
    // 黄昏：紫蓝高空 → 玫红 → 地平线金橙 → 地面以下深墨
    const g = ctx.createLinearGradient(0, 0, 0, h)
    g.addColorStop(0, '#16132e')
    g.addColorStop(0.24, '#2b2350')
    g.addColorStop(0.44, '#6a4279')
    g.addColorStop(0.56, '#c9677a')
    g.addColorStop(0.63, '#ff9d6e')
    g.addColorStop(0.69, '#ffc27a')
    g.addColorStop(0.74, '#7b4f72')
    g.addColorStop(0.86, '#382a4a')
    g.addColorStop(1, '#1b152b')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)

    // 高空墨点星光
    for (let i = 0; i < 90; i++) {
      ctx.globalAlpha = rand(rng, 0.1, 0.55)
      ctx.fillStyle = rng() < 0.7 ? PALETTE.warmWhite : PALETTE.aqua
      const x = rng() * w
      const y = rng() * h * 0.42
      ctx.beginPath()
      ctx.arc(x, y, rand(rng, 0.6, 1.8), 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1

    // 低垂的太阳：多层光晕 + 手绘描边的圆
    const sx = w * 0.73
    const sy = h * 0.585
    const glow = ctx.createRadialGradient(sx, sy, 12, sx, sy, 190)
    glow.addColorStop(0, 'rgba(255,249,214,0.95)')
    glow.addColorStop(0.25, 'rgba(255,205,122,0.55)')
    glow.addColorStop(0.6, 'rgba(255,122,69,0.18)')
    glow.addColorStop(1, 'rgba(255,122,69,0)')
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(sx, sy, 190, 0, Math.PI * 2)
    ctx.fill()

    ctx.save()
    ctx.globalAlpha = 0.9
    ctx.fillStyle = '#ffe9b0'
    ctx.beginPath()
    ctx.arc(sx, sy, 64, 0, Math.PI * 2)
    ctx.fill()
    ctx.globalAlpha = 0.55
    ctx.fillStyle = '#fff6d8'
    ctx.beginPath()
    ctx.arc(sx - 10, sy - 12, 38, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    ctx.strokeStyle = 'rgba(20,16,32,0.55)'
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.arc(sx, sy, 64, 0, Math.PI * 2)
    ctx.stroke()

    // 云：贴着地平线的长条墨云，横向拉长、底部被夕阳染亮。
    // 画成横向压扁的椭圆组，球面贴图拉伸后仍像一条云带，不会变成头顶的圆泡。
    const clouds = [
      [0.08, 0.36, 1.25, 0.62], [0.29, 0.33, 0.82, 0.52], [0.48, 0.39, 1.05, 0.58],
      [0.7, 0.32, 0.7, 0.46], [0.89, 0.38, 0.95, 0.5], [0.38, 0.43, 0.55, 0.4]
    ]
    for (const [cx, cy, s, a] of clouds) {
      const x = cx * w
      const y = cy * h
      const r = 38 * s
      // 云体
      ctx.globalAlpha = a
      ctx.fillStyle = '#3c2f55'
      ctx.beginPath()
      for (let i = 0; i < 7; i++) {
        const px = x + (i - 3) * r * 0.82
        const py = y + Math.sin(i * 1.7) * r * 0.1
        ctx.ellipse(px, py, r * (0.72 + 0.28 * Math.cos(i * 2.1)), r * (0.26 + 0.08 * Math.sin(i * 1.3)), 0.03 * i, 0, Math.PI * 2)
      }
      ctx.fill()
      // 晚霞镶边：只亮下缘，像被低太阳从下面照到
      ctx.globalAlpha = a * 0.75
      ctx.fillStyle = '#ff9e73'
      ctx.beginPath()
      for (let i = 0; i < 6; i++) {
        const px = x + (i - 2.5) * r * 0.86
        const py = y + r * 0.21 + Math.sin(i * 1.7) * r * 0.08
        ctx.ellipse(px, py, r * 0.56, r * 0.11, 0, 0, Math.PI * 2)
      }
      ctx.fill()
      // 顶缘一道更亮的月光边，增加体积
      ctx.globalAlpha = a * 0.3
      ctx.fillStyle = '#c9bcff'
      ctx.beginPath()
      for (let i = 0; i < 6; i++) {
        const px = x + (i - 2.5) * r * 0.82
        ctx.ellipse(px, y - r * 0.17 + Math.sin(i * 1.7) * r * 0.05, r * 0.42, r * 0.07, 0, 0, Math.PI * 2)
      }
      ctx.fill()
    }
    ctx.globalAlpha = 1

    // 远处的地平线墨线 + 几只飞鸟
    roughLine(ctx, 0, h * 0.7, w, h * 0.7 + 2, { rng, width: 2.5, color: 'rgba(20,16,32,0.35)', segments: 14, jitter: 1.4, passes: 1 })
    ctx.strokeStyle = 'rgba(20,16,32,0.75)'
    ctx.lineWidth = 2.4
    ctx.lineCap = 'round'
    for (let i = 0; i < 7; i++) {
      const bx = rand(rng, 0.12, 0.9) * w
      const by = rand(rng, 0.12, 0.34) * h
      const bs = rand(rng, 5, 11)
      ctx.beginPath()
      ctx.moveTo(bx - bs, by)
      ctx.quadraticCurveTo(bx - bs * 0.4, by - bs * 0.7, bx, by)
      ctx.quadraticCurveTo(bx + bs * 0.4, by - bs * 0.7, bx + bs, by)
      ctx.stroke()
    }
    paperGrain(ctx, w, h, { rng, count: 1400, max: 1.4 })
    return canvasTexture(c)
  })
}

// ---------------------------------------------------------------------------
// 地面：沙色 + 手画石板缝 + 笔触
// ---------------------------------------------------------------------------
export function groundTexture() {
  return cached('ground', () => {
    const s = 512
    const c = makeCanvas(s, s)
    const ctx = c.getContext('2d')
    const rng = makeRng(202)
    ctx.fillStyle = PALETTE.sand
    ctx.fillRect(0, 0, s, s)
    // 湿漉漉的水彩底色：偏紫的沥青，带夕阳的暖斑
    for (let i = 0; i < 24; i++) {
      watercolorWash(ctx, rng() * s, rng() * s, rand(rng, 34, 110), rand(rng, 26, 82),
        rng() < 0.5 ? '#8a7fa8' : '#544a70', rng, { alpha: 0.13, layers: 3 })
    }
    for (let i = 0; i < 10; i++) {
      watercolorWash(ctx, rng() * s, rng() * s, rand(rng, 26, 74), rand(rng, 18, 50),
        rng() < 0.5 ? PALETTE.sunDeep : PALETTE.violet, rng, { alpha: 0.09, layers: 2 })
    }
    // 石板缝：每 64px 一条（贴图重复后约每米一条），亮缝 + 暗缝各一道
    const grid = 64
    for (let i = 0; i <= s / grid; i++) {
      roughLine(ctx, i * grid, 0, i * grid, s, { rng, width: 2, color: 'rgba(16,13,27,0.42)', segments: 8, jitter: 2.2, passes: 1 })
      roughLine(ctx, i * grid + 2, 0, i * grid + 2, s, { rng, width: 1.1, color: 'rgba(255,244,226,0.13)', segments: 8, jitter: 2.2, passes: 1 })
      roughLine(ctx, 0, i * grid, s, i * grid, { rng, width: 2, color: 'rgba(16,13,27,0.42)', segments: 8, jitter: 2.2, passes: 1 })
      roughLine(ctx, 0, i * grid + 2, s, i * grid + 2, { rng, width: 1.1, color: 'rgba(255,244,226,0.13)', segments: 8, jitter: 2.2, passes: 1 })
    }
    // 裂纹
    for (let i = 0; i < 14; i++) {
      let x = rng() * s
      let y = rng() * s
      ctx.strokeStyle = 'rgba(16,13,27,0.32)'
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.moveTo(x, y)
      for (let k = 0; k < 5; k++) {
        x += rand(rng, -26, 26)
        y += rand(rng, -26, 26)
        ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
    // 水洼：深色镜面 + 一条高光，像刚被颜料打湿
    for (let i = 0; i < 7; i++) {
      const x = rng() * s
      const y = rng() * s
      const rx = rand(rng, 16, 46)
      const ry = rand(rng, 8, 24)
      ctx.save()
      ctx.globalAlpha = 0.55
      ctx.fillStyle = '#2a2342'
      ctx.beginPath()
      ctx.ellipse(x, y, rx, ry, rand(rng, -0.4, 0.4), 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 0.35
      ctx.strokeStyle = '#c9c4e8'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.ellipse(x - rx * 0.16, y - ry * 0.2, rx * 0.6, ry * 0.42, -0.3, Math.PI * 0.9, Math.PI * 1.75)
      ctx.stroke()
      ctx.restore()
    }
    // 地面上的墨点飞溅
    for (let i = 0; i < 9; i++) {
      const color = [PALETTE.uiAccent, PALETTE.teal, PALETTE.blue, PALETTE.yellow, PALETTE.pink][i % 5]
      inkSplat(ctx, rng() * s, rng() * s, rand(rng, 7, 20), { rng, color, alpha: rand(rng, 0.35, 0.7), arms: 8, drops: 5, spread: 2.2 })
    }
    ctx.globalAlpha = 1
    // 细碎反光点
    for (let i = 0; i < 90; i++) {
      ctx.globalAlpha = rand(rng, 0.06, 0.22)
      ctx.fillStyle = rng() < 0.55 ? '#cfc9ee' : '#ffd8a8'
      ctx.beginPath()
      ctx.ellipse(rng() * s, rng() * s, rand(rng, 1, 4), rand(rng, 0.8, 2.4), rand(rng, 0, 3), 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    paperGrain(ctx, s, s, { rng, count: 900, max: 1.5 })
    return canvasTexture(c)
  })
}

/** 建筑外墙贴图（奶油 / 橘红 / 青绿） */
export function wallTexture(kind = 'cream') {
  return cached('wall-' + kind, () => {
    const s = 256
    const base = kind === 'orange' ? PALETTE.orange : kind === 'teal' ? PALETTE.teal : PALETTE.cream
    const light = kind === 'orange' ? '#ffa377' : kind === 'teal' ? '#7ee9db' : '#fff4e2'
    const dark = kind === 'orange' ? '#b74332' : kind === 'teal' ? '#176c6a' : '#b7a190'
    const accent = kind === 'orange' ? PALETTE.teal : kind === 'teal' ? PALETTE.yellow : PALETTE.uiAccent
    const c = makeCanvas(s, s)
    const ctx = c.getContext('2d')
    const rng = makeRng(kind === 'orange' ? 303 : kind === 'teal' ? 404 : 505)
    ctx.fillStyle = base
    ctx.fillRect(0, 0, s, s)
    // 水彩晕染：同色系深浅块 + 一点点对比色渗色
    for (let i = 0; i < 16; i++) {
      watercolorWash(ctx, rng() * s, rng() * s, rand(rng, 18, 62), rand(rng, 14, 46),
        rng() < 0.55 ? light : dark, rng, { alpha: 0.13, layers: 3 })
    }
    for (let i = 0; i < 4; i++) {
      watercolorWash(ctx, rng() * s, rng() * s, rand(rng, 14, 40), rand(rng, 12, 34),
        accent, rng, { alpha: 0.07, layers: 2 })
    }
    // 从顶部流下的颜料痕
    for (let i = 0; i < 7; i++) {
      const x = rng() * s
      const len = rand(rng, 18, 90)
      const w = rand(rng, 1.6, 5)
      ctx.globalAlpha = rand(rng, 0.12, 0.3)
      ctx.fillStyle = rng() < 0.6 ? dark : accent
      ctx.beginPath()
      ctx.roundRect ? ctx.roundRect(x, 0, w, len, w / 2) : ctx.rect(x, 0, w, len)
      ctx.fill()
      ctx.beginPath()
      ctx.arc(x + w / 2, len, w * 0.8, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    // 抹灰接缝
    for (let i = 0; i < 3; i++) {
      const y = ((i + 1) / 4) * s + rand(rng, -8, 8)
      roughLine(ctx, 0, y, s, y + rand(rng, -3, 3), { rng, width: 1.8, color: 'rgba(16,13,27,0.3)', segments: 6, jitter: 1.6, passes: 1 })
      roughLine(ctx, 0, y + 2, s, y + 2, { rng, width: 1, color: 'rgba(255,244,226,0.16)', segments: 6, jitter: 1.6, passes: 1 })
    }
    // 墙脚沾到的墨迹与飞溅
    inkSplat(ctx, rand(rng, 30, s - 30), s - rand(rng, 8, 26), rand(rng, 9, 20), { rng, color: accent, alpha: 0.5, arms: 8, drops: 5, drip: true, dripCount: 2 })
    inkSplat(ctx, rand(rng, 20, s - 20), rand(rng, 24, s - 24), rand(rng, 5, 11), { rng, color: PALETTE.ink, alpha: 0.25, arms: 7, drops: 4 })
    // 边缘阴影（贴图重复时形成每块板四周的暗角）
    hatch(ctx, 0, s - 26, s, 26, { rng, spacing: 9, angle: -0.75, color: 'rgba(16,13,27,0.22)', len: 0.32 })
    hatch(ctx, 0, 0, 22, s, { rng, spacing: 11, angle: -0.2, color: 'rgba(16,13,27,0.15)', len: 0.22 })
    paperGrain(ctx, s, s, { rng, count: 420, max: 1.3 })
    return canvasTexture(c)
  })
}

/** 木箱：奶油木板 + 黄色胶带 + 叉线 + 手写标记 */
export function crateTexture() {
  return cached('crate', () => {
    const s = 256
    const c = makeCanvas(s, s)
    const ctx = c.getContext('2d')
    const rng = makeRng(606)
    ctx.fillStyle = '#8f5d40'
    ctx.fillRect(0, 0, s, s)
    // 木板：暖木色 + 墨色接缝
    for (let i = 0; i < 4; i++) {
      const y = (i * s) / 4
      ctx.globalAlpha = rand(rng, 0.35, 0.65)
      ctx.fillStyle = i % 2 ? '#a96b48' : '#7c4d36'
      ctx.fillRect(0, y, s, s / 4)
      ctx.globalAlpha = 1
      roughLine(ctx, 0, y, s, y + rand(rng, -2, 2), { rng, width: 2.2, color: 'rgba(16,13,27,0.55)', segments: 5, jitter: 1.4, passes: 1 })
    }
    // 木纹
    for (let i = 0; i < 22; i++) {
      const y = rng() * s
      ctx.strokeStyle = 'rgba(56,30,22,0.32)'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(0, y)
      for (let x = 0; x <= s; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.05 + i) * 2.2)
      ctx.stroke()
    }
    // 叉线加固
    roughLine(ctx, 14, 14, s - 14, s - 14, { rng, width: 3.4, color: 'rgba(16,13,27,0.52)', segments: 4, jitter: 1.6, passes: 1 })
    roughLine(ctx, s - 14, 14, 14, s - 14, { rng, width: 3.4, color: 'rgba(16,13,27,0.52)', segments: 4, jitter: 1.6, passes: 1 })
    // 橙色胶带 + 白色高光
    ctx.save()
    ctx.globalAlpha = 0.95
    ctx.fillStyle = PALETTE.uiAccent
    ctx.fillRect(0, s * 0.42, s, s * 0.16)
    ctx.globalAlpha = 0.3
    ctx.fillStyle = '#fff4e2'
    ctx.fillRect(0, s * 0.435, s, s * 0.035)
    ctx.restore()
    roughLine(ctx, 0, s * 0.42, s, s * 0.42 + 1, { rng, width: 2.5, color: 'rgba(16,13,27,0.6)', segments: 6, jitter: 1.2, passes: 1 })
    roughLine(ctx, 0, s * 0.58, s, s * 0.58 - 1, { rng, width: 2.5, color: 'rgba(16,13,27,0.6)', segments: 6, jitter: 1.2, passes: 1 })
    handText(ctx, 'SUPPLY', s * 0.5, s * 0.5, {
      rng, font: displayFont(27), outlineWidth: 0, shadow: false, color: PALETTE.warmWhite
    })
    // 边角墨溅
    inkSplat(ctx, s * 0.86, s * 0.84, 13, { rng, color: PALETTE.ink, alpha: 0.35, arms: 7, drops: 4 })
    // 外框
    roughRect(ctx, 6, 6, s - 12, s - 12, { rng, fill: null, width: 2.8, jitter: 2.4, passes: 2 })
    paperGrain(ctx, s, s, { rng, count: 260, max: 1.2 })
    return canvasTexture(c)
  })
}

/** 油桶：青绿桶身 + 深色箍 + 涂鸦 */
export function barrelTexture() {
  return cached('barrel', () => {
    const w = 256
    const h = 128
    const c = makeCanvas(w, h)
    const ctx = c.getContext('2d')
    const rng = makeRng(707)
    ctx.fillStyle = '#1d5f6c'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 14; i++) {
      watercolorWash(ctx, rng() * w, rng() * h, rand(rng, 12, 40), rand(rng, 8, 22),
        rng() < 0.5 ? PALETTE.teal : PALETTE.dark, rng, { alpha: 0.18, layers: 2 })
    }
    // 橙色警示箍
    for (const y of [h * 0.24, h * 0.72]) {
      ctx.fillStyle = y < h * 0.5 ? PALETTE.uiAccent : PALETTE.yellow
      ctx.globalAlpha = 0.92
      ctx.fillRect(0, y, w, h * 0.075)
      ctx.globalAlpha = 1
      roughLine(ctx, 0, y, w, y + rand(rng, -1, 1), { rng, width: 2, color: 'rgba(16,13,27,0.7)', segments: 6, jitter: 1, passes: 1 })
      roughLine(ctx, 0, y + h * 0.075, w, y + h * 0.075, { rng, width: 2, color: 'rgba(16,13,27,0.7)', segments: 6, jitter: 1, passes: 1 })
    }
    // 铆钉
    ctx.fillStyle = 'rgba(255,244,226,0.8)'
    for (let i = 0; i < 10; i++) {
      ctx.beginPath()
      ctx.arc((i / 10) * w + 8, h * 0.5, 2.6, 0, Math.PI * 2)
      ctx.fill()
    }
    // 滴落的墨
    inkSplat(ctx, w * 0.16, h * 0.3, 9, { rng, color: PALETTE.uiAccent, alpha: 0.55, arms: 7, drops: 4, drip: true, dripCount: 2 })
    handText(ctx, 'FUEL', w * 0.5, h * 0.5, {
      rng, font: displayFont(23), color: PALETTE.warmWhite, outlineWidth: 5, shadowOffset: 3
    })
    return canvasTexture(c)
  })
}

/** 高台 / 台阶：水泥板 + 裂纹 */
export function concreteTexture() {
  return cached('concrete', () => {
    const s = 256
    const c = makeCanvas(s, s)
    const ctx = c.getContext('2d')
    const rng = makeRng(808)
    ctx.fillStyle = '#555273'
    ctx.fillRect(0, 0, s, s)
    for (let i = 0; i < 20; i++) {
      watercolorWash(ctx, rng() * s, rng() * s, rand(rng, 16, 54), rand(rng, 12, 40),
        rng() < 0.5 ? '#8d89b5' : '#34304f', rng, { alpha: 0.16, layers: 2 })
    }
    // 湿润反光
    for (let i = 0; i < 6; i++) {
      ctx.globalAlpha = rand(rng, 0.08, 0.2)
      ctx.strokeStyle = '#d6d2f2'
      ctx.lineWidth = rand(rng, 2, 5)
      ctx.lineCap = 'round'
      ctx.beginPath()
      const x = rng() * s
      const y = rng() * s
      ctx.moveTo(x, y)
      ctx.quadraticCurveTo(x + rand(rng, 10, 40), y + rand(rng, -10, 10), x + rand(rng, 40, 90), y + rand(rng, -6, 6))
      ctx.stroke()
    }
    ctx.globalAlpha = 1
    for (let i = 0; i < 10; i++) {
      let x = rng() * s
      let y = rng() * s
      ctx.strokeStyle = 'rgba(16,13,27,0.36)'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(x, y)
      for (let k = 0; k < 4; k++) {
        x += rand(rng, -30, 30)
        y += rand(rng, -30, 30)
        ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
    inkSplat(ctx, rand(rng, 30, s - 30), rand(rng, 30, s - 30), rand(rng, 8, 16), {
      rng, color: rng() < 0.5 ? PALETTE.teal : PALETTE.uiAccent, alpha: 0.4, arms: 8, drops: 5
    })
    roughRect(ctx, 5, 5, s - 10, s - 10, { rng, fill: null, width: 2.5, jitter: 2, passes: 1, stroke: 'rgba(16,13,27,0.4)' })
    paperGrain(ctx, s, s, { rng, count: 380, max: 1.3 })
    return canvasTexture(c)
  })
}

/** 黄黑警示条纹（高台边缘 / 台阶) */
export function hazardTexture() {
  return cached('hazard', () => {
    const s = 128
    const c = makeCanvas(s, s)
    const ctx = c.getContext('2d')
    const rng = makeRng(909)
    ctx.fillStyle = PALETTE.uiAccent
    ctx.fillRect(0, 0, s, s)
    ctx.save()
    ctx.fillStyle = PALETTE.ink
    for (let i = -2; i < 8; i++) {
      ctx.save()
      ctx.translate(i * 32, 0)
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(14, 0)
      ctx.lineTo(14 - s, s)
      ctx.lineTo(-s, s)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    }
    ctx.restore()
    paperGrain(ctx, s, s, { rng, count: 120, max: 1.2 })
    return canvasTexture(c)
  })
}

// ---------------------------------------------------------------------------
// 装饰贴片：窗户、门、招牌、涂鸦
// ---------------------------------------------------------------------------
export function windowTexture(variant = 0) {
  return cached('window-' + variant, () => {
    const w = 128
    const h = 160
    const c = makeCanvas(w, h)
    const ctx = c.getContext('2d')
    const rng = makeRng(1000 + variant * 37)
    const frame = variant === 1 ? PALETTE.orange : variant === 2 ? PALETTE.blue : PALETTE.teal
    // 玻璃：黄昏时亮着灯的暖色窗，variant 2 是冷色的月光窗
    const warm = variant !== 2
    const glass = ctx.createLinearGradient(0, 12, 0, h - 12)
    glass.addColorStop(0, warm ? '#ffd98f' : '#7fa9d9')
    glass.addColorStop(0.55, warm ? '#ff9d5c' : '#4c6fa8')
    glass.addColorStop(1, warm ? '#c9553f' : '#2b3566')
    roughRect(ctx, 12, 12, w - 24, h - 24, { rng, fill: glass, width: 4, jitter: 2.6, passes: 2 })
    // 斜向高光
    ctx.save()
    ctx.globalAlpha = 0.45
    ctx.fillStyle = '#fff6e6'
    ctx.beginPath()
    ctx.moveTo(20, h - 30)
    ctx.lineTo(66, 20)
    ctx.lineTo(92, 20)
    ctx.lineTo(30, h - 30)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
    // 窗内剪影
    ctx.save()
    ctx.globalAlpha = 0.35
    ctx.fillStyle = PALETTE.ink
    ctx.fillRect(24, h * 0.62, w - 48, 6)
    ctx.beginPath()
    ctx.arc(w * 0.32, h * 0.58, 10, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    // 窗框
    ctx.save()
    ctx.strokeStyle = frame
    ctx.lineWidth = 8
    ctx.lineCap = 'round'
    roughLine(ctx, w / 2, 14, w / 2 + rand(rng, -3, 3), h - 14, { rng, width: 8, color: frame, segments: 3, jitter: 2, passes: 1 })
    roughLine(ctx, 14, h * 0.45, w - 14, h * 0.45, { rng, width: 8, color: frame, segments: 3, jitter: 2, passes: 1 })
    ctx.restore()
    roughRect(ctx, 12, 12, w - 24, h - 24, { rng, fill: null, width: 5, jitter: 2.4, passes: 2 })
    // 窗台
    roughRect(ctx, 4, h - 20, w - 8, 16, { rng, fill: '#3a3155', width: 3.5, jitter: 2, passes: 1 })
    // 遮阳棚
    if (variant !== 2) {
      ctx.save()
      ctx.fillStyle = variant === 1 ? PALETTE.yellow : PALETTE.orange
      ctx.beginPath()
      ctx.moveTo(0, 8)
      ctx.lineTo(w, 0)
      ctx.lineTo(w - 6, 26)
      ctx.lineTo(6, 34)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
      roughLine(ctx, 0, 8, w, 0, { rng, width: 3, color: 'rgba(16,13,27,0.65)', segments: 4, jitter: 1.6, passes: 1 })
    }
    return canvasTexture(c)
  })
}

/** 招牌 / 字牌：自动按文字宽度出图 */
function isLightColor(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''))
  if (!m) return false
  const n = parseInt(m[1], 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  return (r * 0.299 + g * 0.587 + b * 0.114) > 150
}

export function signTexture(text, o = {}) {
  const key = 'sign-' + text + '-' + JSON.stringify(o)
  return cached(key, () => {
    const fontSize = o.fontSize || 44
    const pad = o.pad ?? 26
    const font = displayFont(fontSize)
    const measure = makeCanvas(8, 8).getContext('2d')
    measure.font = font
    const tw = Math.ceil(measure.measureText(text).width)
    const w = Math.min(2048, tw + pad * 2)
    const h = fontSize + pad * 2
    const c = makeCanvas(w, h)
    const ctx = c.getContext('2d')
    const rng = makeRng(1200 + text.length * 13 + fontSize)
    const bg = o.bg || PALETTE.uiPanel
    const lightPlate = isLightColor(bg)
    const textColor = o.color || (lightPlate ? PALETTE.ink : PALETTE.warmWhite)
    if (o.plate !== false) {
      roughRect(ctx, 6, 6, w - 12, h - 12, { rng, fill: bg, width: 5, jitter: 3, passes: 2, radius: 14 })
      // 内层亮边：INKWAVE 的贴纸感
      ctx.save()
      ctx.strokeStyle = lightPlate ? 'rgba(16,13,27,0.55)' : 'rgba(255,244,226,0.28)'
      ctx.lineWidth = 2
      ctx.beginPath()
      if (ctx.roundRect) ctx.roundRect(12, 12, w - 24, h - 24, 9)
      else ctx.rect(12, 12, w - 24, h - 24)
      ctx.stroke()
      ctx.restore()
      // 贴纸上的颜料飞溅
      if (o.splat !== false) {
        inkSplat(ctx, w * (0.12 + rng() * 0.16), h * (0.3 + rng() * 0.4), h * 0.16, {
          rng, color: o.stripe || (lightPlate ? PALETTE.uiAccent : PALETTE.teal), alpha: 0.55, arms: 8, drops: 4, spread: 1.8
        })
      }
      if (o.stripe) {
        ctx.save()
        ctx.globalAlpha = 0.95
        ctx.fillStyle = o.stripe
        ctx.fillRect(8, h - 15, w - 16, 8)
        ctx.restore()
      }
    }
    handText(ctx, text, w / 2, h / 2 + 2, {
      rng,
      font,
      color: textColor,
      outlineColor: o.outlineColor || (lightPlate ? PALETTE.warmWhite : PALETTE.ink),
      outlineWidth: o.outlineWidth ?? (o.plate === false ? 8 : 5),
      shadow: o.plate === false,
      shadowOffset: 4,
      rotate: o.rotate || 0
    })
    const t = canvasTexture(c)
    t.userData = { aspect: w / h }
    return t
  })
}

/** 涂鸦印记：手画星星 / 箭头 / 记号线 */
export function graffitiTexture(kind = 'star') {
  return cached('graffiti-' + kind, () => {
    const s = 128
    const c = makeCanvas(s, s)
    const ctx = c.getContext('2d')
    const rng = makeRng(1300 + kind.length * 17)
    if (kind === 'star') {
      ctx.save()
      ctx.translate(s / 2, s / 2)
      ctx.fillStyle = PALETTE.yellow
      ctx.strokeStyle = PALETTE.ink
      ctx.lineWidth = 6
      ctx.beginPath()
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5
        const a2 = a + Math.PI / 5
        ctx.lineTo(Math.cos(a) * 46, Math.sin(a) * 46)
        ctx.lineTo(Math.cos(a2) * 20, Math.sin(a2) * 20)
      }
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.restore()
      roughLine(ctx, s / 2 - 40, s / 2, s / 2 + 40, s / 2, { rng, width: 3, color: PALETTE.warmWhite, segments: 3, jitter: 2, passes: 1 })
    } else if (kind === 'arrow') {
      ctx.save()
      ctx.strokeStyle = PALETTE.warmWhite
      ctx.lineWidth = 18
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(20, s / 2)
      ctx.lineTo(s - 26, s / 2)
      ctx.moveTo(s - 50, s / 2 - 24)
      ctx.lineTo(s - 22, s / 2)
      ctx.lineTo(s - 50, s / 2 + 24)
      ctx.stroke()
      ctx.strokeStyle = PALETTE.ink
      ctx.lineWidth = 5
      ctx.stroke()
      ctx.restore()
    } else if (kind === 'splat') {
      inkSplat(ctx, s / 2, s / 2, 34, { rng, color: PALETTE.uiAccent, arms: 10, drops: 7, spread: 1.9 })
      inkSplat(ctx, s / 2, s / 2, 18, { rng, color: PALETTE.yellow, arms: 7, drops: 3, spread: 1.4, alpha: 0.9 })
    }
    return canvasTexture(c)
  })
}

// ---------------------------------------------------------------------------
// 角色面部贴片（三种表情）
// ---------------------------------------------------------------------------
export const FACE_STYLES = ['smile', 'squint', 'dazed']

export function faceTexture(style = 'smile', paint = PALETTE.teal) {
  return cached('face-' + style + '-' + paint, () => {
    const s = 256
    const c = makeCanvas(s, s)
    const ctx = c.getContext('2d')
    const rng = makeRng(1400 + style.length * 29)
    const ink = PALETTE.ink
    const eye = (x, y, r, op = 1) => {
      ctx.globalAlpha = op
      ctx.fillStyle = ink
      ctx.beginPath()
      ctx.ellipse(x, y, r, r * (style === 'dazed' ? 1.25 : 1.05), 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1
    }
    const blush = (x, y) => {
      ctx.save()
      ctx.globalAlpha = 0.5
      ctx.fillStyle = PALETTE.blush
      ctx.beginPath()
      ctx.ellipse(x, y, 26, 17, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 0.35
      ctx.beginPath()
      ctx.ellipse(x, y + 1, 18, 10, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
    blush(48, 152)
    blush(208, 152)

    if (style === 'smile') {
      eye(88, 112, 12)
      eye(168, 112, 12)
      ctx.strokeStyle = ink
      ctx.lineWidth = 6
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.arc(128, 138, 30, 0.18 * Math.PI, 0.82 * Math.PI)
      ctx.stroke()
      // 小鼻子
      ctx.lineWidth = 5
      ctx.beginPath()
      ctx.arc(128, 128, 7, 0.1 * Math.PI, 0.9 * Math.PI)
      ctx.stroke()
    } else if (style === 'squint') {
      ctx.strokeStyle = ink
      ctx.lineWidth = 7
      ctx.lineCap = 'round'
      for (const x of [88, 168]) {
        ctx.beginPath()
        ctx.arc(x, 120, 17, 1.15 * Math.PI, 1.85 * Math.PI)
        ctx.stroke()
      }
      ctx.beginPath()
      ctx.arc(128, 132, 34, 0.12 * Math.PI, 0.88 * Math.PI)
      ctx.stroke()
      ctx.lineWidth = 5
      ctx.beginPath()
      ctx.arc(128, 128, 7, 0.1 * Math.PI, 0.9 * Math.PI)
      ctx.stroke()
    } else {
      eye(88, 110, 15)
      eye(168, 110, 15)
      ctx.save()
      ctx.globalAlpha = 0.85
      ctx.fillStyle = '#FFFFFF'
      ctx.beginPath()
      ctx.arc(92, 105, 4.5, 0, Math.PI * 2)
      ctx.arc(172, 105, 4.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
      ctx.strokeStyle = ink
      ctx.lineWidth = 6
      ctx.beginPath()
      ctx.ellipse(128, 142, 14, 17, 0, 0, Math.PI * 2)
      ctx.stroke()
      ctx.fillStyle = '#C9716A'
      ctx.beginPath()
      ctx.ellipse(128, 148, 9, 10, 0, 0, Math.PI * 2)
      ctx.fill()
      // 眉
      ctx.lineWidth = 5
      ctx.beginPath()
      ctx.moveTo(72, 82)
      ctx.lineTo(104, 76)
      ctx.moveTo(184, 82)
      ctx.lineTo(152, 76)
      ctx.stroke()
    }
    // 脸颊上的一小抹队色颜料：一抹跟队伍走，另一抹用对比色，别撞成一片
    const second = paint === PALETTE.yellow ? PALETTE.teal : PALETTE.yellow
    inkSplat(ctx, 206, 86, 12, { rng, color: paint, alpha: 0.6, arms: 7, drops: 4, spread: 1.6 })
    inkSplat(ctx, 54, 196, 7, { rng, color: second, alpha: 0.5, arms: 6, drops: 3, spread: 1.4 })
    // 手绘描边：整脸外圈淡淡一圈排线
    hatch(ctx, 20, 200, s - 40, 40, { rng, spacing: 12, angle: -0.4, color: 'rgba(16,13,27,0.18)', len: 0.2 })
    return canvasTexture(c)
  })
}

/** 手画气泡：! 或 ? */
export function bubbleTexture(symbol = '!') {
  return cached('bubble-' + symbol, () => {
    const s = 128
    const c = makeCanvas(s, s)
    const ctx = c.getContext('2d')
    const rng = makeRng(1500 + symbol.charCodeAt(0))
    ctx.save()
    ctx.translate(64, 54)
    ctx.beginPath()
    ctx.ellipse(0, 0, 50, 38, 0, 0, Math.PI * 2)
    ctx.restore()
    ctx.fillStyle = PALETTE.warmWhite
    ctx.fill()
    ctx.strokeStyle = PALETTE.ink
    ctx.lineWidth = 6
    ctx.stroke()
    // 尾巴
    ctx.beginPath()
    ctx.moveTo(52, 84)
    ctx.lineTo(46, 110)
    ctx.lineTo(74, 86)
    ctx.closePath()
    ctx.fillStyle = PALETTE.warmWhite
    ctx.fill()
    ctx.stroke()
    handText(ctx, symbol, 64, 52, {
      rng, font: displayFont(54), color: PALETTE.uiAccent, outline: false, shadow: false
    })
    return canvasTexture(c)
  })
}

/** 漫画词 */
export function comicWordTexture(word, color = PALETTE.uiAccent) {
  return cached('word-' + word, () => {
    const fontSize = 64
    const font = displayFont(fontSize)
    const measure = makeCanvas(8, 8).getContext('2d')
    measure.font = font
    const tw = measure.measureText(word).width
    const w = Math.ceil(tw + 64)
    const h = fontSize + 52
    const c = makeCanvas(w, h)
    const ctx = c.getContext('2d')
    const rng = makeRng(1600 + word.length * 7)
    handText(ctx, word, w / 2, h / 2, {
      rng, font, color, outlineColor: PALETTE.ink, outlineWidth: 14, shadowOffset: 5, shadowAlpha: 0.65
    })
    const t = canvasTexture(c)
    t.userData = { aspect: w / h }
    return t
  })
}

// ---------------------------------------------------------------------------
// 战斗特效贴图
// ---------------------------------------------------------------------------
export function flashTexture() {
  return cached('flash', () => {
    const s = 128
    const c = makeCanvas(s, s)
    const ctx = c.getContext('2d')
    const rng = makeRng(1700)
    const cx = 64
    const cy = 64
    ctx.fillStyle = PALETTE.yellow
    ctx.beginPath()
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2
      const r = i % 2 === 0 ? 58 : 20
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r)
    }
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#FFF7DC'
    ctx.beginPath()
    ctx.arc(cx, cy, 22, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(41,51,49,0.75)'
    ctx.lineWidth = 3
    ctx.beginPath()
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2
      const r = i % 2 === 0 ? 58 : 20
      if (i === 0) ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r)
      else ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r)
    }
    ctx.closePath()
    ctx.stroke()
    return canvasTexture(c)
  })
}

export function puffTexture() {
  return cached('puff', () => {
    const s = 128
    const c = makeCanvas(s, s)
    const ctx = c.getContext('2d')
    const rng = makeRng(1800)
    ctx.fillStyle = PALETTE.warmWhite
    ctx.beginPath()
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.4
      ctx.arc(64 + Math.cos(a) * 22, 64 + Math.sin(a) * 20, rand(rng, 16, 30), 0, Math.PI * 2)
    }
    ctx.fill()
    ctx.strokeStyle = 'rgba(41,51,49,0.6)'
    ctx.lineWidth = 3
    ctx.stroke()
    return canvasTexture(c)
  })
}

export function holeTexture() {
  return cached('hole', () => {
    const s = 64
    const c = makeCanvas(s, s)
    const ctx = c.getContext('2d')
    const rng = makeRng(1900)
    ctx.fillStyle = PALETTE.ink
    ctx.beginPath()
    ctx.ellipse(32, 32, 11, 11, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(16,13,27,0.85)'
    ctx.lineWidth = 3
    for (let i = 0; i < 7; i++) {
      const a = rand(rng, 0, Math.PI * 2)
      const r = rand(rng, 12, 28)
      ctx.beginPath()
      ctx.moveTo(32 + Math.cos(a) * 10, 32 + Math.sin(a) * 10)
      ctx.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r)
      ctx.stroke()
    }
    return canvasTexture(c)
  })
}

export function sparkTexture() {
  return cached('spark', () => {
    const s = 64
    const c = makeCanvas(s, s)
    const ctx = c.getContext('2d')
    ctx.fillStyle = PALETTE.yellow
    ctx.beginPath()
    ctx.arc(32, 32, 9, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(41,51,49,0.7)'
    ctx.lineWidth = 3
    ctx.stroke()
    return canvasTexture(c)
  })
}

/**
 * 地面 / 墙面用的颜料飞溅贴片（透明底）。
 * seed 用来让同一颜色也能出好几张不同形状，避免场上全是复制粘贴。
 */
export function inkSplatTexture(color = PALETTE.uiAccent, seed = 0) {
  return cached('inksplat-' + color + '-' + seed, () => {
    const s = 256
    const c = makeCanvas(s, s)
    const ctx = c.getContext('2d')
    const rng = makeRng(2100 + seed * 97)
    // 先垫一层深色投影，飞溅才有厚度
    inkSplat(ctx, s / 2 + 3, s / 2 + 4, 74, { rng, color: PALETTE.ink, alpha: 0.7, arms: 10, drops: 9, spread: 1.55 })
    inkSplat(ctx, s / 2, s / 2, 72, { rng, color, alpha: 0.96, arms: 10, drops: 9, spread: 1.55 })
    // 湿润高光
    ctx.globalAlpha = 0.35
    ctx.fillStyle = '#fff4e2'
    ctx.beginPath()
    ctx.ellipse(s * 0.42, s * 0.4, 16, 9, -0.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.globalAlpha = 1
    return canvasTexture(c)
  })
}

/** 水洼：深墨色水面 + 一条天光反射，铺在地面上增加「刚下过雨」的湿感 */
export function puddleTexture() {
  return cached('puddle', () => {
    const s = 256
    const c = makeCanvas(s, s)
    const ctx = c.getContext('2d')
    const rng = makeRng(2200)
    const g = ctx.createRadialGradient(s / 2, s / 2, 8, s / 2, s / 2, s / 2)
    g.addColorStop(0, 'rgba(24,20,42,0.9)')
    g.addColorStop(0.72, 'rgba(36,30,62,0.72)')
    g.addColorStop(1, 'rgba(36,30,62,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.ellipse(s / 2, s / 2, s * 0.47, s * 0.3, 0.1, 0, Math.PI * 2)
    ctx.fill()
    // 天光：上缘偏紫、下缘偏橙
    ctx.globalAlpha = 0.55
    ctx.strokeStyle = '#c9bcff'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.ellipse(s * 0.47, s * 0.44, s * 0.32, s * 0.17, 0.1, Math.PI * 1.1, Math.PI * 1.9)
    ctx.stroke()
    ctx.globalAlpha = 0.35
    ctx.strokeStyle = PALETTE.sunDeep
    ctx.beginPath()
    ctx.ellipse(s * 0.55, s * 0.62, s * 0.3, s * 0.12, 0.1, Math.PI * 0.15, Math.PI * 0.9)
    ctx.stroke()
    paperGrain(ctx, s, s, { rng, count: 90, max: 1 })
    return canvasTexture(c)
  })
}

/** 第一人称武器用的纸板贴图 */
export function cardboardTexture() {
  return cached('cardboard', () => {
    const s = 256
    const c = makeCanvas(s, s)
    const ctx = c.getContext('2d')
    const rng = makeRng(2000)
    ctx.fillStyle = '#e8d3a9'
    ctx.fillRect(0, 0, s, s)
    for (let i = 0; i < 20; i++) {
      watercolorWash(ctx, rng() * s, rng() * s, rand(rng, 18, 60), rand(rng, 12, 40),
        rng() < 0.5 ? '#fff1cf' : '#c7a978', rng, { alpha: 0.14, layers: 2 })
    }
    ctx.globalAlpha = 1
    for (let i = 0; i < 8; i++) {
      const y = (i / 8) * s
      roughLine(ctx, 0, y, s, y + rand(rng, -2, 2), { rng, width: 1.6, color: 'rgba(16,13,27,0.24)', segments: 5, jitter: 1.2, passes: 1 })
    }
    // 纸板枪也要沾到颜料
    inkSplat(ctx, rand(rng, 30, s - 30), rand(rng, 30, s - 30), rand(rng, 10, 22), {
      rng, color: rng() < 0.5 ? PALETTE.teal : PALETTE.uiAccent, alpha: 0.35, arms: 8, drops: 5
    })
    paperGrain(ctx, s, s, { count: 300, rng, max: 1.2 })
    return canvasTexture(c)
  })
}
