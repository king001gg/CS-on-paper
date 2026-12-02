// 纸上交锋 · PAPER STRIKE —— 武器状态机（纯逻辑，可独立验证）
// 这里不触碰 DOM / Three.js，便于用 Node 做确定性测试。

export const WEAPONS = {
  smg: {
    id: 'smg',
    name: '蜂鸟 · 冲锋枪',
    shortName: '蜂鸟',
    auto: true,
    fireInterval: 0.1,
    magSize: 30,
    bodyDamage: 20,
    headDamage: 40,
    reloadTime: 1.5,
    spreadHip: 0.022,
    spreadAds: 0.006,
    adsFovScale: 0.88,
    adsZoom: 1.15,
    switchTime: 0.35
  },
  sniper: {
    id: 'sniper',
    name: '长鸣 · 狙击枪',
    shortName: '长鸣',
    auto: false,
    fireInterval: 1.2,
    magSize: 5,
    bodyDamage: 100,
    headDamage: 200,
    reloadTime: 2.2,
    spreadHip: 0.032,
    spreadAds: 0.00035,
    adsFovScale: 0.25,
    adsZoom: 4,
    switchTime: 0.5
  },
  knife: {
    id: 'knife',
    name: '折锋 · 纸刃',
    shortName: '折锋',
    melee: true,
    auto: true,
    fireInterval: 0.55,
    range: 2.2,
    magSize: 0,
    bodyDamage: 55,
    headDamage: 90,
    reloadTime: 0,
    spreadHip: 0,
    spreadAds: 0,
    adsFovScale: 1,
    adsZoom: 1,
    switchTime: 0.28
  }
}

export const WEAPON_ORDER = ['smg', 'sniper', 'knife']

export const MOVE_SPREAD_MULTIPLIER = 1.35

function freshWeapon(id) {
  return {
    id,
    ammo: WEAPONS[id].magSize,
    cooldown: 0,
    reloadRemaining: 0,
    reloadTotal: 0,
    shotsFired: 0
  }
}

export function createWeaponState(current = 'smg') {
  return {
    current,
    weapons: Object.fromEntries(WEAPON_ORDER.map((id) => [id, freshWeapon(id)])),
    switchTimer: 0,
    justReloaded: null,
    emptyClick: false,
    // 波间印章的武器修正值。loadout 会把 upgrades.mods 的引用挂在这里，
    // 缺省 null 时所有函数保持原来的固定数值。
    mods: null
  }
}

/** 当前弹匣容量（基础值 × 弹匣扩容印章） */
export function magSizeOf(state, id = state.current) {
  const def = WEAPONS[id]
  if (!def || def.melee) return 0
  const mult = state && state.mods && state.mods.magMult ? state.mods.magMult : 1
  return Math.max(1, Math.round(def.magSize * mult))
}

export function resetWeaponState(state, current = 'smg') {
  state.current = current
  for (const id of WEAPON_ORDER) state.weapons[id] = freshWeapon(id)
  state.switchTimer = 0
  state.justReloaded = null
  state.emptyClick = false
  return state
}

export function currentWeapon(state) {
  return state.weapons[state.current]
}

export function isReloading(state, id = state.current) {
  return state.weapons[id].reloadRemaining > 0
}

/** 纸刃右键不举镜，也不触发瞄准减速。 */
export function canAim(state) {
  return !WEAPONS[state.current].melee && !isReloading(state)
}

export function reloadProgress(state, id = state.current) {
  const w = state.weapons[id]
  if (w.reloadTotal <= 0) return 0
  return 1 - Math.max(0, w.reloadRemaining) / w.reloadTotal
}

/** 推进冷却与换弹。暂停时不调用本函数，恢复后不会补发子弹。 */
export function updateWeaponState(state, dt) {
  state.justReloaded = null
  state.emptyClick = false
  if (dt <= 0) return state
  for (const id of WEAPON_ORDER) {
    const w = state.weapons[id]
    if (w.cooldown > 0) w.cooldown = Math.max(0, w.cooldown - dt)
    if (w.reloadRemaining > 0) {
      w.reloadRemaining -= dt
      if (w.reloadRemaining <= 0) {
        w.reloadRemaining = 0
        w.reloadTotal = 0
        w.ammo = magSizeOf(state, id)
        state.justReloaded = id
      }
    }
  }
  if (state.switchTimer > 0) state.switchTimer = Math.max(0, state.switchTimer - dt)
  return state
}

export function startReload(state, id = state.current, { force = false } = {}) {
  const w = state.weapons[id]
  const def = WEAPONS[id]
  if (def.melee) return false
  if (w.reloadRemaining > 0) return false           // 重复按 R 不重置进度
  if (w.ammo >= magSizeOf(state, id)) return false   // 满弹匣不需要换弹
  if (state.switchTimer > 0 && !force) return false // 切枪动画期间不接受
  const mult = state.mods && state.mods.reloadMult ? state.mods.reloadMult : 1
  w.reloadTotal = def.reloadTime * mult
  w.reloadRemaining = w.reloadTotal
  return true
}

export function cancelReload(state, id) {
  const w = state.weapons[id]
  if (w.reloadRemaining > 0) {
    w.reloadRemaining = 0
    w.reloadTotal = 0
    return true
  }
  return false
}

/** 切枪：取消换弹（保留原有弹量），冷却与弹匣各自独立 */
export function switchWeapon(state, id, { force = false } = {}) {
  if (!WEAPONS[id]) return false
  if (id === state.current && !force) return false
  if (state.switchTimer > 0) return false
  cancelReload(state, state.current)
  state.current = id
  state.switchTimer = WEAPONS[id].switchTime
  return true
}

export function cycleWeapon(state, dir = 1) {
  const idx = WEAPON_ORDER.indexOf(state.current)
  const next = WEAPON_ORDER[(idx + (dir > 0 ? 1 : WEAPON_ORDER.length - 1)) % WEAPON_ORDER.length]
  return switchWeapon(state, next)
}

/**
 * 尝试射击。
 * input: { pressed, held } —— pressed 表示本帧刚按下，held 表示持续按住。
 * 返回 { fired, reason }
 */
export function tryFire(state, input = {}) {
  const id = state.current
  const w = state.weapons[id]
  const def = WEAPONS[id]
  if (state.switchTimer > 0) return { fired: false, reason: 'switching' }
  if (w.reloadRemaining > 0) return { fired: false, reason: 'reloading' }
  if (!def.auto && !input.pressed) return { fired: false, reason: 'semi' }
  if (def.auto && !input.pressed && !input.held) return { fired: false, reason: 'idle' }
  if (w.cooldown > 0) return { fired: false, reason: 'cooldown' }
  if (!def.melee && w.ammo <= 0) {
    state.emptyClick = true
    startReload(state, id, { force: true })
    return { fired: false, reason: 'empty' }
  }
  if (!def.melee) w.ammo -= 1
  const fireRate = state.mods && state.mods.fireRateMult ? state.mods.fireRateMult : 1
  w.cooldown = def.fireInterval / fireRate
  w.shotsFired += 1
  // 弹匣打空立即自动换弹
  if (!def.melee && w.ammo === 0) startReload(state, id, { force: true })
  return { fired: true, weapon: id, ammo: w.ammo }
}

export function spreadFor(state, { ads = false, moving = false } = {}) {
  const def = WEAPONS[state.current]
  const base = ads ? def.spreadAds : def.spreadHip
  return moving ? base * MOVE_SPREAD_MULTIPLIER : base
}

/**
 * 单发伤害。mods 来自波间印章（upgrades.mods），缺省时保持原数值 ——
 * 这样旧调用方和全部既有测试都不需要改。
 */
export function damageFor(id, part, mods = null) {
  const def = WEAPONS[id]
  if (!def) return 0
  const base = part === 'head' ? def.headDamage : def.bodyDamage
  if (part === 'head' && mods && mods.headshotMult) return base * mods.headshotMult
  return base
}

/** 4 倍镜的投影放大：scopeFov = 2 * atan(tan(baseFov / 2) / zoom) */
export function scopeFov(baseFovDeg, zoom) {
  const base = (baseFovDeg * Math.PI) / 180
  return (2 * Math.atan(Math.tan(base / 2) / zoom) * 180) / Math.PI
}

export function adsFov(state, baseFovDeg) {
  const def = WEAPONS[state.current]
  if (def.adsZoom >= 2) return scopeFov(baseFovDeg, def.adsZoom)
  return baseFovDeg * def.adsFovScale
}

/**
 * 开镜灵敏度缩放：monitor-distance 匹配，让准星在屏幕上的移动距离与不开镜时一致。
 * 对走 scopeFov 的武器恒等于 1 / adsZoom（scopeFov 正是本式 tan 反算的）；
 * 对走线性 fov 的武器则贴合它自己的缩放。
 */
export function adsSensitivityScale(state, baseFovDeg) {
  const base = (baseFovDeg * Math.PI) / 180
  const ads = (adsFov(state, baseFovDeg) * Math.PI) / 180
  return Math.tan(ads / 2) / Math.tan(base / 2)
}
