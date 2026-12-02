// 纸上交锋 · PAPER STRIKE —— 波间「印章」升级（纯逻辑，可在 Node 里验证）
// 印章只改行为/手感相关的参数，不做 +5% 伤害这种看不见的数值膨胀。

export const STAMP_POOL = [
  {
    id: 'redpen',
    name: '红笔批注',
    tag: '爆头',
    glyph: '批',
    desc: '爆头伤害 ×1.5',
    color: 'hot',
    effect: { headshotMult: 1.5 }
  },
  {
    id: 'inkslow',
    name: '墨迹',
    tag: '控制',
    glyph: '墨',
    desc: '命中减速敌人 25%，持续 1.5 秒',
    color: 'aqua',
    effect: { slowOnHit: { factor: 0.75, duration: 1.5 } }
  },
  {
    id: 'tape',
    name: '双面胶',
    tag: '生存',
    glyph: '黏',
    desc: '最大生命 +25，并立即回复 25',
    color: 'pink',
    effect: { maxHealthBonus: 25 }
  },
  {
    id: 'sketch',
    name: '速写',
    tag: '机动',
    glyph: '速',
    desc: '移动速度 +12%',
    color: 'blue',
    effect: { moveSpeedMult: 1.12 }
  },
  {
    id: 'fasthands',
    name: '快拆',
    tag: '换弹',
    glyph: '拆',
    desc: '换弹时间 -30%',
    color: 'yellow',
    effect: { reloadMult: 0.7 }
  },
  {
    id: 'mag',
    name: '弹匣扩容',
    tag: '火力',
    glyph: '弹',
    desc: '弹匣容量 +50%，并立即补满',
    color: 'hot',
    effect: { magMult: 1.5 }
  },
  {
    id: 'lifesteal',
    name: '吸血',
    tag: '续航',
    glyph: '吸',
    desc: '爆头命中回复 5 生命',
    color: 'pink',
    effect: { headshotHeal: 5 }
  },
  {
    id: 'burst',
    name: '回响',
    tag: '清场',
    glyph: '响',
    desc: '击杀引发墨爆：3 米内 50 伤害',
    color: 'aqua',
    effect: { killBurst: { damage: 50, radius: 3 } }
  },
  {
    id: 'engineer',
    name: '工兵',
    tag: '投掷',
    glyph: '工',
    desc: '墨水瓶 +1 格，充能速度 +25%',
    color: 'aqua',
    effect: { grenadeMaxBonus: 1, grenadeRechargeMult: 0.75 }
  },
  {
    id: 'pierce',
    name: '破甲',
    tag: '反盾',
    glyph: '破',
    desc: '纸板盾不再完全格挡：身体伤害保留 50%',
    color: 'hot',
    effect: { shieldPierce: 0.5 }
  },
  {
    id: 'rapid',
    name: '连发',
    tag: '射速',
    glyph: '连',
    desc: '射速 +15%',
    color: 'yellow',
    effect: { fireRateMult: 1.15 }
  },
  {
    id: 'grit',
    name: '坚韧',
    tag: '减伤',
    glyph: '韧',
    desc: '受到的伤害 -15%',
    color: 'blue',
    effect: { damageTakenMult: 0.85 }
  }
]

export function defaultModifiers() {
  return {
    headshotMult: 1,
    slowOnHit: null,
    maxHealthBonus: 0,
    moveSpeedMult: 1,
    reloadMult: 1,
    magMult: 1,
    headshotHeal: 0,
    killBurst: null,
    fireRateMult: 1,
    shieldPierce: 0,
    damageTakenMult: 1,
    grenadeMaxBonus: 0,
    grenadeRechargeMult: 1,
    grenadeDamageMult: 1,
    grenadeRadiusMult: 1
  }
}

export function createUpgradeState() {
  return {
    owned: [],
    mods: defaultModifiers()
  }
}

export function stampById(id) {
  return STAMP_POOL.find((s) => s.id === id) || null
}

/** 在剩余的印章里抽 count 张，不重复，不抽已经拿过的 */
export function rollStamps(state, count = 3, rng = Math.random) {
  const available = STAMP_POOL.filter((s) => !state.owned.includes(s.id))
  const pool = available.slice()
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = pool[i]
    pool[i] = pool[j]
    pool[j] = tmp
  }
  return pool.slice(0, Math.min(count, pool.length))
}

/** 把一枚印章的效果叠进修正值。导出是为了单测，正常走 takeStamp */
export function applyEffect(mods, effect = {}) {
  if (effect.headshotMult) mods.headshotMult *= effect.headshotMult
  if (effect.maxHealthBonus) mods.maxHealthBonus += effect.maxHealthBonus
  if (effect.moveSpeedMult) mods.moveSpeedMult *= effect.moveSpeedMult
  if (effect.reloadMult) mods.reloadMult *= effect.reloadMult
  if (effect.magMult) mods.magMult *= effect.magMult
  if (effect.headshotHeal) mods.headshotHeal += effect.headshotHeal
  if (effect.fireRateMult) mods.fireRateMult *= effect.fireRateMult
  if (effect.shieldPierce) mods.shieldPierce = Math.max(mods.shieldPierce, effect.shieldPierce)
  if (effect.damageTakenMult) mods.damageTakenMult *= effect.damageTakenMult
  if (effect.grenadeMaxBonus) mods.grenadeMaxBonus += effect.grenadeMaxBonus
  if (effect.grenadeRechargeMult) mods.grenadeRechargeMult *= effect.grenadeRechargeMult
  if (effect.grenadeDamageMult) mods.grenadeDamageMult *= effect.grenadeDamageMult
  if (effect.grenadeRadiusMult) mods.grenadeRadiusMult *= effect.grenadeRadiusMult
  if (effect.slowOnHit) mods.slowOnHit = { ...effect.slowOnHit }
  if (effect.killBurst) mods.killBurst = { ...effect.killBurst }
  return mods
}

/** 拿走一枚印章。重复/未知 id 返回 null，且不改变状态。 */
export function takeStamp(state, id) {
  if (!id || state.owned.includes(id)) return null
  const stamp = stampById(id)
  if (!stamp) return null
  state.owned.push(id)
  applyEffect(state.mods, stamp.effect)
  return stamp
}
