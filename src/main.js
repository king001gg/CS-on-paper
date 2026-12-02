// 纸上交锋 · PAPER STRIKE —— 入口、渲染循环、输入与游戏状态
import * as THREE from 'three'
import { createWorld, PALETTE, PHYS, DUEL_SPAWNS } from './world.js'
import { Player } from './player.js'
import {
  switchWeapon, cycleWeapon, startReload, isReloading, canAim, WEAPONS, WEAPON_ORDER
} from './weapon-state.js'
import { Effects } from './combat.js'
import { EnemyManager } from './enemies.js'
import { WeaponView } from './weapons.js'
import { GameAudio } from './audio.js'
import { UI } from './ui.js'
import { HumanInput, RemoteInput } from './input.js'
import { createLoadout } from './loadout.js'
import { PlayerAvatar } from './player-rig.js'
import { Match, MODE, TEAM, opponentStatus } from './match.js'
import { createNetPanel } from './net-panel.js'
import { WaveDirector, RUN_WAVES } from './director.js'
import { createUpgradeState, rollStamps, takeStamp } from './upgrades.js'
import {
  createScoreState, updateScore, registerKill, registerWaveClear, rankFor, COMBO_WINDOW
} from './score.js'
import { PickupManager } from './pickups.js'
import { GrenadeSystem } from './grenade.js'
import { DuelSession } from './net/duel-session.js'
import { createProfileStore } from './profile.js'

const STATE = {
  MENU: 'menu',
  PLAYING: 'playing',
  PAUSED: 'paused',
  INTERMISSION: 'intermission',
  VICTORY: 'victory',
  DEFEAT: 'defeat',
  SETTINGS: 'settings'
}

const BASE_MAX_HEALTH = 100
const BASE_SPEED_WALK = 5.5
const BASE_SPEED_ADS = 3.25
const SPAWN_TELEGRAPH = 0.7
const INTERMISSION_HEAL = 15
const INTERMISSION_CARDS = 3
const BASE_FOV = 75
const MENU_FOV = 48
const ADS_SENSITIVITY = 0.45
const MENU_CAM = { pos: new THREE.Vector3(29, 20, 33), look: new THREE.Vector3(-4, 1.5, -3) }
const MAX_PIXEL_RATIO = 1.5

const profile = createProfileStore()
const ui = new UI()
const canvas = document.getElementById('game-canvas')

/**
 * 对战面板。游戏逻辑通过回调交回这里 —— 面板不该知道 startGame 是什么。
 *
 * ⚠️ 这个面板在**用户点「我是房主 / 我是挑战者」之前不会建任何 RTCPeerConnection**。
 * 单人模式的「全程零外部请求」是个可证命题，而连接一建就会开始探网络。
 * tests/browser-qa.js 里有一条断言专门盯着这件事，别在这里提前 new。
 */
const netPanel = createNetPanel({
  onLinked: (transport) => attachNetworkSession(transport),
  onStartDuel: () => requestNetworkRound(),
  onBack: () => toMenu()
})

let renderer = null
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  if (!renderer.capabilities.isWebGL2) throw new Error('WebGL 2 不可用')
} catch (err) {
  ui.showWebglError('无法创建 WebGL 2 上下文：' + (err && err.message ? err.message : '未知原因') + '<br />请使用桌面版 Chrome / Edge 并开启硬件加速。')
  throw err
}

renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO))
renderer.setSize(window.innerWidth, window.innerHeight, false)
renderer.outputColorSpace = THREE.SRGBColorSpace
// Neutral 比 ACES 更保饱和：橙/蓝颜料不会被压成灰白
renderer.toneMapping = THREE.NeutralToneMapping
renderer.toneMappingExposure = 1.02
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFShadowMap
renderer.autoClear = false

const scene = new THREE.Scene()
scene.background = new THREE.Color(PALETTE.sky)
// 黄昏的空气：远处渐隐到带紫的雾里，和天空的地平线颜色接上
scene.fog = new THREE.Fog(new THREE.Color(PALETTE.fog), 34, 108)

const camera = new THREE.PerspectiveCamera(BASE_FOV, window.innerWidth / window.innerHeight, 0.08, 600)
camera.rotation.order = 'YXZ'
scene.add(camera)

// INKWAVE 式打光：冷蓝天光 + 低角度暖阳 + 对面来的蓝色反弹光。
// 暖阳压低是为了长影子，冷天光负责把暗部留在紫蓝色里，不压成死黑。
const hemi = new THREE.HemisphereLight(new THREE.Color('#9db3ff'), new THREE.Color('#2a1d3d'), 2.35)
scene.add(hemi)
const sun = new THREE.DirectionalLight(new THREE.Color(PALETTE.sun), 3.45)
sun.position.set(-44, 48, 58)
sun.target.position.set(0, 0, 0)
scene.add(sun.target)
sun.castShadow = true
sun.shadow.mapSize.set(2048, 2048)
sun.shadow.camera.left = -46
sun.shadow.camera.right = 46
sun.shadow.camera.top = 46
sun.shadow.camera.bottom = -46
sun.shadow.camera.near = 20
sun.shadow.camera.far = 240
sun.shadow.bias = -0.0012
sun.shadow.normalBias = 0.045
scene.add(sun)
const bounce = new THREE.DirectionalLight(new THREE.Color(PALETTE.blue), 1.1)
bounce.position.set(34, 22, -34)
scene.add(bounce)
// 逆光轮廓：把建筑边缘点亮一圈珊瑚色
const rim = new THREE.DirectionalLight(new THREE.Color(PALETTE.sunDeep), 0.65)
rim.position.set(18, 14, -62)
scene.add(rim)

const world = createWorld(scene)
const player = new Player(world, { id: 'p1', team: 'a', isLocal: true })
const enemyManager = new EnemyManager(world, scene)
const effects = new Effects(scene)
const weaponView = new WeaponView()
const audio = new GameAudio()
audio.setVolume(profile.settings.volume)
audio.setMuted(profile.settings.muted)

// 墨浪生存：印章、得分与掉落。都是「一局一份」的状态。
const upgrades = createUpgradeState()
const score = createScoreState()
const pickups = new PickupManager(scene)
const director = new WaveDirector({
  waves: RUN_WAVES,
  spawnPoints: world.enemySpawns,
  maxAlive: 5,
  rng: Math.random
})
// 刷怪预警队列：导演发出 spawn 事件后，先在这里等 0.7 秒再真正建模型
const pendingSpawns = []

// 画面侧的角色注册与模式规则；在线权威模拟由独立 DuelSession 推进。
const match = new Match({ world, mode: MODE.SOLO })
match.addPlayer(player)
match.setEnemies(enemyManager.enemies)

// 持枪者：枪、后坐、镜头、统计。
// 这些原来是 main.js:84-94 的模块级全局，现在收进对象 —— 双人对战时一人一份。
const input = new HumanInput()
const loadout = createLoadout(player, {
  camera,
  weaponView,
  audio,
  ui,
  effects,
  world,
  match,
  enemies: enemyManager,
  upgrades,
  weaponId: 'smg',
  initialFov: MENU_FOV
})

// 墨水瓶手雷：投掷物 + 充能状态。击杀回调走和枪击同一条 onEnemyKilled 收尾。
const grenades = new GrenadeSystem({
  scene,
  world,
  effects,
  audio,
  enemies: enemyManager,
  getMods: () => upgrades.mods,
  onKilled: (enemy) => {
    loadout.stats.kills += 1
    onEnemyKilled(enemy, 'body', { burst: true })
  }
})

let state = STATE.MENU
let elapsed = 0
let selectedWeapon = 'smg'
let controlAcquired = false
let compatMode = false
let menuTime = 0
let networkSession = null
let networkActive = false
let networkReload = false
let networkWeapon = 'smg'
let lastNetworkSequence = 0
let lastCountdown = -1
let godMode = false
let settingsReturn = STATE.MENU
let runRecorded = false

// ---------------------------------------------------------------------------
// 决斗对手
//
// 正式入口展示会话快照里的真实对手；开发入口可单独创建静止陪练。
// ---------------------------------------------------------------------------
const duel = {
  opponent: null,          // Player，进 match.players，负责挨打与胜负判定
  avatar: null,            // PlayerAvatar，负责被看见
  input: new RemoteInput() // 永不 push → 每帧返回零输入 → 陪练原地站着
}

/** 模式决定的本地出生点。放在 startGame 里算，是因为 match.restart 会读 p.spawn */
function spawnFor(mode) {
  return mode === MODE.DUEL ? DUEL_SPAWNS[networkActive && !networkSession.isHost ? 1 : 0] : world.playerSpawn
}

function setupLocalDuel() {
  const localIsGuest = networkActive && !networkSession.isHost
  player.team = localIsGuest ? TEAM.B : TEAM.A
  const foe = new Player(world, { id: 'p2', team: localIsGuest ? TEAM.A : TEAM.B, isLocal: false,
    name: networkActive ? (localIsGuest ? '房主' : '挑战者') : '陪练', variant: 1 })
  foe.reset(DUEL_SPAWNS[localIsGuest ? 0 : 1])
  match.addPlayer(foe)
  duel.opponent = foe
  duel.avatar = new PlayerAvatar(scene, { id: foe.id, name: foe.name, variant: foe.variant })
  duel.avatar.applyState({
    x: foe.position.x, y: foe.position.y, z: foe.position.z,
    yaw: foe.yaw, hp: foe.health, maxHp: foe.maxHealth
  }, 0)
  return foe
}

/**
 * 拆掉陪练，回到「场上只有我一个角色」的状态。
 * 必须同时从 match 里摘掉 —— 只 dispose 模型的话，那个 Player 还在 players 里，
 * DUEL 的胜负判定会以为对手还活着（或者下次 addPlayer 直接抛「重复的玩家 id」）。
 */
function clearLocalDuel() {
  if (duel.avatar) duel.avatar.dispose()
  duel.avatar = null
  if (duel.opponent) {
    match.removePlayer(duel.opponent.id)
    duel.opponent = null
  }
}

function attachNetworkSession(transport) {
  if (networkSession?.transport === transport && !networkSession.closed) return
  networkSession?.dispose()
  networkSession = new DuelSession({
    transport, world,
    onStart: () => {
      selectedWeapon = networkSession.local.weaponId
      startGame(MODE.DUEL, true)
      syncNetworkActors(0, true)
    },
    onEvent: (event) => {
      if (!networkActive) return
      if (event.shooter !== networkSession.role) {
        if (WEAPONS[event.weapon].melee) duel.avatar?.swing()
        else effects.spawnTracer(new THREE.Vector3(...event.origin), new THREE.Vector3(...event.end))
        audio.shoot(event.weapon)
      } else if (event.target && event.damage > 0) {
        ui.hitMarker(event.part === 'head')
        audio.hitMarker(event.part === 'head')
        ui.comic(event.part === 'head' ? '爆头！' : '命中！', 0.5, 0.42)
      }
    },
    onFinish: ({ win }) => {
      if (!networkActive) return
      syncNetworkActors(0, true)
      endGame(win)
      ui.el.again.textContent = '准备再来一局'
      ui.el.again.disabled = false
    },
    onChange: () => {
      if (!networkSession || networkSession.closed) return
      if (['waiting', 'ended'].includes(networkSession.phase)) {
        const ready = networkSession.ready[networkSession.role]
        netPanel.setReady(ready)
        if (networkActive && [STATE.VICTORY, STATE.DEFEAT].includes(state)) {
          ui.el.again.disabled = ready
          ui.el.again.textContent = ready ? '已准备 · 等待对手' : '准备再来一局'
          if (ready) ui.el.resultSub.textContent = '你已准备，等待对手确认后开始下一局。'
          else if (networkSession.ready[networkSession.peer]) ui.el.resultSub.textContent = '对手已准备。点击「准备再来一局」共同重开。'
        }
      }
    },
    onDisconnect: (reason) => {
      netPanel.showDisconnected(reason)
      if (!networkActive) return
      if (![STATE.VICTORY, STATE.DEFEAT].includes(state)) endGame(false)
      ui.el.resultTitle.textContent = '连接已断开'
      ui.el.resultSub.textContent = reason + ' 返回准备页重新交换邀请码即可再战。'
      ui.el.again.textContent = '连接已断开'
      ui.el.again.disabled = true
    }
  })
}

function requestNetworkRound() {
  if (!networkSession || networkSession.closed) return false
  return networkSession.requestReady(selectedWeapon)
}

function disposeNetworkSession() {
  networkSession?.dispose()
  networkSession = null
  networkActive = false
  networkReload = false
}

/** 权威状态驱动画面；挑战者的小幅移动误差留给预测，松键后收敛，较大误差立即纠正。 */
function syncNetworkActors(dt, snap = false) {
  if (!networkSession || !duel.opponent) return
  const own = networkSession.local
  const foe = networkSession.opponent
  const fresh = networkSession.isHost || networkSession.lastSequence !== lastNetworkSequence
  if (snap || networkSession.isHost) {
    player.position.copy(own.position)
    player.velocity.copy(own.velocity)
  } else if (fresh) {
    const error = player.position.distanceTo(own.position)
    if (error > 1.5) player.position.copy(own.position)
    else if (!player.moving || error > 0.75) player.position.lerp(own.position, 0.55)
  }
  if (snap) { player.yaw = own.yaw; player.pitch = own.pitch }
  if (own.health < player.health) { ui.damageFlash(); audio.playerHurt() }
  player.health = own.health
  player.dead = own.dead
  if (fresh || snap) {
    const source = networkSession.localLoadout
    const oldWeapon = loadout.weaponState.current
    loadout.weaponState.current = source.weaponState.current
    for (const id of WEAPON_ORDER) Object.assign(loadout.weaponState.weapons[id], source.weaponState.weapons[id])
    Object.assign(loadout.stats, source.stats)
    if (oldWeapon !== loadout.weaponState.current) weaponView.setWeapon(loadout.weaponState.current)
    lastNetworkSequence = networkSession.lastSequence
  }
  duel.opponent.position.copy(foe.position)
  duel.opponent.velocity.copy(foe.velocity)
  Object.assign(duel.opponent, { yaw: foe.yaw, pitch: foe.pitch, health: foe.health, dead: foe.dead,
    weaponId: foe.weaponId, ads: foe.ads })
  elapsed = networkSession.elapsed
  if (snap) updateDuel(dt)
}

function updateNetworkPlaying(dt) {
  if (compatMode) {
    const k = baseSensitivity()
    if (input.isDown('ArrowLeft')) player.look(-34, 0, k)
    if (input.isDown('ArrowRight')) player.look(34, 0, k)
    if (input.isDown('ArrowUp')) player.look(0, -22, k)
    if (input.isDown('ArrowDown')) player.look(0, 22, k)
  }
  const f = input.sample()
  Object.assign(f, { yaw: player.yaw, pitch: player.pitch, weapon: networkWeapon, reloadPressed: networkReload })
  networkReload = false
  if (networkSession.phase === 'playing') {
    f.ads = f.ads && canAim(loadout.weaponState) && !WEAPONS[networkWeapon]?.melee
    player.update(dt, f)
    loadout.updateCombat(dt, f, { predictOnly: true })
  }
  networkSession.update(dt, f)
  syncNetworkActors(dt)
  updateDuel(dt)
  effects.update(dt)
  loadout.updateFeet(dt)
  loadout.syncCamera(dt)
  loadout.writeHud(elapsed)
  const count = Math.ceil(networkSession.countdown)
  if (networkSession.phase === 'countdown') {
    ui.setStatus('准备 · ' + count)
    if (lastCountdown !== count) { lastCountdown = count; ui.showWaveBanner('对战即将开始 · ' + count) }
  } else if (lastCountdown !== 0 && networkSession.phase === 'playing') {
    lastCountdown = 0
    ui.showWaveBanner('决斗开始！')
  }
}

/** 单人波次 HUD：当前波剩余 = 还活着的 + 还在预警队列里的 */
function refreshEnemyHud() {
  if (match.mode !== MODE.SOLO) return
  const remaining = enemyManager.aliveCount + director.pendingCount
  ui.setRunWave(director.waveNumber, director.totalWaves, remaining)
}

/** 开一局新的墨浪生存：印章、得分、掉落、导演全部回到初始状态 */
function resetRunState() {
  const freshUpgrades = createUpgradeState()
  upgrades.owned = freshUpgrades.owned
  // 原地拷贝，保持 upgrades.mods 的对象引用不变 —— loadout.weaponState.mods 指着它
  Object.assign(upgrades.mods, freshUpgrades.mods)
  loadout.weaponState.mods = upgrades.mods
  applyUpgradeMods()
  const freshScore = createScoreState()
  score.score = freshScore.score
  score.combo = freshScore.combo
  score.comboTimer = freshScore.comboTimer
  score.bestCombo = freshScore.bestCombo
  score.kills = freshScore.kills
  score.headshots = freshScore.headshots
  pickups.clear()
  pendingSpawns.length = 0
  director.start()
  ui.setScore(0)
  ui.setCombo(0, 0)
  ui.setStamps([])
  ui.setRunWave(director.waveNumber, director.totalWaves, 0)
  grenades.reset()
  ui.setGrenades(grenades.charges, grenades.maxCharges(), grenades.rechargeRatio())
  ui.setBoss(null)
}

/** 印章修正值落到玩家属性上。调用前 player.maxHealth 必须是基础值。 */
function applyUpgradeMods() {
  const mods = upgrades.mods
  player.maxHealth = BASE_MAX_HEALTH + mods.maxHealthBonus
  player.health = Math.min(player.health, player.maxHealth)
  player.speedWalk = BASE_SPEED_WALK * mods.moveSpeedMult
  player.speedAds = BASE_SPEED_ADS * mods.moveSpeedMult
}

let intermissionCards = []

/**
 * 波间休整：回血、展示三张印章、交还鼠标。
 * 选卡不是暂停态 —— 暂停会拦输入，而这里需要点击/数字键。
 */
function enterIntermission(wave) {
  if (state !== STATE.PLAYING) return
  state = STATE.INTERMISSION
  clearInput()
  player.velocity.x = 0
  player.velocity.z = 0
  pendingSpawns.length = 0

  // 连杀不跨波：休整时清空，下一波从 ×1 重新开始
  score.combo = 0
  score.comboTimer = 0
  ui.setCombo(0, 0)

  const before = player.health
  player.heal(INTERMISSION_HEAL)
  registerWaveClear(score, wave)
  ui.setHealth(player.health, player.maxHealth)
  ui.setScore(score.score)

  intermissionCards = rollStamps(upgrades, INTERMISSION_CARDS, Math.random)
  ui.showIntermission({
    wave,
    nextWave: wave + 1,
    cards: intermissionCards,
    health: player.health,
    maxHealth: player.maxHealth,
    healed: player.health - before,
    score: score.score,
    stamps: upgrades.owned
  })
  if (document.pointerLockElement) document.exitPointerLock()
}

/** 选一枚印章并进入下一波。返回是否真的推进了。 */
function chooseStamp(id) {
  if (state !== STATE.INTERMISSION) return false
  const stamp = takeStamp(upgrades, id)
  if (!stamp) return false

  applyUpgradeMods()
  loadout.weaponState.mods = upgrades.mods
  if (stamp.effect.maxHealthBonus) player.heal(stamp.effect.maxHealthBonus)
  if (stamp.effect.magMult) loadout.refillMags()
  if (stamp.effect.grenadeMaxBonus) grenades.onUpgrade()
  ui.setHealth(player.health, player.maxHealth)
  ui.setGrenades(grenades.charges, grenades.maxCharges(), grenades.rechargeRatio())
  ui.setStamps(upgrades.owned)
  ui.setScore(score.score)
  audio.uiClick()
  ui.hideIntermission()
  intermissionCards = []

  if (!director.beginNextWave()) {
    endGame(true)
    return true
  }

  state = STATE.PLAYING
  ui.showScreen('hud')
  ui.setRunWave(director.waveNumber, director.totalWaves, 0)
  ui.showWaveBanner('第 ' + director.waveNumber + ' 波 · ' + director.currentWave.label)
  requestControl()
  return true
}

function maybeDropPickup(enemy) {
  if (!enemy || !enemy.position) return
  const chance = player.health < player.maxHealth * 0.35 ? 0.6 : 0.3
  if (Math.random() < chance) {
    pickups.spawn(enemy.position.x, enemy.position.y, enemy.position.z, 15)
  }
}

/** 墨滴死亡后分裂成两只小墨滴；小墨滴本身不再分裂 */
function maybeSplit(enemy) {
  if (match.mode !== MODE.SOLO || !enemy || enemy.type !== 'splitter') return
  const offsets = [[-0.55, -0.2], [0.55, 0.2]]
  for (const [ox, oz] of offsets) {
    const mini = enemyManager.spawn('splitter_mini', {
      x: enemy.position.x + ox,
      z: enemy.position.z + oz,
      y: enemy.position.y
    })
    effects.spawnPuff(
      new THREE.Vector3(mini.position.x, 0.5, mini.position.z),
      new THREE.Vector3(0, 1, 0),
      0.8
    )
  }
  audio.enemyCharge()
}

function summonBossMinions(boss) {
  if (!boss || !boss.alive) return
  for (let i = 0; i < 2; i++) {
    const angle = (i === 0 ? -1 : 1) * 0.7
    const mini = enemyManager.spawn('splitter_mini', {
      x: boss.position.x + Math.cos(angle) * 1.2,
      z: boss.position.z + Math.sin(angle) * 1.2,
      y: 0
    })
    effects.spawnPuff(
      new THREE.Vector3(mini.position.x, 0.5, mini.position.z),
      new THREE.Vector3(0, 1, 0),
      0.9
    )
  }
  audio.enemyCharge()
}

/** Boss 血条、阶段阈值与召唤。66% / 33% 各触发一次，33% 后进入暴走射速。 */
function updateBossState() {
  if (match.mode !== MODE.SOLO) {
    ui.setBoss(null)
    return
  }
  const boss = enemyManager.enemies.find((e) => e.type === 'boss' && e.alive)
  if (!boss) {
    ui.setBoss(null)
    return
  }
  ui.setBoss({
    name: boss.cfg.name,
    hp: boss.health,
    maxHp: boss.maxHealth,
    phase: boss.phase,
    rage: boss.rage
  })

  const pct = boss.health / boss.maxHealth
  if (pct <= 0.66 && boss.phase < 1) {
    boss.phase = 1
    summonBossMinions(boss)
    ui.showWaveBanner('墨水瓶大王 · 第二阶段')
    ui.comic('墨浪翻涌！', 0.5, 0.33)
  }
  if (pct <= 0.33 && boss.phase < 2) {
    boss.phase = 2
    boss.rage = true
    summonBossMinions(boss)
    ui.showWaveBanner('墨水瓶大王 · 暴走')
    ui.comic('墨潮暴走！', 0.5, 0.33)
  }
}

function throwGrenade() {
  if (state !== STATE.PLAYING || player.dead || match.mode === MODE.DUEL) return false
  const origin = new THREE.Vector3()
  const dir = new THREE.Vector3()
  camera.getWorldDirection(dir)
  origin.copy(camera.position)
  const thrown = grenades.throwFrom(origin, dir)
  if (thrown) {
    ui.setGrenades(grenades.charges, grenades.maxCharges(), grenades.rechargeRatio())
    ui.setStatus('投掷墨水瓶')
  } else {
    audio.dryFire()
    ui.toast('墨水瓶还在充能')
  }
  return thrown
}

/** 回响印章：主目标倒下后，对周围敌人来一次无链式递归的墨爆 */
function applyKillBurst(primary) {
  const burst = upgrades.mods.killBurst
  if (!burst || !primary || !primary.position) return 0
  const damage = burst.damage ?? 50
  const radius = burst.radius ?? 3
  let killed = 0

  for (const other of [...enemyManager.enemies]) {
    if (other === primary || !other.alive) continue
    const d = Math.hypot(
      other.position.x - primary.position.x,
      other.position.z - primary.position.z
    )
    if (d > radius) continue
    const res = other.takeDamage(damage, 'body')
    if (res.died) {
      loadout.stats.kills += 1
      killed += 1
      onEnemyKilled(other, 'body', { burst: true })
    }
  }

  effects.spawnPuff(
    new THREE.Vector3(primary.position.x, primary.position.y + 1.0, primary.position.z),
    new THREE.Vector3(0, 1, 0),
    2.4
  )
  if (killed > 0) audio.enemyMelee()
  return killed
}

/** 每次击杀的统一收尾：得分、连杀、掉落、播报、回响与胜负 */
function onEnemyKilled(enemy, part = 'body', opts = {}) {
  const result = registerKill(score, { part, enemyType: enemy.type || 'grunt' })
  ui.setScore(score.score)
  ui.setCombo(score.combo, score.comboTimer / COMBO_WINDOW)
  if (score.combo >= 2) ui.comic('×' + score.combo, 0.68, 0.3)
  if (match.mode === MODE.SOLO) maybeDropPickup(enemy)

  if (match.mode === MODE.DUEL) {
    ui.toast('击倒对手')
  } else {
    const name = enemy.cfg ? enemy.cfg.name : '敌人'
    const left = enemyManager.aliveCount + director.pendingCount
    ui.toast('击倒 ' + name + ' · 剩余 ' + left)
  }

  // 墨滴分裂：由任何击杀触发，分裂出的小墨滴不再分裂
  maybeSplit(enemy)

  // 回响只由「直接击杀」触发；由回响造成的击杀带 burst 标记，避免无限链爆
  if (!opts.burst && match.mode === MODE.SOLO && upgrades.mods.killBurst) {
    applyKillBurst(enemy)
  }

  settleVictory()
  return result
}

/** 导演推进：预警队列 → 刷怪 → 波次/胜负事件 → 掉落与 HUD */
function updateRun(dt) {
  if (match.mode !== MODE.SOLO) return

  for (let i = pendingSpawns.length - 1; i >= 0; i--) {
    const p = pendingSpawns[i]
    p.timer -= dt
    if (p.timer > 0) continue
    pendingSpawns.splice(i, 1)
    const enemy = enemyManager.spawn(p.type, p.point)
    director.confirmSpawn()
    effects.spawnPuff(
      new THREE.Vector3(enemy.position.x, enemy.position.y + 0.9, enemy.position.z),
      new THREE.Vector3(0, 1, 0),
      1.1
    )
  }

  const events = director.update(dt, {
    aliveCount: enemyManager.aliveCount,
    playerPosition: player.position,
    playerYaw: player.yaw
  })

  for (const ev of events) {
    if (ev.type === 'spawn') {
      pendingSpawns.push({ type: ev.enemyType, point: ev.point, timer: SPAWN_TELEGRAPH })
      effects.spawnPuff(
        new THREE.Vector3(ev.point.x, (ev.point.y || 0) + 0.35, ev.point.z),
        new THREE.Vector3(0, 1, 0),
        1.8
      )
    } else if (ev.type === 'intermission') {
      enterIntermission(ev.wave)
      return
    } else if (ev.type === 'won') {
      registerWaveClear(score, ev.wave)
      ui.setScore(score.score)
      endGame(true)
      return
    }
  }

  for (const item of pickups.update(dt, player)) {
    player.heal(item.amount)
    ui.setHealth(player.health, player.maxHealth)
    ui.toast('墨瓶 +' + item.amount)
    audio.uiClick()
  }

  updateScore(score, dt)
  ui.setCombo(score.combo, score.comboTimer / COMBO_WINDOW)
  ui.setScore(score.score)
  refreshEnemyHud()
}

// ---------------------------------------------------------------------------
// 控制与鼠标锁定
// ---------------------------------------------------------------------------
function clearInput() {
  input.clear()
  networkReload = false
  player.velocity.x = 0
  player.velocity.z = 0
}

function enableCompat(reason) {
  if (compatMode) return
  compatMode = true
  controlAcquired = true
  ui.setCompatHint(true)
  ui.showLockHint('已切换到兼容模式：' + reason)
  setTimeout(() => ui.hideLockHint(), 4200)
  setTimeout(() => ui.setCompatHint(false), 9000)
}

function requestControl() {
  if (compatMode) {
    controlAcquired = true
    return
  }
  const el = renderer.domElement
  if (!el.requestPointerLock) {
    enableCompat('当前环境不支持鼠标锁定')
    return
  }
  ui.showLockHint('正在请求鼠标锁定…')
  let settled = false
  try {
    const p = el.requestPointerLock()
    if (p && typeof p.then === 'function') {
      p.then(() => { settled = true }).catch(() => enableCompat('鼠标锁定被浏览器拒绝'))
    }
  } catch (err) {
    enableCompat('鼠标锁定请求失败')
  }
  setTimeout(() => {
    if (state === STATE.PLAYING && !compatMode && document.pointerLockElement !== el) {
      enableCompat(settled ? '鼠标锁定被拒绝' : '此内嵌预览不允许鼠标锁定')
    }
  }, 800)
}

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === renderer.domElement
  if (locked) {
    controlAcquired = true
    ui.hideLockHint()
  } else if (state === STATE.PLAYING && !compatMode) {
    pauseGame()
  }
})
document.addEventListener('pointerlockerror', () => {
  if (state === STATE.PLAYING) enableCompat('此环境不允许鼠标锁定')
})

// ---------------------------------------------------------------------------
// 输入
// ---------------------------------------------------------------------------
const BLOCK_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])

window.addEventListener('keydown', (e) => {
  if (state === STATE.SETTINGS) {
    if (e.code === 'Escape') { e.preventDefault(); closeSettings() }
    return
  }
  if (e.target instanceof Element && e.target.matches('input, textarea, select')) return
  if (BLOCK_KEYS.has(e.code)) e.preventDefault()
  if (e.repeat) return
  if (e.code === 'Escape') {
    if (state === STATE.PLAYING) pauseGame()
    else if (state === STATE.PAUSED) resumeGame()
    return
  }
  if (state === STATE.INTERMISSION) {
    if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') {
      const card = intermissionCards[Number(e.code.slice(5)) - 1]
      if (card) chooseStamp(card.id)
    }
    return
  }
  if (state !== STATE.PLAYING) return
  input.setKey(e.code, true)
  if (compatMode && e.code === 'KeyT') input.toggleCompatAds()
  if (compatMode && e.code === 'KeyF') input.pressFire()
  if (e.code === 'KeyQ') throwGrenade()
  if (e.code === 'KeyR') {
    if (networkActive) networkReload = true
    if (startReload(loadout.weaponState)) audio.reloadStart(loadout.weaponState.current)
    else if (!WEAPONS[loadout.weaponState.current].melee) audio.dryFire()
  }
  if (e.code === 'Digit1') selectWeapon('smg')
  if (e.code === 'Digit2') selectWeapon('sniper')
  if (e.code === 'Digit3') selectWeapon('knife')
})

window.addEventListener('keyup', (e) => {
  input.setKey(e.code, false)
  if (e.code === 'KeyF') input.releaseFire()
})

window.addEventListener('blur', () => {
  if (state === STATE.PLAYING) pauseGame()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === STATE.PLAYING) pauseGame()
})

// 右键菜单挂在 document 上：准备页 / 暂停页的右键同样要拦住，不能只管画布
document.addEventListener('contextmenu', (e) => e.preventDefault())

let dragging = false
let lastMouse = { x: 0, y: 0 }

renderer.domElement.addEventListener('mousedown', (e) => {
  // 右键默认行为要在状态判断之前吃掉，否则准备页/暂停时拦不住
  if (e.button === 2) e.preventDefault()
  if (state !== STATE.PLAYING) return
  if (e.button === 0) {
    input.pressFire()
    if (compatMode) dragging = true
  } else if (e.button === 2) {
    input.setAds(true)
  }
  lastMouse = { x: e.clientX, y: e.clientY }
})
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) {
    input.releaseFire()
    dragging = false
  } else if (e.button === 2) {
    input.setAds(false)
  }
})
window.addEventListener('mousemove', (e) => {
  if (state !== STATE.PLAYING) return
  const locked = document.pointerLockElement === renderer.domElement
  let dx = 0
  let dy = 0
  if (locked) {
    dx = e.movementX || 0
    dy = e.movementY || 0
  } else if (compatMode && dragging) {
    dx = e.clientX - lastMouse.x
    dy = e.clientY - lastMouse.y
  } else {
    return
  }
  lastMouse = { x: e.clientX, y: e.clientY }
  // 观察走事件路径而不是帧路径：鼠标事件的密度高于帧率，攒到下一帧会丢精度
  player.look(dx, dy, loadout.lookSensitivity(baseSensitivity(), ADS_SENSITIVITY))
  weaponView.look(dx, dy)
})
window.addEventListener('wheel', (e) => {
  if (state !== STATE.PLAYING) return
  e.preventDefault()
  if (cycleWeapon(loadout.weaponState, e.deltaY > 0 ? 1 : -1)) {
    if (networkActive) networkWeapon = loadout.weaponState.current
    applyWeaponSwitch()
  }
}, { passive: false })

function baseSensitivity() {
  return 0.0021 * profile.settings.sensitivity
}

function showSettingsValues() {
  const s = profile.settings
  document.getElementById('setting-sensitivity').value = String(s.sensitivity)
  document.getElementById('setting-volume').value = String(s.volume)
  document.getElementById('setting-quality').value = s.quality
  document.getElementById('setting-muted').checked = s.muted
  document.getElementById('setting-sensitivity-value').textContent = s.sensitivity.toFixed(2) + '×'
  document.getElementById('setting-volume-value').textContent = Math.round(s.volume * 100) + '%'
  const r = profile.records
  document.getElementById('career-summary').textContent = r.runs
    ? `本机记录 · 已结算 ${r.runs} 局 · 通关 ${r.clears} 次 · 最高 ${r.bestScore} 分（${r.rank}） · 最佳波次 ${r.bestWave} / 6` +
      (r.bestTime === null ? '' : ' · 最快通关 ' + formatTime(r.bestTime))
    : '本机记录 · 暂无演习记录，完成或结束一局后会自动保存。'
}

function applyPreferences() {
  const s = profile.settings
  audio.setVolume(s.volume)
  audio.setMuted(s.muted)
  ui.setMuteButtons(s.muted)
  renderer.shadowMap.enabled = s.quality !== 'low'
  renderer.shadowMap.needsUpdate = true
  onResize()
}

function openSettings() {
  if (![STATE.MENU, STATE.PAUSED].includes(state)) return
  settingsReturn = state
  state = STATE.SETTINGS
  clearInput()
  showSettingsValues()
  ui.showScreen('settings')
  document.getElementById('setting-sensitivity').focus()
}

function closeSettings() {
  if (state !== STATE.SETTINGS) return
  state = settingsReturn
  ui.showScreen(state === STATE.MENU ? 'menu' : 'pause')
  document.getElementById(state === STATE.MENU ? 'btn-settings-menu' : 'btn-settings-pause').focus()
}

function selectWeapon(id) {
  if (networkActive && WEAPONS[id]) networkWeapon = id
  if (switchWeapon(loadout.weaponState, id)) applyWeaponSwitch()
}

function applyWeaponSwitch() {
  weaponView.setWeapon(loadout.weaponState.current)
  audio.uiClick()
  ui.setWeaponName(WEAPONS[loadout.weaponState.current].name, !!WEAPONS[loadout.weaponState.current].melee)
}

// ---------------------------------------------------------------------------
// 游戏流程
// ---------------------------------------------------------------------------
function startGame(mode = MODE.SOLO, online = false) {
  if (!online) { disposeNetworkSession(); netPanel.close() }
  networkActive = online
  networkReload = false
  networkWeapon = selectedWeapon
  lastNetworkSequence = 0
  lastCountdown = -1
  runRecorded = false
  clearLocalDuel()
  match.mode = mode

  // 先回到基础属性，再 reset 出生点 —— 否则上一局拿到的 +25 生命会被带进新局
  player.maxHealth = BASE_MAX_HEALTH
  player.speedWalk = BASE_SPEED_WALK
  player.speedAds = BASE_SPEED_ADS
  // 出生点必须在 match.restart() 之前写进 player.spawn —— restart 是 p.reset(p.spawn)
  player.reset(spawnFor(mode))
  if (mode === MODE.DUEL) setupLocalDuel()

  // 单人波次从空场地开始，由导演刷怪；决斗场地同样是空的。
  // setSpawns 会换掉 enemyManager.enemies 这个数组本身，
  // 所以下面两处按引用缓存过它的地方必须重新取（见 EnemyManager.setSpawns 的注释）。
  enemyManager.setSpawns([])
  match.setEnemies(enemyManager.enemies)
  enemyCtx.enemies = enemyManager.enemies

  loadout.reset(selectedWeapon)
  effects.clear()
  pickups.clear()
  pendingSpawns.length = 0
  intermissionCards = []
  // 所有参战角色回到各自出生点、回满血；DUEL 模式下对手也会一起复位
  match.restart()
  elapsed = 0
  audio.init()
  audio.resume()
  audio.uiClick()
  weaponView.setWeapon(selectedWeapon, true)
  weaponView.setHidden(false)
  ui.setScope(false)
  ui.setMode(mode)
  ui.el.restart.textContent = online ? '认输' : '重新开始'
  ui.el.restart.disabled = false
  ui.el.again.disabled = false
  ui.el.again.textContent = online ? '准备再来一局' : '再来一次'
  document.querySelector('#pause .dialog-sub').textContent = online
    ? '对战仍在继续。当前停止你的移动和开火，对手仍可行动。'
    : '演习已暂停，敌人、弹药与计时都不会推进。'
  ui.setOpponent(null)
  ui.hideIntermission()
  ui.showScreen('hud')
  ui.setSelectedWeapon(selectedWeapon)
  ui.setHealth(player.health, player.maxHealth)
  ui.setAmmo(loadout.weaponState.weapons[selectedWeapon].ammo, WEAPONS[selectedWeapon].magSize)
  ui.setWeaponName(WEAPONS[selectedWeapon].name, !!WEAPONS[selectedWeapon].melee)

  if (mode === MODE.SOLO) {
    resetRunState()
    ui.showWaveBanner('第 1 波 · ' + director.currentWave.label)
  } else {
    director.reset()
    // 决斗不该继承上一局的印章：重置修正值并重新挂到武器状态上
    const freshUpgrades = createUpgradeState()
    upgrades.owned = freshUpgrades.owned
    Object.assign(upgrades.mods, freshUpgrades.mods)
    loadout.weaponState.mods = upgrades.mods
    applyUpgradeMods()
    grenades.reset()
    ui.setScore(0)
    ui.setCombo(0, 0)
    ui.setStamps([])
    ui.setGrenades(grenades.charges, grenades.maxCharges(), grenades.rechargeRatio())
    ui.setBoss(null)
  }
  refreshEnemyHud()

  // 这里不设 status —— loadout.writeHud 每帧都会按模式写一次，写了也会被立刻覆盖
  state = STATE.PLAYING
  controlAcquired = compatMode
  clearInput()
  requestControl()
}

function pauseGame() {
  if (state !== STATE.PLAYING) return
  state = STATE.PAUSED
  clearInput()
  ui.showScreen('pause')
  if (document.pointerLockElement) document.exitPointerLock()
}

function resumeGame() {
  if (state !== STATE.PAUSED) return
  state = STATE.PLAYING
  clearInput()
  ui.showScreen('hud')
  requestControl()
}

function toMenu() {
  state = STATE.MENU
  clearInput()
  // 回到准备页就把连接断掉：留着的 PeerConnection 会继续持有摄像头级别的网络探测
  disposeNetworkSession()
  netPanel.close()
  // 陪练跟着这一局一起退场：留在场上会出现在准备页的环绕镜头里
  clearLocalDuel()
  match.mode = MODE.SOLO
  director.reset()
  pickups.clear()
  grenades.reset()
  pendingSpawns.length = 0
  intermissionCards = []
  // 恢复准备页背景里的 8 名巡逻豆兵；本局留下的敌人模型由 setSpawns 统一清理
  enemyManager.setSpawns(world.enemySpawns)
  match.setEnemies(enemyManager.enemies)
  enemyCtx.enemies = enemyManager.enemies
  menuTime = 0
  ui.hideIntermission()
  ui.showScreen('menu')
  ui.setMode(MODE.SOLO)
  ui.setOpponent(null)
  ui.setScope(false)
  ui.setBoss(null)
  if (document.pointerLockElement) document.exitPointerLock()
}

function endGame(win) {
  if (state === STATE.VICTORY || state === STATE.DEFEAT) return
  state = win ? STATE.VICTORY : STATE.DEFEAT
  clearInput()
  pendingSpawns.length = 0
  intermissionCards = []
  const s = loadout.stats
  const timeText = formatTime(elapsed)
  const accuracy = s.shots > 0 ? s.hits / s.shots : 0
  ui.setScope(false)
  ui.setCombo(0, 0)
  ui.setBoss(null)
  grenades.clearActive()
  const duelOver = match.mode === MODE.DUEL
  if (!duelOver && !runRecorded) {
    profile.recordRun({ win, score: score.score, wave: director.waveNumber, seconds: elapsed })
    runRecorded = true
  }
  ui.setStatus(duelOver ? (win ? '决斗胜利' : '被击倒') : win ? '墨浪肃清' : '演习失败')
  if (win) audio.victory()
  else audio.defeat()
  ui.showResult({
    win,
    kills: s.kills,
    time: timeText,
    accuracy,
    hits: s.hits,
    shots: s.shots,
    mode: match.mode,
    score: score.score,
    rank: rankFor(score.score),
    bestCombo: score.bestCombo,
    wave: director.waveNumber,
    totalWaves: director.totalWaves
  })
  if (document.pointerLockElement) document.exitPointerLock()
}

function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds))
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0')
}

// ---------------------------------------------------------------------------
// 主循环
// ---------------------------------------------------------------------------
const enemyCtx = {
  player,
  solids: world.solids,
  canFight: false,
  effects,
  audio,
  enemies: enemyManager.enemies,
  random: Math.random,
  onPlayerHit: (damage) => {
    if (state !== STATE.PLAYING || player.dead || godMode) return
    const mult = upgrades.mods.damageTakenMult || 1
    player.applyDamage(damage * mult)
    ui.damageFlash()
    audio.playerHurt()
    if (player.dead) endGame(false)
  }
}

/** 有人被击倒时的收尾：得分、连杀、掉落、播报，再看这一局是否已经分出胜负 */
function afterKill(result, shot) {
  const enemy = shot && shot.enemy ? shot.enemy : null
  if (enemy) onEnemyKilled(enemy, shot.part || 'body')
  else settleVictory()
}

/**
 * 胜负判定的唯一出口。规则本身在 match.js 里，这里只负责把结果翻译成 UI 动作。
 * 原来这段判断散在 fireWeapon 与 updatePlaying 两处硬编码，且都是「敌人清零即胜利」，
 * 决斗场地没有敌人时会开局瞬间误判 —— 所以规则必须先按模式分支（见 match.checkVictory）。
 */
function settleVictory() {
  if (state !== STATE.PLAYING) return false
  if (networkActive) return false
  // 墨浪生存由导演判胜：波次之间 aliveEnemies 同样是 0，
  // 沿用 Match 的「敌人清零即胜利」会在第一波结束时提前结算。
  if (match.mode === MODE.SOLO) return false
  const verdict = match.checkVictory()
  if (!verdict || !verdict.over) return false
  // 最后一发的击杀与命中已经在射击结算里记入统计，这里只做胜利判定
  refreshEnemyHud()
  endGame(match.didLocalWin(verdict))
  return true
}

function updatePlaying(dt) {
  if (networkActive) { updateNetworkPlaying(dt); return }
  elapsed += dt
  const frame = input.sample()
  // 换弹时不许开镜 —— 夹在输入与玩家之间，所以写回帧里再交给 player
  const wantAds = frame.ads && canAim(loadout.weaponState)
  frame.ads = wantAds
  player.ads = wantAds
  player.update(dt, frame)

  // 兼容模式：方向键转身，F 射击，T 切换瞄准（边沿触发在键盘事件里处理）
  if (compatMode) {
    if (input.isDown('ArrowLeft')) player.look(-34, 0, 0.0021)
    if (input.isDown('ArrowRight')) player.look(34, 0, 0.0021)
    if (input.isDown('ArrowUp')) player.look(0, -22, 0.0021)
    if (input.isDown('ArrowDown')) player.look(0, 22, 0.0021)
  }
  enemyCtx.canFight = controlAcquired && !player.dead

  loadout.updateCombat(dt, frame, { onKill: afterKill })

  enemyManager.update(dt, enemyCtx)
  updateDuel(dt)
  updateRun(dt)
  grenades.update(dt)
  updateBossState()
  ui.setGrenades(grenades.charges, grenades.maxCharges(), grenades.rechargeRatio())
  effects.update(dt)

  settleVictory()
  loadout.updateFeet(dt)
  loadout.syncCamera(dt)
  loadout.writeHud(elapsed)
  refreshEnemyHud()
}

/**
 * 在线只展示权威对手状态；本地陪练使用零输入推进落地物理。
 */
function updateDuel(dt) {
  if (!duel.opponent) return
  if (!networkActive) duel.opponent.update(dt, duel.input.sample())
  duel.avatar.applyState({
    x: duel.opponent.position.x,
    y: duel.opponent.position.y,
    z: duel.opponent.position.z,
    yaw: duel.opponent.yaw,
    pitch: duel.opponent.pitch,
    hp: duel.opponent.health,
    maxHp: duel.opponent.maxHealth,
    weapon: duel.opponent.weaponId
  }, dt)
  duel.avatar.setDead(duel.opponent.dead)
  duel.avatar.update(dt)
  ui.setOpponent(opponentStatus(match))
}

function updateMenuCamera(dt) {
  menuTime += dt
  const t = menuTime * 0.055
  const radius = 44
  camera.position.set(MENU_CAM.pos.x + Math.sin(t) * 6, MENU_CAM.pos.y + Math.sin(t * 0.7) * 1.6, MENU_CAM.pos.z + Math.cos(t) * 6)
  camera.lookAt(MENU_CAM.look)
  if (Math.abs(camera.fov - MENU_FOV) > 0.01) {
    camera.fov = MENU_FOV
    camera.updateProjectionMatrix()
  }
  void radius
}

function render() {
  renderer.clear()
  renderer.render(scene, camera)
  if (state !== STATE.MENU && !(state === STATE.SETTINGS && settingsReturn === STATE.MENU)) {
    renderer.clearDepth()
    renderer.render(weaponView.scene, weaponView.camera)
  }
}

let lastFrame = performance.now()
function frame(now) {
  requestAnimationFrame(frame)
  let dt = (now - lastFrame) / 1000
  lastFrame = now
  if (!Number.isFinite(dt) || dt < 0) dt = 0
  dt = Math.min(dt, 1 / 18)

  ui.update(dt)
  if (networkSession && state !== STATE.PLAYING) {
    networkSession.update(dt, { yaw: player.yaw, pitch: player.pitch, weapon: networkWeapon })
    if (networkActive) { syncNetworkActors(dt); updateDuel(dt) }
  }
  if (state === STATE.PLAYING) {
    updatePlaying(dt)
  } else if (state === STATE.INTERMISSION) {
    // 选卡时世界冻结：不推进敌人、不结算伤害，只让特效和枪身姿态缓下来
    effects.update(dt)
    weaponView.update(dt, { ads: false, scoped: false, moving: false, bobSpeed: 0, reloadProgress: 0 })
  } else {
    if (state === STATE.MENU) updateMenuCamera(dt)
    else if (state === STATE.PAUSED) updateMenuCamera2(dt)
    effects.update(dt)
    if (state === STATE.MENU) enemyManager.update(dt, { ...enemyCtx, canFight: false })
    weaponView.update(dt, { ads: false, scoped: false, moving: false, bobSpeed: 0, reloadProgress: 0 })
  }
  render()
}

/** 暂停时不推进战斗，只让武器与特效停止抖动 */
function updateMenuCamera2() {
  weaponView.update(0, { ads: false, scoped: false, moving: false, bobSpeed: 0, reloadProgress: 0 })
}

// ---------------------------------------------------------------------------
// 窗口与启动
// ---------------------------------------------------------------------------
function onResize() {
  const w = window.innerWidth
  const h = window.innerHeight
  const qualityLimit = { low: 1, balanced: MAX_PIXEL_RATIO, high: 2 }[profile.settings.quality]
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qualityLimit))
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  weaponView.camera.aspect = w / h
  weaponView.camera.updateProjectionMatrix()
}
window.addEventListener('resize', onResize)

ui.bind({
  onStart: () => startGame(),
  onResume: () => resumeGame(),
  // 「重新开始 / 再来一次」沿用当前模式：决斗打到一半重开，不该掉进单人局
  onRestart: () => {
    if (!networkActive) startGame(match.mode)
    else if (networkSession.phase === 'ended') requestNetworkRound()
    else networkSession.forfeit()
  },
  onMenu: () => toMenu(),
  onPause: () => pauseGame(),
  onPickStamp: (id) => chooseStamp(id),
  onMute: () => {
    audio.init()
    audio.setMuted(!audio.muted)
    profile.updateSettings({ muted: audio.muted })
    ui.setMuteButtons(audio.muted)
  },
  onSelectWeapon: (id) => {
    if (!WEAPONS[id]) return
    selectedWeapon = id
    ui.setSelectedWeapon(id)
    audio.init()
    audio.uiClick()
  }
})

// 准备页的「双人对战」入口。ui.js 只管菜单/HUD/暂停/结算四屏，
// 对战屏由 net-panel.js 自己负责，所以这个按钮在这里绑
const btnNet = document.getElementById('btn-net')
if (btnNet) {
  btnNet.onclick = () => {
    audio.init()
    audio.uiClick()
    ui.showScreen('net')
    netPanel.open()
  }
}

document.getElementById('btn-settings-menu').onclick = openSettings
document.getElementById('btn-settings-pause').onclick = openSettings
document.getElementById('btn-settings-close').onclick = closeSettings
for (const id of ['setting-sensitivity', 'setting-volume', 'setting-quality', 'setting-muted']) {
  document.getElementById(id).addEventListener('input', () => {
    profile.updateSettings({
      sensitivity: Number(document.getElementById('setting-sensitivity').value),
      volume: Number(document.getElementById('setting-volume').value),
      quality: document.getElementById('setting-quality').value,
      muted: document.getElementById('setting-muted').checked
    })
    showSettingsValues()
    applyPreferences()
  })
}

applyPreferences()
ui.setSelectedWeapon(selectedWeapon)
onResize()
camera.position.copy(MENU_CAM.pos)
camera.lookAt(MENU_CAM.look)
camera.fov = MENU_FOV
camera.updateProjectionMatrix()

// 准备页的控件到这里才解禁。走到这一行时 ui.bind() 与上面的 #btn-net 都已绑好，
// 点击一定有反应；在此之前它们一直是 index.html 里写死的 disabled 状态。
// 冷启动时 bundle 下载 + 贴图/关卡同步构建要好几秒，用户等不到的话，
// 看到的是灰着的按钮，而不是一个「点了没反应」的按钮。
for (const el of document.querySelectorAll('#btn-start, #btn-net, #btn-mute-menu, #btn-settings-menu, .loadout-card')) {
  el.disabled = false
}

ui.showScreen('menu')
requestAnimationFrame(frame)

// 开发模式下的确定性验收入口（生产构建会被移除）
if (import.meta.env.DEV) {
  window.__PAPER_STRIKE__ = {
    state: () => state,
    snapshot: () => {
      const ws = loadout.weaponState
      return {
        state,
        mode: match.mode,
        compatMode,
        health: player.health,
        ammo: Object.fromEntries(WEAPON_ORDER.map((id) => [id, ws.weapons[id].ammo])),
        current: ws.current,
        enemiesAlive: enemyManager.aliveCount,
        kills: loadout.stats.kills,
        shots: loadout.stats.shots,
        hits: loadout.stats.hits,
        time: elapsed,
        reloading: isReloading(ws),
        playerPos: [player.position.x, player.position.y, player.position.z],
        enemyStates: enemyManager.enemies.map((e) => ({ s: e.state, a: e.alive, x: +e.position.x.toFixed(2), z: +e.position.z.toFixed(2) })),
        opponent: duel.opponent
          ? {
              name: duel.opponent.name,
              hp: duel.opponent.health,
              alive: duel.opponent.alive,
              x: +duel.opponent.position.x.toFixed(2),
              z: +duel.opponent.position.z.toFixed(2),
              hasAvatar: !!duel.avatar
            }
          : null,
        fov: camera.fov,
        ads: player.ads,
        weaponVisible: weaponView.models[ws.current].visible,
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        wave: director.waveNumber,
        totalWaves: director.totalWaves,
        wavePhase: director.phase,
        waveLabel: director.currentWave ? director.currentWave.label : '',
        enemiesPending: director.pendingCount,
        score: score.score,
        combo: score.combo,
        stamps: upgrades.owned.slice(),
        intermissionCards: intermissionCards.map((c) => c.id),
        grenades: {
          charges: grenades.charges,
          max: grenades.maxCharges(),
          recharge: grenades.rechargeRatio()
        },
        boss: (() => {
          const b = enemyManager.enemies.find((e) => e.type === 'boss' && e.alive)
          return b ? { hp: b.health, maxHp: b.maxHealth, phase: b.phase, rage: b.rage } : null
        })()
      }
    },
    start: () => startGame(),
    /**
     * 决斗入口 —— 只存在于开发构建。
     * 准备页上已经有「双人对战」按钮走真实路径了，保留这个钩子是为了让验收脚本
     * 能直接起局（不用先跑一遍整套邀请码交换）。
     * 不带参数默认单人，方便一条命令来回切模式验证 setSpawns 的重建。
     */
    startDuel: () => startGame(MODE.DUEL),
    /** 打开对战面板。必须走 netPanel.open()，只切屏会让面板停在上一次的状态上 */
    showNet: () => { ui.showScreen('net'); netPanel.open() },
    netPanel,
    get networkSession() { return networkSession },
    profile,
    faceOpponent: () => {
      const foe = duel.opponent
      if (!foe) return null
      const dx = foe.position.x - player.position.x
      const dz = foe.position.z - player.position.z
      player.yaw = Math.atan2(-dx, -dz)
      const dy = foe.position.y + 1.2 - (player.position.y + player.eyeHeight)
      player.pitch = Math.atan2(dy, Math.hypot(dx, dz))
      return { dx, dz, dist: Math.hypot(dx, dz) }
    },
    look: (yaw, pitch) => { player.yaw = yaw; player.pitch = pitch },
    teleport: (x, z, y = 0) => { player.position.set(x, y, z); player.velocity.set(0, 0, 0) },
    press: (code, down = true) => input.setKey(code, down),
    setAds: (on) => input.setAds(on),
    setFire: (on) => { if (on) input.pressFire(); else input.releaseFire() },
    fireOnce: () => { input.pressFire(); input.releaseFire() },
    reload: () => { if (networkActive) networkReload = true; return startReload(loadout.weaponState) },
    switchTo: (id) => selectWeapon(id),
    killEnemies: (n) => {
      let left = n
      for (const e of [...enemyManager.enemies]) {
        if (left <= 0) break
        if (!e.alive) continue
        const res = e.takeDamage(1000)
        if (res.died) {
          loadout.stats.kills += 1
          onEnemyKilled(e, 'body')
        }
        left -= 1
      }
      refreshEnemyHud()
    },
    /** 验收专用：清掉当前波的所有敌人与待刷队列，下一帧由导演推进到休整/胜利 */
    clearWave: () => {
      // 分裂豆会在死亡时补两只小墨滴，所以要用 while 反复清到场上真的没有活人
      let guard = 0
      while (enemyManager.aliveCount > 0 && guard++ < 30) {
        for (const e of [...enemyManager.enemies]) {
          if (!e.alive) continue
          const res = e.takeDamage(1000)
          if (res.died) {
            loadout.stats.kills += 1
            onEnemyKilled(e, 'body', { burst: true })
          }
        }
      }
      pendingSpawns.length = 0
      while (director.inFlight > 0) director.confirmSpawn()
      director.queue.length = 0
      director.spawned = director.total
      refreshEnemyHud()
      return true
    },
    throwGrenade: () => throwGrenade(),
    /** 验收专用：跳过刷怪预警，把当前波剩余队列一次刷到场上 */
    spawnRemaining: () => {
      if (match.mode !== MODE.SOLO) return false
      for (const p of pendingSpawns) enemyManager.spawn(p.type, p.point)
      pendingSpawns.length = 0
      while (director.inFlight > 0) director.confirmSpawn()
      while (director.queue.length > 0) {
        const type = director.queue.shift()
        const point = director.chooseSpawn(player.position, player.yaw)
        enemyManager.spawn(type, point)
        director.spawned += 1
      }
      refreshEnemyHud()
      return true
    },
    pickStamp: (index = 0) => {
      const card = intermissionCards[index]
      return card ? chooseStamp(card.id) : false
    },
    chooseStamp: (id) => chooseStamp(id),
    faceEnemy: (i = 0) => {
      const e = enemyManager.enemies[i]
      if (!e) return null
      const dx = e.position.x - player.position.x
      const dz = e.position.z - player.position.z
      player.yaw = Math.atan2(-dx, -dz)
      const dy = e.position.y + 1.2 - (player.position.y + player.eyeHeight)
      player.pitch = Math.atan2(dy, Math.hypot(dx, dz))
      return { dx, dz }
    },
    setGodMode: (on) => { godMode = !!on },
    /** 验收用：走真实的玩家受伤入口（伤害闪屏 / 失败判定），不依赖敌人命中率 */
    hurtPlayer: (amount = 10) => { enemyCtx.onPlayerHit(amount); return player.health },
    setState: (s) => { state = s },
    closeup: (i = 0, dist = 2.8) => {
      const e = enemyManager.enemies[i]
      if (!e) return null
      const fx = -Math.sin(e.yaw)
      const fz = -Math.cos(e.yaw)
      player.position.set(e.position.x + fx * dist, 0, e.position.z + fz * dist)
      player.velocity.set(0, 0, 0)
      const dx = e.position.x - player.position.x
      const dz = e.position.z - player.position.z
      player.yaw = Math.atan2(-dx, -dz)
      player.pitch = Math.atan2(e.position.y + 1.35 - (player.position.y + player.eyeHeight), Math.hypot(dx, dz))
      loadout.recoilPitch = 0
      loadout.recoilVel = 0
      return { x: player.position.x, z: player.position.z }
    },
    birdseye: (x = 2, y = 34, z = 40, tx = 0, tz = -6) => {
      state = STATE.PAUSED
      ui.showScreen('hud')
      camera.position.set(x, y, z)
      camera.lookAt(tx, 0, tz)
      camera.fov = 60
      camera.updateProjectionMatrix()
      return true
    },
    world,
    player,
    enemyManager,
    match,
    loadout,
    director,
    pickups,
    grenades,
    score,
    upgrades,
    weaponState: loadout.weaponState
  }
}
