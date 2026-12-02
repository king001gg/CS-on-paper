// 纸上交锋 · PAPER STRIKE —— 界面控制
import { PALETTE } from './sketch.js'
import { stampById } from './upgrades.js'

export class UI {
  constructor() {
    const $ = (id) => document.getElementById(id)
    this.el = {
      menu: $('menu'),
      hud: $('hud'),
      pause: $('pause'),
      result: $('result'),
      net: $('net'),
      settings: $('settings'),
      webglError: $('webgl-error'),
      webglErrorText: $('webgl-error-text'),
      lockHint: $('lock-hint'),
      lockToast: $('lock-toast'),
      start: $('btn-start'),
      resume: $('btn-resume'),
      restart: $('btn-restart'),
      toMenu: $('btn-tomenu'),
      again: $('btn-again'),
      resultMenu: $('btn-result-menu'),
      pauseBtn: $('btn-pause'),
      muteBtn: $('btn-mute'),
      muteMenu: $('btn-mute-menu'),
      enemiesLeft: $('enemies-left'),
      pips: $('progress-pips'),
      missionName: document.querySelector('#hud .mission-name'),
      missionCount: document.querySelector('#hud .mission-count'),
      opponentLine: $('opponent-line'),
      opponentName: $('opponent-name'),
      opponentHp: $('opponent-hp'),
      netBack: $('btn-net-back'),
      timer: $('hud-timer'),
      status: $('hud-status'),
      hpNumber: $('hp-number'),
      hpFill: $('hp-fill'),
      ammoMag: $('ammo-mag'),
      ammo: document.querySelector('.hud-bottomright .ammo'),
      meleeInfo: $('melee-info'),
      weaponName: $('weapon-name'),
      reloadFill: $('reload-fill'),
      reloadBar: document.querySelector('.hud-bottomright .reload-bar'),
      reloadText: $('reload-text'),
      crosshair: $('crosshair'),
      hitMarker: $('hit-marker'),
      headshot: $('headshot-flag'),
      scope: $('scope'),
      damage: $('damage-vignette'),
      comic: $('comic-layer'),
      toastLayer: $('toast-layer'),
      compatHint: $('compat-hint'),
      resultTitle: $('result-title'),
      resultSub: $('result-sub'),
      resultKills: $('result-kills'),
      resultTime: $('result-time'),
      resultAcc: $('result-acc'),
      resultShots: $('result-shots'),
      intermission: $('intermission'),
      intermissionTitle: $('intermission-title'),
      intermissionSub: $('intermission-sub'),
      intermissionHp: $('intermission-hp'),
      intermissionScore: $('intermission-score'),
      intermissionHeal: $('intermission-heal'),
      stampCards: $('stamp-cards'),
      stampRow: $('stamp-row'),
      score: $('hud-score'),
      combo: $('combo-chip'),
      comboText: $('combo-text'),
      comboFill: $('combo-fill'),
      waveBanner: $('wave-banner'),
      bossBar: $('boss-bar'),
      bossName: $('boss-name'),
      bossPhase: $('boss-phase'),
      bossFill: $('boss-fill'),
      grenadeCount: $('grenade-count'),
      grenadeMax: $('grenade-max'),
      grenadeFill: $('grenade-fill'),
      resultWave: $('result-wave'),
      resultScore: $('result-score'),
      resultRank: $('result-rank'),
      resultCombo: $('result-combo'),
      runOnly: Array.from(document.querySelectorAll('.run-only')),
      soloHud: Array.from(document.querySelectorAll('.solo-hud')),
      loadoutCards: Array.from(document.querySelectorAll('.loadout-card'))
    }
    this.last = {}
    this.hitTimer = 0
    this.headTimer = 0
    this.damageTimer = 0
    this.waveBannerTimer = null
    this.handlers = null
    this.buildPips(8)
  }

  buildPips(count) {
    this.el.pips.innerHTML = ''
    this.pips = []
    for (let i = 0; i < count; i++) {
      const d = document.createElement('span')
      d.className = 'pip'
      this.el.pips.appendChild(d)
      this.pips.push(d)
    }
    this.last.pips = null
  }

  setPips(deadCount) {
    if (this.last.pips === deadCount) return
    this.last.pips = deadCount
    this.pips.forEach((p, i) => p.classList.toggle('is-dead', i < deadCount))
  }

  showScreen(name) {
    this.el.menu.classList.toggle('hidden', name !== 'menu')
    this.el.hud.classList.toggle('hidden', name !== 'hud')
    this.el.pause.classList.toggle('hidden', name !== 'pause')
    this.el.result.classList.toggle('hidden', name !== 'result')
    this.el.net.classList.toggle('hidden', name !== 'net')
    this.el.settings?.classList.toggle('hidden', name !== 'settings')
    if (this.el.intermission) this.el.intermission.classList.toggle('hidden', name !== 'intermission')
    this.el.webglError.classList.toggle('hidden', name !== 'error')
  }

  /**
   * 切换 HUD 的任务栏形态。
   * SOLO 显示「剩几名敌人 + 进度格」，DUEL 这些没有意义（场地是空的），
   * 换成右上角的对手血条 —— 不去动 HUD 的四角布局，加第五个角必然要在小窗口重排。
   */
  setMode(mode) {
    if (this.last.mode === mode) return
    this.last.mode = mode
    // 模式切换会覆盖任务栏，墨浪生存的缓存必须一起失效，下一帧才能重新写上
    this.last.runName = null
    this.last.runRemaining = null
    const duel = mode === 'duel'
    for (const el of this.el.soloHud) el.classList.toggle('hidden', duel)
    if (this.el.missionName) this.el.missionName.textContent = duel ? '决斗 · 日光街区' : '任务 · 日光街区'
    if (this.el.missionCount) this.el.missionCount.classList.toggle('hidden', duel)
    this.el.pips.classList.toggle('hidden', duel)
    if (!duel) this.setOpponent(null)
  }

  /** 对手状态。传 null 隐藏；对手倒下时仍然显示，只是把血量换成「已击倒」 */
  setOpponent(info) {
    if (!info) {
      if (this.last.opponent === null) return
      this.last.opponent = null
      this.el.opponentLine.classList.add('hidden')
      return
    }
    const key = info.id + '/' + info.hp + '/' + info.alive
    if (this.last.opponent === key) return
    this.last.opponent = key
    this.el.opponentLine.classList.remove('hidden')
    if (this.el.opponentName) this.el.opponentName.textContent = info.name
    this.el.opponentHp.textContent = info.alive ? String(Math.max(0, Math.round(info.hp))) : '已击倒'
    this.el.opponentHp.classList.toggle('is-down', !info.alive)
  }

  showWebglError(text) {
    if (text) this.el.webglErrorText.innerHTML = text
    this.showScreen('error')
  }

  setHealth(hp, maxHp = 100) {
    hp = Math.max(0, Math.round(hp))
    const key = hp + '/' + maxHp
    if (this.last.hp === key) return
    this.last.hp = key
    this.el.hpNumber.textContent = String(hp)
    this.el.hpFill.style.width = Math.max(0, Math.min(100, hp / Math.max(1, maxHp) * 100)) + '%'
    this.el.hpNumber.style.color = hp <= 30 ? PALETTE.danger : ''
  }

  setAmmo(mag, magSize) {
    const key = mag + '/' + magSize
    if (this.last.ammo === key) return
    this.last.ammo = key
    this.el.ammoMag.textContent = String(mag)
    this.el.ammoMag.style.color = mag === 0 ? PALETTE.danger : mag <= Math.max(1, Math.floor(magSize * 0.25)) ? PALETTE.yellow : ''
  }

  setWeaponName(name, melee = false) {
    const key = name + '/' + melee
    if (this.last.weapon === key) return
    this.last.weapon = key
    this.el.weaponName.textContent = name
    this.el.ammo.classList.toggle('hidden', melee)
    this.el.meleeInfo.classList.toggle('hidden', !melee)
    this.el.reloadBar.classList.toggle('is-melee', melee)
    this.el.crosshair.classList.toggle('is-melee', melee)
    if (melee) {
      this.el.reloadBar.title = '挥砍恢复'
    } else {
      this.el.reloadBar.removeAttribute('title')
    }
  }

  setEnemies(left, total = 8) {
    const key = left + '/' + total
    if (this.last.enemies === key) return
    this.last.enemies = key
    this.el.enemiesLeft.textContent = String(left)
    this.setPips(total - left)
  }

  /**
   * 墨浪生存的左上角：波次 + 当前波剩余。
   * 进度格改成「波」而不是「敌人」——一波里还剩多少已经在数字里了。
   */
  setRunWave(wave, totalWaves, remaining) {
    const name = `墨浪生存 · 第 ${wave} / ${totalWaves} 波`
    if (this.last.runName !== name) {
      this.last.runName = name
      if (this.el.missionName) this.el.missionName.textContent = name
    }
    if (this.last.waveTotal !== totalWaves) {
      this.last.waveTotal = totalWaves
      this.buildPips(totalWaves)
    }
    this.setPips(Math.max(0, wave - 1))
    const key = String(remaining)
    if (this.last.runRemaining !== key) {
      this.last.runRemaining = key
      if (this.el.enemiesLeft) this.el.enemiesLeft.textContent = key
    }
  }

  setScore(value) {
    const v = Math.max(0, Math.round(value || 0))
    if (this.last.score === v) return
    this.last.score = v
    if (this.el.score) this.el.score.textContent = String(v)
  }

  /**
   * 连杀条。combo < 2 时隐藏 —— 单杀不需要额外的视觉噪音。
   * ratio 是连杀窗口剩余比例，画成一条会缩短的墨线。
   */
  setCombo(combo, ratio = 0) {
    if (!this.el.combo) return
    const on = combo >= 2
    this.el.combo.classList.toggle('hidden', !on)
    if (!on) {
      this.last.combo = 0
      return
    }
    if (this.last.combo !== combo) {
      this.last.combo = combo
      this.el.comboText.textContent = '×' + combo
      this.el.combo.classList.remove('pulse')
      void this.el.combo.offsetWidth
      this.el.combo.classList.add('pulse')
    }
    if (this.el.comboFill) {
      const pct = Math.max(0, Math.min(1, ratio)) * 100
      this.el.comboFill.style.width = pct.toFixed(1) + '%'
    }
  }

  /** 已获得印章的小图标，放在任务栏下方，提醒玩家这局走的是什么流派 */
  setStamps(owned = []) {
    if (!this.el.stampRow) return
    const key = owned.join(',')
    if (this.last.stamps === key) return
    this.last.stamps = key
    this.el.stampRow.innerHTML = ''
    for (const id of owned) {
      const stamp = stampById(id)
      if (!stamp) continue
      const chip = document.createElement('span')
      chip.className = 'stamp-chip stamp-' + (stamp.color || 'hot')
      chip.textContent = stamp.glyph || '印'
      chip.title = stamp.name + '：' + stamp.desc
      this.el.stampRow.appendChild(chip)
    }
    this.el.stampRow.classList.toggle('hidden', owned.length === 0)
  }

  /** Boss 血条：只在场上存在 Boss 时出现，阶段/暴走用文字和颜色区分 */
  setBoss(info) {
    if (!this.el.bossBar) return
    if (!info) {
      this.el.bossBar.classList.add('hidden')
      this.last.boss = null
      return
    }
    this.el.bossBar.classList.remove('hidden')
    const key = info.hp + '/' + info.maxHp + '/' + info.phase + '/' + info.rage
    if (this.last.boss === key) return
    this.last.boss = key
    if (this.el.bossName) this.el.bossName.textContent = info.name || '墨水瓶大王'
    if (this.el.bossFill) {
      const pct = Math.max(0, Math.min(1, info.hp / info.maxHp)) * 100
      this.el.bossFill.style.width = pct.toFixed(1) + '%'
    }
    if (this.el.bossPhase) {
      this.el.bossPhase.textContent = info.rage
        ? '暴走'
        : info.phase > 0 ? '第 ' + (info.phase + 1) + ' 阶段' : '第一阶段'
    }
    this.el.bossBar.classList.toggle('is-rage', !!info.rage)
  }

  /** 墨水瓶：剩余格数 + 当前格充能进度 */
  setGrenades(count, max, ratio = 1) {
    if (!this.el.grenadeCount) return
    const key = count + '/' + max
    if (this.last.grenades !== key) {
      this.last.grenades = key
      this.el.grenadeCount.textContent = String(count)
      if (this.el.grenadeMax) this.el.grenadeMax.textContent = '/' + max
    }
    if (this.el.grenadeFill) {
      const pct = Math.max(0, Math.min(1, ratio)) * 100
      this.el.grenadeFill.style.width = pct.toFixed(0) + '%'
    }
  }

  showWaveBanner(text) {
    if (!this.el.waveBanner) return
    this.el.waveBanner.textContent = text
    this.el.waveBanner.classList.remove('hidden')
    this.el.waveBanner.classList.remove('show')
    void this.el.waveBanner.offsetWidth
    this.el.waveBanner.classList.add('show')
    clearTimeout(this.waveBannerTimer)
    this.waveBannerTimer = setTimeout(() => {
      this.el.waveBanner.classList.add('hidden')
      this.el.waveBanner.classList.remove('show')
    }, 2200)
  }

  showIntermission({ wave, nextWave, cards = [], health = 0, maxHealth = 100, healed = 0, score = 0, stamps = [] }) {
    if (!this.el.intermission) return
    if (this.el.intermissionTitle) this.el.intermissionTitle.textContent = `第 ${wave} 波完成`
    if (this.el.intermissionSub) {
      this.el.intermissionSub.textContent = `选一枚印章，继续第 ${nextWave} 波。已持有 ${stamps.length} 枚。`
    }
    if (this.el.intermissionHp) {
      this.el.intermissionHp.textContent = `${Math.round(health)} / ${Math.round(maxHealth)}`
    }
    if (this.el.intermissionScore) this.el.intermissionScore.textContent = String(Math.round(score))
    if (this.el.intermissionHeal) {
      this.el.intermissionHeal.textContent = healed > 0 ? `生命 +${Math.round(healed)}` : '生命已满'
    }

    if (this.el.stampCards) {
      this.el.stampCards.innerHTML = ''
      cards.forEach((stamp, i) => {
        const btn = document.createElement('button')
        btn.className = 'stamp-card stamp-' + (stamp.color || 'hot')
        btn.dataset.stamp = stamp.id
        btn.innerHTML = `
          <span class="stamp-key">${i + 1}</span>
          <span class="stamp-glyph">${stamp.glyph || '印'}</span>
          <span class="stamp-tag">${stamp.tag || '印章'}</span>
          <span class="stamp-name">${stamp.name}</span>
          <span class="stamp-desc">${stamp.desc}</span>
        `
        this.el.stampCards.appendChild(btn)
      })
    }
    this.showScreen('intermission')
  }

  hideIntermission() {
    if (this.el.intermission) this.el.intermission.classList.add('hidden')
  }

  setTimer(seconds) {
    const s = Math.max(0, Math.floor(seconds))
    const text = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0')
    if (this.last.timer === text) return
    this.last.timer = text
    this.el.timer.textContent = text
  }

  setStatus(text) {
    if (this.last.status === text) return
    this.last.status = text
    this.el.status.textContent = text
  }

  setReload(progress, active, label) {
    const w = Math.round(Math.max(0, Math.min(1, progress)) * 100)
    if (this.last.reload !== w) {
      this.last.reload = w
      this.el.reloadFill.style.width = w + '%'
    }
    if (this.last.reloadActive !== active) {
      this.last.reloadActive = active
      this.el.reloadText.classList.toggle('hidden', !active)
    }
    if (active && label && this.last.reloadLabel !== label) {
      this.last.reloadLabel = label
      this.el.reloadText.textContent = label
    }
  }

  setScope(on, reflex = false) {
    if (this.last.scope === on && this.last.reflex === reflex) return
    this.last.scope = on
    this.last.reflex = reflex
    this.el.scope.classList.toggle('hidden', !on)
    this.el.crosshair.classList.toggle('hidden', on)
    this.el.crosshair.classList.toggle('is-reflex', reflex && !on)
  }

  setCrosshairSpread(px) {
    const v = Math.round(px)
    if (this.last.spread === v) return
    this.last.spread = v
    this.el.crosshair.style.setProperty('--spread', v + 'px')
  }

  hitMarker(head = false) {
    this.el.hitMarker.classList.remove('hidden')
    this.el.hitMarker.classList.toggle('is-head', head)
    this.el.hitMarker.classList.remove('pulse')
    void this.el.hitMarker.offsetWidth
    this.el.hitMarker.classList.add('pulse')
    this.hitTimer = 0.22
    if (head) {
      this.el.headshot.classList.remove('hidden')
      this.headTimer = 0.7
    }
  }

  damageFlash() {
    this.el.damage.classList.add('show')
    this.damageTimer = 0.16
  }

  comic(word, nx = 0.5, ny = 0.45) {
    const d = document.createElement('div')
    d.className = 'comic-word'
    d.textContent = word
    d.style.left = (nx * 100).toFixed(1) + '%'
    d.style.top = (ny * 100).toFixed(1) + '%'
    this.el.comic.appendChild(d)
    setTimeout(() => d.remove(), 900)
  }

  toast(text) {
    const d = document.createElement('div')
    d.className = 'toast'
    d.textContent = text
    this.el.toastLayer.appendChild(d)
    setTimeout(() => d.remove(), 2300)
  }

  update(dt) {
    if (this.hitTimer > 0) {
      this.hitTimer -= dt
      if (this.hitTimer <= 0) this.el.hitMarker.classList.add('hidden')
    }
    if (this.headTimer > 0) {
      this.headTimer -= dt
      if (this.headTimer <= 0) this.el.headshot.classList.add('hidden')
    }
    if (this.damageTimer > 0) {
      this.damageTimer -= dt
      if (this.damageTimer <= 0) this.el.damage.classList.remove('show')
    }
  }

  showResult({
    win, kills, time, accuracy, hits, shots, mode = 'solo',
    score = 0, rank = 'C', bestCombo = 0, wave = 0, totalWaves = 0
  }) {
    const duel = mode === 'duel'
    this.el.resultTitle.textContent = duel
      ? (win ? '决斗胜利！' : '你被击倒了')
      : (win ? '墨浪肃清！' : '演习失败')
    this.el.resultSub.textContent = duel
      ? (win ? '对手已倒下，这场决斗归你。' : '对手先一步命中。再来一局吧。')
      : (win
          ? `连续守住 ${totalWaves} 波，日光街区暂时安静了。`
          : `倒在第 ${wave} 波。再来一次吧。`)
    this.el.resultKills.textContent = String(kills)
    this.el.resultTime.textContent = time
    this.el.resultAcc.textContent = Math.round(accuracy * 100) + '%'
    this.el.resultShots.textContent = hits + ' / ' + shots
    if (this.el.resultWave) this.el.resultWave.textContent = `${wave} / ${totalWaves}`
    if (this.el.resultScore) this.el.resultScore.textContent = String(score)
    if (this.el.resultRank) this.el.resultRank.textContent = rank
    if (this.el.resultCombo) this.el.resultCombo.textContent = '×' + Math.max(1, bestCombo)
    for (const el of this.el.runOnly) el.classList.toggle('hidden', duel)
    this.showScreen('result')
  }

  setMuteButtons(muted) {
    const text = muted ? '音效 关' : '音效 开'
    this.el.muteBtn.textContent = muted ? '♪̸' : '♪'
    this.el.muteBtn.classList.toggle('is-off', muted)
    this.el.muteMenu.textContent = text
    this.el.muteMenu.classList.toggle('is-off', muted)
  }

  setSelectedWeapon(id) {
    for (const card of this.el.loadoutCards) card.classList.toggle('is-active', card.dataset.weapon === id)
  }

  showLockHint(text) {
    this.el.lockToast.textContent = text
    this.el.lockHint.classList.remove('hidden')
  }

  hideLockHint() {
    this.el.lockHint.classList.add('hidden')
  }

  setCompatHint(on) {
    this.el.compatHint.classList.toggle('hidden', !on)
  }

  bind(h) {
    this.handlers = h
    this.el.start.addEventListener('click', () => h.onStart())
    this.el.resume.addEventListener('click', () => h.onResume())
    this.el.restart.addEventListener('click', () => h.onRestart())
    this.el.toMenu.addEventListener('click', () => h.onMenu())
    this.el.again.addEventListener('click', () => h.onRestart())
    this.el.resultMenu.addEventListener('click', () => h.onMenu())
    this.el.pauseBtn.addEventListener('click', () => h.onPause())
    // #net 屏的按钮一律由 net-panel.js 自己绑 —— 它才是那一屏的主人。
    // 这里再绑一次会变成两套机制同时生效，一次点击跑两遍回调
    this.el.muteBtn.addEventListener('click', () => h.onMute())
    this.el.muteMenu.addEventListener('click', () => h.onMute())
    for (const card of this.el.loadoutCards) {
      card.addEventListener('click', () => h.onSelectWeapon(card.dataset.weapon))
    }
    // 印章卡是每波动态生成的，用事件委托绑一次，避免反复清理监听器
    if (this.el.stampCards) {
      this.el.stampCards.addEventListener('click', (e) => {
        const card = e.target.closest('.stamp-card')
        if (card && card.dataset.stamp && h.onPickStamp) h.onPickStamp(card.dataset.stamp)
      })
    }
  }
}
