// 本地设置与个人成绩。存储被禁用、内容损坏或版本不同，都不会阻止游戏启动。
import { rankFor } from './score.js'

export const PROFILE_KEY = 'paper-strike.profile.v1'
export const DEFAULT_SETTINGS = Object.freeze({ sensitivity: 1, volume: 0.55, quality: 'balanced', muted: false })
const freshRecords = () => ({ runs: 0, clears: 0, bestScore: 0, bestWave: 0, bestTime: null })
const bounded = (value, fallback, lo, hi) => typeof value === 'number' && Number.isFinite(value)
  ? Math.max(lo, Math.min(hi, value)) : fallback

function normalizeSettings(raw = {}) {
  return {
    sensitivity: bounded(raw?.sensitivity, 1, 0.25, 3),
    volume: bounded(raw?.volume, 0.55, 0, 1),
    quality: ['low', 'balanced', 'high'].includes(raw?.quality) ? raw.quality : 'balanced',
    muted: typeof raw?.muted === 'boolean' ? raw.muted : false
  }
}

function normalizeRecords(raw = {}) {
  const runs = Math.floor(bounded(raw?.runs, 0, 0, 1e7))
  return {
    runs, clears: Math.floor(bounded(raw?.clears, 0, 0, runs)),
    bestScore: Math.floor(bounded(raw?.bestScore, 0, 0, 1e8)),
    bestWave: Math.floor(bounded(raw?.bestWave, 0, 0, 6)),
    bestTime: raw?.bestTime === null ? null : bounded(raw?.bestTime, null, 0, 86400)
  }
}

function browserStorage() {
  try { return globalThis.localStorage || null } catch { return null }
}

export function createProfileStore(storage = browserStorage()) {
  let settings = { ...DEFAULT_SETTINGS }
  let records = freshRecords()
  try {
    const saved = JSON.parse(storage?.getItem(PROFILE_KEY) || 'null')
    if (saved?.version === 1) {
      settings = normalizeSettings(saved.settings)
      records = normalizeRecords(saved.records)
    }
  } catch { /* 损坏内容回退默认值。 */ }
  function save() {
    try { storage?.setItem(PROFILE_KEY, JSON.stringify({ version: 1, settings, records })) } catch { /* 隐私模式与配额不足时仅保存在内存。 */ }
  }
  return {
    get settings() { return { ...settings } },
    get records() { return { ...records, rank: records.bestScore ? rankFor(records.bestScore) : '—' } },
    updateSettings(patch) {
      settings = normalizeSettings({ ...settings, ...patch })
      save()
      return { ...settings }
    },
    recordRun({ win = false, score = 0, wave = 0, seconds = 0 } = {}) {
      records.runs++
      if (win === true) {
        records.clears++
        const time = bounded(seconds, 0, 0, 86400)
        if (records.bestTime === null || time < records.bestTime) records.bestTime = time
      }
      records.bestScore = Math.max(records.bestScore, Math.floor(bounded(score, 0, 0, 1e8)))
      records.bestWave = Math.max(records.bestWave, Math.floor(bounded(wave, 0, 0, 6)))
      save()
      return this.records
    }
  }
}
