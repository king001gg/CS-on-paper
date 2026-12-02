// 纸上交锋 · PAPER STRIKE
// Canvas 2D 基础工具：固定随机种子 + 墨线 / 水彩晕染 / 飞溅 / 排线。
// 视觉语言参考 INKWAVE：深墨底、饱和的橙与电光蓝、湿润高光、粗白描边。
// 所有抖动都来自固定种子，保证同一张贴图每次运行都完全一致（不会逐帧闪动）。

export const PALETTE = {
  // —— 结构色：轮廓、暗部、纸张 ——
  ink: '#100d1b',
  dark: '#241d38',
  cream: '#f3e6d0',
  warmWhite: '#fff4e2',
  paper: '#f4ebdc',
  // —— 黄昏街区的主色 ——
  sand: '#6f6787',
  orange: '#ff7a45',
  teal: '#2fc4b2',
  blue: '#4b6bff',
  yellow: '#ffd15c',
  // —— 天空与空气 ——
  sky: '#332b52',
  fog: '#7d6f96',
  sun: '#ffd9a3',
  sunDeep: '#ff9d5c',
  // —— 界面 ——
  uiAccent: '#ff8a14',
  uiAccentDeep: '#6a3a12',
  uiBlue: '#2f5bff',
  uiBlueDeep: '#1d2766',
  uiText: '#15121c',
  uiMuted: '#c3bdd6',
  uiPanel: '#1f1a2c',
  uiPanelDeep: '#15121c',
  danger: '#ff3d5e',
  aqua: '#8ff5e4',
  pink: '#ff6f9e',
  violet: '#8a6bff',
  // —— 纸板小豆人 ——
  skin: '#f6c99f',
  shirtOrange: '#ff7a45',
  shirtBlue: '#5b7cff',
  shirtYellow: '#ffd15c',
  hatTeal: '#1fb8a8',
  blush: '#ff8f9e'
}

/** 展示字体：有 Titan One 就用，没有就退到系统里最粗的拉丁/中文黑体 */
export const DISPLAY_FONT = '"Titan One", "Arial Black", "Segoe UI Black", "Microsoft YaHei", "PingFang SC", "Heiti SC", sans-serif'
export const BODY_FONT = '"Rubik", "Segoe UI Variable", "Segoe UI", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif'

/** Canvas 的 font 简写。中文会落到雅黑/苹方，靠描边和投影补足「厚」的感觉。 */
export function displayFont(size, weight = 900) {
  return `${weight} ${size}px ${DISPLAY_FONT}`
}

/** 固定种子随机数（mulberry32） */
export function makeRng(seed = 1) {
  let a = seed >>> 0
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function rand(rng, min, max) {
  return min + (max - min) * rng()
}

export function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length) % arr.length]
}

/** 带手抖的折线：把一条直线拆成若干段，每段端点做固定偏移 */
export function roughLine(ctx, x1, y1, x2, y2, o = {}) {
  const rng = o.rng || makeRng(7)
  const width = o.width ?? 2
  const color = o.color || PALETTE.ink
  const passes = o.passes ?? 2
  const jitter = o.jitter ?? 1.6
  const segments = o.segments ?? Math.max(2, Math.round(Math.hypot(x2 - x1, y2 - y1) / 22))
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineCap = 'round'
  for (let p = 0; p < passes; p++) {
    ctx.lineWidth = width * (p === 0 ? 1 : rand(rng, 0.5, 0.8))
    ctx.globalAlpha = p === 0 ? 1 : rand(rng, 0.35, 0.7)
    ctx.beginPath()
    // 断笔：随机跳过一小段
    const gapAt = rng() < 0.35 ? Math.floor(rng() * segments) : -1
    for (let i = 0; i <= segments; i++) {
      if (i === gapAt) continue
      const t = i / segments
      const jx = i === 0 || i === segments ? 0 : rand(rng, -jitter, jitter)
      const jy = i === 0 || i === segments ? 0 : rand(rng, -jitter, jitter)
      const x = x1 + (x2 - x1) * t + jx
      const y = y1 + (y2 - y1) * t + jy
      if (i === 0 || i === gapAt + 1 || (gapAt === 0 && i === 1)) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
  ctx.restore()
}

/** 封闭的歪斜多边形路径 */
export function roughPolyPath(ctx, pts, rng, jitter = 1.5) {
  ctx.beginPath()
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i]
    const jx = rand(rng, -jitter, jitter)
    const jy = rand(rng, -jitter, jitter)
    if (i === 0) ctx.moveTo(x + jx, y + jy)
    else ctx.lineTo(x + jx, y + jy)
  }
  ctx.closePath()
}

/** 手绘矩形：先歪斜填色，再描两遍边框 */
export function roughRect(ctx, x, y, w, h, o = {}) {
  const rng = o.rng || makeRng(11)
  const jitter = o.jitter ?? 1.6
  const inset = o.inset ?? 0
  const fill = o.fill
  const stroke = o.stroke === null ? null : o.stroke || PALETTE.ink
  const radius = o.radius ?? 0

  const pts = radius > 0
    ? roundRectPoints(x + inset, y + inset, w - inset * 2, h - inset * 2, radius, 3)
    : [
        [x + inset, y + inset],
        [x + w - inset, y + inset],
        [x + w - inset, y + h - inset],
        [x + inset, y + h - inset]
      ]

  ctx.save()
  if (fill) {
    ctx.fillStyle = fill
    roughPolyPath(ctx, pts, rng, jitter)
    ctx.fill()
    // 涂色不匀：补一笔更饱和的色块
    if (o.patchy !== false) {
      ctx.globalAlpha = rand(rng, 0.18, 0.34)
      ctx.beginPath()
      const cx = x + w * rand(rng, 0.25, 0.5)
      const cy = y + h * rand(rng, 0.25, 0.5)
      ctx.ellipse(cx, cy, w * rand(rng, 0.18, 0.34), h * rand(rng, 0.16, 0.3), rand(rng, -0.3, 0.3), 0, Math.PI * 2)
      ctx.fillStyle = o.patchColor || 'rgba(255,255,255,0.75)'
      ctx.fill()
      ctx.globalAlpha = 1
    }
  }
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.lineCap = 'round'
    for (let p = 0; p < (o.passes ?? 2); p++) {
      ctx.lineWidth = (o.width ?? 3) * (p === 0 ? 1 : rand(rng, 0.45, 0.7))
      ctx.globalAlpha = p === 0 ? 1 : rand(rng, 0.4, 0.75)
      roughPolyPath(ctx, pts, rng, jitter)
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  }
  ctx.restore()
}

function roundRectPoints(x, y, w, h, r, perCorner) {
  const pts = []
  const corners = [
    [x + r, y + r, Math.PI, Math.PI * 1.5],
    [x + w - r, y + r, Math.PI * 1.5, Math.PI * 2],
    [x + w - r, y + h - r, 0, Math.PI * 0.5],
    [x + r, y + h - r, Math.PI * 0.5, Math.PI]
  ]
  for (const [cx, cy, a0, a1] of corners) {
    for (let i = 0; i <= perCorner; i++) {
      const a = a0 + ((a1 - a0) * i) / perCorner
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
    }
  }
  return pts
}

/** 排线阴影：在指定矩形里画斜线，可用 clipPath 限制形状 */
export function hatch(ctx, x, y, w, h, o = {}) {
  const rng = o.rng || makeRng(23)
  const spacing = o.spacing ?? 7
  const angle = o.angle ?? -0.6
  const color = o.color || 'rgba(41,51,49,0.55)'
  ctx.save()
  if (o.clip) {
    ctx.beginPath()
    o.clip(ctx)
    ctx.clip()
  }
  ctx.strokeStyle = color
  ctx.lineWidth = o.width ?? 1.4
  ctx.lineCap = 'round'
  const diag = Math.hypot(w, h)
  const dx = Math.cos(angle)
  const dy = Math.sin(angle)
  const nx = -dy
  const ny = dx
  const steps = Math.ceil((diag * 1.2) / spacing)
  for (let i = -steps; i <= steps * 2; i++) {
    if (o.gaps !== false && rng() < 0.12) continue
    const ox = x + w / 2 + nx * i * spacing
    const oy = y + h / 2 + ny * i * spacing
    const len = diag * (o.len ?? 0.9) * rand(rng, 0.7, 1.05)
    ctx.globalAlpha = rand(rng, 0.5, 1)
    ctx.beginPath()
    ctx.moveTo(ox - dx * len * 0.5, oy - dy * len * 0.5)
    ctx.lineTo(ox + dx * len * 0.5, oy + dy * len * 0.5)
    ctx.stroke()
  }
  ctx.restore()
}

/**
 * 水彩晕染：几层半透明椭圆叠出「颜料在纸里散开」的边缘。
 * 比纯色块多一圈略深的边，远看是湿润的，近看有颗粒。
 */
export function watercolorWash(ctx, x, y, rx, ry, color, rng, o = {}) {
  const layers = o.layers ?? 4
  const alpha = o.alpha ?? 0.16
  ctx.save()
  ctx.fillStyle = color
  for (let i = 0; i < layers; i++) {
    const s = 1 - i * (o.shrink ?? 0.16)
    ctx.globalAlpha = alpha * (1 - i / (layers + 1))
    ctx.beginPath()
    ctx.ellipse(
      x + rand(rng, -rx * 0.08, rx * 0.08),
      y + rand(rng, -ry * 0.08, ry * 0.08),
      rx * s * rand(rng, 0.9, 1.1),
      ry * s * rand(rng, 0.9, 1.1),
      rand(rng, 0, Math.PI),
      0,
      Math.PI * 2
    )
    ctx.fill()
  }
  // 颜料沉积：边缘一圈更深
  ctx.globalAlpha = (o.edgeAlpha ?? 0.12)
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(1, rx * 0.035)
  ctx.beginPath()
  ctx.ellipse(x, y, rx * 1.01, ry * 1.01, 0, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}

/** 墨滴 / 颜料飞溅：不规则核心 + 卫星点 + 可选的下淌墨线 */
export function inkSplat(ctx, x, y, r, o = {}) {
  const rng = o.rng || makeRng(57)
  const color = o.color || PALETTE.ink
  const arms = o.arms ?? 9
  const wobble = o.wobble ?? 0.34
  ctx.save()
  ctx.fillStyle = color
  ctx.globalAlpha = o.alpha ?? 1
  // 核心：每个采样点的半径独立抖动，形成爪状边缘
  ctx.beginPath()
  for (let i = 0; i <= arms * 3; i++) {
    const a = (i / (arms * 3)) * Math.PI * 2
    const spike = i % 3 === 0 ? rand(rng, 1.05, 1 + wobble) : rand(rng, 0.82, 1.02)
    const rr = r * spike
    const px = x + Math.cos(a) * rr
    const py = y + Math.sin(a) * rr
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
  ctx.fill()
  // 卫星墨点
  const drops = o.drops ?? 7
  for (let i = 0; i < drops; i++) {
    const a = rand(rng, 0, Math.PI * 2)
    const d = r * rand(rng, 1.18, o.spread ?? 2.5)
    const dr = r * rand(rng, 0.05, 0.2)
    ctx.beginPath()
    ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d * rand(rng, 0.7, 1.1), dr, 0, Math.PI * 2)
    ctx.fill()
  }
  // 下淌的墨痕
  if (o.drip) {
    const n = o.dripCount ?? 2
    for (let i = 0; i < n; i++) {
      const dx = x + rand(rng, -r * 0.6, r * 0.6)
      const len = r * rand(rng, 0.35, 1.1)
      const w = r * rand(rng, 0.06, 0.16)
      ctx.beginPath()
      ctx.moveTo(dx - w, y)
      ctx.quadraticCurveTo(dx - w * 0.2, y + len * 0.7, dx, y + len)
      ctx.quadraticCurveTo(dx + w * 0.2, y + len * 0.7, dx + w, y)
      ctx.closePath()
      ctx.fill()
      ctx.beginPath()
      ctx.arc(dx, y + len, w * 0.8, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}

/** 墨点颗粒 / 纤维：替代原来的纸张颗粒，更接近湿墨飞白 */
export function paperGrain(ctx, w, h, o = {}) {
  const rng = o.rng || makeRng(31)
  const count = o.count ?? Math.round((w * h) / 420)
  ctx.save()
  for (let i = 0; i < count; i++) {
    const x = rng() * w
    const y = rng() * h
    const r = rand(rng, 0.4, o.max ?? 1.6)
    ctx.globalAlpha = rand(rng, 0.04, 0.16)
    ctx.fillStyle = rng() < 0.64 ? PALETTE.ink : '#ffffff'
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  // 短促的笔触 / 纤维
  for (let i = 0; i < count / 26; i++) {
    const x = rng() * w
    const y = rng() * h
    ctx.globalAlpha = rand(rng, 0.04, 0.11)
    ctx.strokeStyle = rng() < 0.7 ? PALETTE.ink : '#ffffff'
    ctx.lineWidth = rand(rng, 0.5, 1.1)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + rand(rng, -14, 14), y + rand(rng, -4, 4))
    ctx.stroke()
  }
  ctx.restore()
}

/** 手写感文字（不外链字体，使用本机字体回退） */
export function handText(ctx, text, x, y, o = {}) {
  const rng = o.rng || makeRng(41)
  ctx.save()
  ctx.font = o.font || displayFont(34)
  ctx.textAlign = o.align || 'center'
  ctx.textBaseline = o.baseline || 'middle'
  if (o.rotate) {
    ctx.translate(x, y)
    ctx.rotate(o.rotate)
    ctx.translate(-x, -y)
  }
  // 硬投影：粗体字下方一条实色偏移，和 INKWAVE 的 display type 同一路数
  if (o.shadow !== false) {
    ctx.globalAlpha = o.shadowAlpha ?? 0.55
    ctx.fillStyle = o.shadowColor || PALETTE.ink
    ctx.fillText(text, x, y + (o.shadowOffset ?? 4))
    ctx.globalAlpha = 1
  }
  if (o.outline !== false) {
    ctx.lineWidth = o.outlineWidth ?? 8
    ctx.strokeStyle = o.outlineColor || PALETTE.ink
    ctx.lineJoin = 'round'
    ctx.strokeText(text, x + rand(rng, -0.6, 0.6), y + rand(rng, -0.6, 0.6))
  }
  ctx.fillStyle = o.color || PALETTE.warmWhite
  ctx.fillText(text, x, y)
  ctx.restore()
}

export function makeCanvas(w, h) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return canvas
}
