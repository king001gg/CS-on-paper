// 纸上交锋 · PAPER STRIKE —— 连杀、得分与评级（纯逻辑，可在 Node 里验证）
// 这里不碰 DOM / Three.js：结算页与 HUD 只负责把状态画出来。

export const COMBO_WINDOW = 3
export const MAX_COMBO = 5
export const COMBO_STEP = 0.25
export const KILL_BASE = 100
export const HEADSHOT_BONUS = 50
export const WAVE_CLEAR_BASE = 200

/** 原型越难处理，击杀的基础分越高 */
export const TYPE_BONUS = {
  grunt: 0,
  rusher: 20,
  marksman: 40,
  shield: 30,
  splitter: 25,
  splitter_mini: 10,
  boss: 500
}

/**
 * 评级的临时阈值。6 波 31 名敌人 + Boss 的一局，正常通关大约 8000–11000；
 * 先给一组能用的值，等真实试玩数据出来再调，不在这里做复杂公式。
 */
export const RANK_THRESHOLDS = [
  { rank: 'S', min: 9000 },
  { rank: 'A', min: 7500 },
  { rank: 'B', min: 5500 },
  { rank: 'C', min: 0 }
]

export function createScoreState() {
  return {
    score: 0,
    combo: 0,
    comboTimer: 0,
    bestCombo: 0,
    kills: 0,
    headshots: 0
  }
}

/** 推进连杀窗口。窗口归零后连击清空，下一次击杀从 ×1 重新开始。 */
export function updateScore(state, dt) {
  if (dt <= 0) return state
  if (state.comboTimer > 0) {
    state.comboTimer = Math.max(0, state.comboTimer - dt)
    if (state.comboTimer === 0) state.combo = 0
  }
  return state
}

/**
 * 记一次击杀。part 为 'head' 时加爆头分，enemyType 决定威胁加成。
 * 返回 { gained, combo, multiplier }，调用方可以拿它做飘字。
 */
export function registerKill(state, { part = 'body', enemyType = 'grunt' } = {}) {
  const nextCombo = state.combo > 0 ? state.combo + 1 : 1
  state.combo = Math.min(MAX_COMBO, nextCombo)
  state.comboTimer = COMBO_WINDOW
  state.bestCombo = Math.max(state.bestCombo, state.combo)

  const multiplier = 1 + (state.combo - 1) * COMBO_STEP
  const base = KILL_BASE +
    (part === 'head' ? HEADSHOT_BONUS : 0) +
    (TYPE_BONUS[enemyType] || 0)
  const gained = Math.round(base * multiplier)

  state.score += gained
  state.kills += 1
  if (part === 'head') state.headshots += 1
  return { gained, combo: state.combo, multiplier }
}

/** 每清空一波的固定奖励。wave 从 1 开始，越深的波次给得越多。 */
export function registerWaveClear(state, wave) {
  const gained = WAVE_CLEAR_BASE * Math.max(1, wave)
  state.score += gained
  return gained
}

export function rankFor(score) {
  for (const entry of RANK_THRESHOLDS) {
    if (score >= entry.min) return entry.rank
  }
  return 'C'
}
