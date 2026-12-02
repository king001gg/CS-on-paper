// 房主权威对战。只依赖 Transport 接口；Node 回环和 WebRTC 共用同一套模拟。
import { Player } from '../player.js'
import { Match, MODE, TEAM } from '../match.js'
import { createLoadout } from '../loadout.js'
import { createInputFrame } from '../input.js'
import { DUEL_SPAWNS } from '../world.js'
import { WEAPONS, WEAPON_ORDER, switchWeapon, startReload, canAim } from '../weapon-state.js'
import { msg, MSG } from './protocol.js'
import { CHANNEL, TRANSPORT_STATE } from './transport.js'

export const DUEL_GAME_VERSION = 'paper-duel-2'
export const DUEL_STEP = 1 / 60
export const INPUT_TIMEOUT = 0.35
export const PEER_TIMEOUT_MS = 15000
const ROLES = ['host', 'guest']
const finite = (n, lo, hi) => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi
const integer = (n, lo = 0, hi = 1e9) => Number.isSafeInteger(n) && n >= lo && n <= hi
const weapon = (id) => Object.hasOwn(WEAPONS, id)
const noOp = () => {}

/** 输入包不接受坐标、弹量或伤害。所有数值先校验再接触游戏对象。 */
export function validDuelInput(f) {
  return !!f && typeof f === 'object' && integer(f.seq, 1) &&
    finite(f.forward, -1, 1) && finite(f.right, -1, 1) &&
    finite(f.yaw, -Math.PI, Math.PI) && finite(f.pitch, -1.49, 1.49) &&
    typeof f.jump === 'boolean' && typeof f.ads === 'boolean' &&
    typeof f.fireHeld === 'boolean' && integer(f.fireSerial) && integer(f.reloadSerial) && weapon(f.weapon)
}

function validActor(s, role) {
  if (!s || s.id !== role || !finite(s.x, -120, 120) || !finite(s.y, -15, 45) ||
    !finite(s.z, -120, 120) || !finite(s.yaw, -Math.PI, Math.PI) ||
    !finite(s.pitch, -1.49, 1.49) || !finite(s.hp, 0, 100) ||
    !finite(s.vx, -50, 50) || !finite(s.vy, -50, 50) || !finite(s.vz, -50, 50) ||
    typeof s.ground !== 'boolean' || typeof s.ads !== 'boolean' || !weapon(s.weapon)) return false
  for (const id of WEAPON_ORDER) {
    const w = s.weapons?.[id]
    if (!w || !integer(w.ammo, 0, WEAPONS[id].magSize) ||
      !finite(w.cooldown, 0, 3) || !finite(w.reloadRemaining, 0, 3) || !finite(w.reloadTotal, 0, 3)) return false
  }
  return ['shots', 'hits', 'kills', 'headshots'].every((k) => integer(s.stats?.[k]))
}

function validSnapshot(s) {
  return !!s && integer(s.round, 1) && integer(s.seq, 1) && integer(s.tick) &&
    ['countdown', 'playing', 'ended'].includes(s.phase) && finite(s.countdown, 0, 3) &&
    finite(s.elapsed, 0, 86400) && (s.winner === null || ROLES.includes(s.winner)) &&
    Array.isArray(s.players) && s.players.length === 2 &&
    validActor(s.players[0], 'host') && validActor(s.players[1], 'guest')
}

export class DuelSession {
  constructor({ transport, world, countdown = 3, now = () => performance.now(),
    onStart = noOp, onEvent = noOp, onFinish = noOp, onDisconnect = noOp, onChange = noOp } = {}) {
    if (!transport || !world) throw new Error('对战需要已连接的传输与地图')
    this.transport = transport
    this.world = world
    this.isHost = transport.isHost
    this.role = this.isHost ? 'host' : 'guest'
    this.peer = this.isHost ? 'guest' : 'host'
    this.phase = 'waiting'
    this.round = 0
    this.ready = { host: false, guest: false }
    this.choices = { host: 'smg', guest: 'smg' }
    this.inputs = { host: null, guest: null }
    this.inputAge = { host: Infinity, guest: Infinity }
    this.usedFire = { host: 0, guest: 0 }
    this.usedReload = { host: 0, guest: 0 }
    this.localSeq = 0
    this.fireSerial = 0
    this.reloadSerial = 0
    this.tick = 0
    this.sequence = 0
    this.lastSequence = 0
    this.shotSequence = 0
    this.lastShot = 0
    this.elapsed = 0
    this.countdown = 0
    this.countdownLength = Math.max(0, Math.min(3, countdown))
    this.winner = null
    this.accumulator = 0
    this.sendTimer = 0
    this.snapshotTimer = 0
    this.now = now
    this.lastReceived = now()
    this.lastHeartbeat = now()
    this.closed = false
    this.onStart = onStart
    this.onEvent = onEvent
    this.onFinish = onFinish
    this.onDisconnect = onDisconnect
    this.onChange = onChange
    this.match = new Match({ world, mode: MODE.DUEL })
    this.players = {}
    this.loadouts = {}
    for (const [i, role] of ROLES.entries()) {
      const p = new Player(world, { id: role, name: i ? '挑战者' : '房主',
        team: i ? TEAM.B : TEAM.A, isLocal: role === this.role })
      p.reset(DUEL_SPAWNS[i])
      this.players[role] = p
      this.match.addPlayer(p)
      this.loadouts[role] = createLoadout(p, { world, match: this.match })
    }
    this.offMessage = transport.onMessage((m) => this.receive(m))
    this.offState = transport.onState((s) => {
      if (s === TRANSPORT_STATE.CLOSED || s === TRANSPORT_STATE.FAILED) this.disconnect('对手已离开或网络连接中断。')
    })
  }

  get local() { return this.players[this.role] }
  get opponent() { return this.players[this.peer] }
  get localLoadout() { return this.loadouts[this.role] }

  send(type, payload, reliable = true) {
    return this.transport.send(reliable ? CHANNEL.RELIABLE : CHANNEL.UNRELIABLE,
      msg(type, { g: DUEL_GAME_VERSION, round: this.round, ...payload }))
  }

  requestReady(id = 'smg') {
    if (this.closed || !['waiting', 'ended'].includes(this.phase) || !weapon(id) || this.ready[this.role]) return false
    this.choices[this.role] = id
    this.ready[this.role] = true
    this.send(MSG.ROUND, { action: 'ready', weapon: id })
    this.onChange(this)
    if (this.isHost && this.ready.host && this.ready.guest) this.beginRound()
    return true
  }

  receive(m) {
    if (this.closed) return
    if (typeof m.g === 'string' && m.g !== DUEL_GAME_VERSION) {
      this.disconnect('对方游戏版本不同，请双方刷新页面后重新连接。')
      return
    }
    if (m.g !== DUEL_GAME_VERSION) return
    if (m.t === MSG.BYE) { this.disconnect('对手已返回准备页。'); return }
    if (m.t === MSG.PING) { this.lastReceived = this.now(); this.send(MSG.PONG, {}); return }
    if (m.t === MSG.PONG) { this.lastReceived = this.now(); return }
    if (m.t === MSG.ROUND && m.action === 'ready' && this.isHost &&
      m.round === this.round && ['waiting', 'ended'].includes(this.phase) && weapon(m.weapon)) {
      this.lastReceived = this.now()
      this.choices.guest = m.weapon
      this.ready.guest = true
      this.onChange(this)
      if (this.ready.host) this.beginRound()
    } else if (m.t === MSG.ROUND && m.action === 'ready' && !this.isHost && m.round === this.round && weapon(m.weapon)) {
      this.lastReceived = this.now()
      this.ready.host = true
      this.onChange(this)
    } else if (m.t === MSG.ROUND && m.action === 'forfeit' && this.isHost && m.round === this.round &&
      ['playing', 'countdown'].includes(this.phase)) {
      this.lastReceived = this.now()
      this.endRound('host')
    } else if (m.t === MSG.ROUND && m.action === 'start' && !this.isHost &&
      validSnapshot(m.snapshot) && m.snapshot.round === this.round + 1 && m.round === m.snapshot.round) {
      this.round = m.snapshot.round
      this.lastSequence = 0
      this.lastShot = 0
      this.resetLocalInput()
      this.acceptSnapshot(m.snapshot)
      this.ready = { host: false, guest: false }
      this.onStart(this)
    } else if ((m.t === MSG.SNAPSHOT || (m.t === MSG.ROUND && ['end', 'state'].includes(m.action))) &&
      !this.isHost && m.round === this.round) {
      this.acceptSnapshot(m.snapshot)
    } else if (m.t === MSG.INPUT && this.isHost && m.round === this.round &&
      ['countdown', 'playing'].includes(this.phase) && validDuelInput(m.input)) {
      const prev = this.inputs.guest
      if (prev && (m.input.seq <= prev.seq || m.input.fireSerial < prev.fireSerial || m.input.reloadSerial < prev.reloadSerial)) return
      this.inputs.guest = { ...m.input }
      this.inputAge.guest = 0
      this.lastReceived = this.now()
    } else if (m.t === MSG.SHOT && !this.isHost && m.round === this.round &&
      integer(m.id, 1) && m.id > this.lastShot && ROLES.includes(m.shooter) && weapon(m.weapon) &&
      [m.origin, m.end].every((a) => Array.isArray(a) && a.length === 3 && a.every((n) => finite(n, -400, 400))) &&
      (m.target === null || ROLES.includes(m.target)) && finite(m.damage, 0, 200) && ['head', 'body', null].includes(m.part)) {
      this.lastReceived = this.now()
      this.lastShot = m.id
      this.onEvent(m, this)
    }
  }

  resetLocalInput() {
    this.localSeq = 0
    this.fireSerial = 0
    this.reloadSerial = 0
    this.sendTimer = 1
  }

  beginRound() {
    this.round++
    this.phase = this.countdownLength > 0 ? 'countdown' : 'playing'
    this.countdown = this.countdownLength
    this.elapsed = 0
    this.tick = 0
    this.sequence = 0
    this.shotSequence = 0
    this.winner = null
    this.accumulator = 0
    this.snapshotTimer = 0
    this.inputs = { host: null, guest: null }
    this.inputAge = { host: Infinity, guest: Infinity }
    this.usedFire = { host: 0, guest: 0 }
    this.usedReload = { host: 0, guest: 0 }
    this.ready = { host: false, guest: false }
    this.resetLocalInput()
    for (const [i, role] of ROLES.entries()) {
      this.players[role].reset(DUEL_SPAWNS[i])
      this.players[role].weaponId = this.choices[role]
      this.loadouts[role].reset(this.choices[role])
    }
    this.onStart(this)
    this.send(MSG.ROUND, { action: 'start', snapshot: this.snapshot() })
  }

  snapshot() {
    return { round: this.round, seq: ++this.sequence, tick: this.tick, phase: this.phase,
      countdown: this.countdown, elapsed: this.elapsed, winner: this.winner,
      players: ROLES.map((role) => {
        const p = this.players[role]
        const l = this.loadouts[role]
        return { id: role, x: p.position.x, y: p.position.y, z: p.position.z,
          vx: p.velocity.x, vy: p.velocity.y, vz: p.velocity.z,
          yaw: p.yaw, pitch: p.pitch, ground: p.onGround, ads: p.ads, hp: p.health,
          weapon: l.weaponState.current,
          weapons: Object.fromEntries(WEAPON_ORDER.map((id) => [id, { ...l.weaponState.weapons[id] }])),
          stats: { ...l.stats } }
      }) }
  }

  acceptSnapshot(s) {
    if (!validSnapshot(s) || s.round !== this.round || s.seq <= this.lastSequence ||
      (this.phase === 'ended' && s.phase !== 'ended' && this.lastSequence > 0)) return false
    const oldPhase = this.phase
    this.lastSequence = s.seq
    this.lastReceived = this.now()
    this.phase = s.phase
    this.tick = s.tick
    this.countdown = s.countdown
    this.elapsed = s.elapsed
    this.winner = s.winner
    for (const a of s.players) {
      const p = this.players[a.id]
      p.position.set(a.x, a.y, a.z)
      p.velocity.set(a.vx, a.vy, a.vz)
      Object.assign(p, { yaw: a.yaw, pitch: a.pitch, onGround: a.ground, ads: a.ads,
        health: a.hp, dead: a.hp <= 0, weaponId: a.weapon })
      const l = this.loadouts[a.id]
      l.weaponState.current = a.weapon
      for (const id of WEAPON_ORDER) Object.assign(l.weaponState.weapons[id], a.weapons[id])
      Object.assign(l.stats, a.stats)
    }
    if (oldPhase !== this.phase) this.onChange(this)
    if (this.phase === 'ended' && oldPhase !== 'ended') this.onFinish({ win: this.winner === this.role, winner: this.winner }, this)
    return true
  }

  update(dt, frame = null) {
    if (this.closed) return
    if (this.now() - this.lastReceived > PEER_TIMEOUT_MS) { this.disconnect('超过 15 秒没有收到对手的数据，请重新交换邀请码。'); return }
    const h = Math.max(0, Math.min(0.2, Number.isFinite(dt) ? dt : 0))
    if (this.now() - this.lastHeartbeat >= 1000) {
      this.lastHeartbeat = this.now()
      this.send(MSG.PING, {})
    }
    if (!['countdown', 'playing'].includes(this.phase)) return
    const f = frame || createInputFrame()
    const active = this.phase === 'playing'
    if (active && f.firePressed) this.fireSerial++
    if (active && f.reloadPressed) this.reloadSerial++
    const input = { seq: ++this.localSeq,
      forward: active ? f.forward || 0 : 0, right: active ? f.right || 0 : 0,
      jump: active && !!f.jump, ads: active && !!f.ads, fireHeld: active && !!f.fireHeld,
      fireSerial: this.fireSerial, reloadSerial: this.reloadSerial,
      yaw: f.yaw ?? this.local.yaw, pitch: f.pitch ?? this.local.pitch,
      weapon: weapon(f.weapon) ? f.weapon : this.local.weaponId }
    if (!validDuelInput(input)) return
    if (this.isHost) {
      this.inputs.host = input
      this.inputAge.host = 0
    } else {
      this.sendTimer += h
      if (this.sendTimer >= 1 / 30 || f.firePressed || f.reloadPressed) {
        this.sendTimer = 0
        this.send(MSG.INPUT, { input }, !!(f.firePressed || f.reloadPressed))
      }
      return
    }
    this.accumulator += h
    while (this.accumulator + 1e-9 >= DUEL_STEP && ['countdown', 'playing'].includes(this.phase)) {
      this.accumulator -= DUEL_STEP
      this.step(DUEL_STEP)
    }
    this.snapshotTimer += h
    if (this.snapshotTimer >= 1 / 20 && this.phase !== 'ended') {
      this.snapshotTimer = 0
      this.send(MSG.SNAPSHOT, { snapshot: this.snapshot() }, false)
    }
  }

  step(dt) {
    this.tick++
    if (this.phase === 'countdown') {
      this.countdown = Math.max(0, this.countdown - dt)
      if (this.countdown <= 1e-8) {
        this.countdown = 0
        this.phase = 'playing'
        this.onChange(this)
        this.send(MSG.ROUND, { action: 'state', snapshot: this.snapshot() })
      }
      return
    }
    this.elapsed += dt
    const frames = {}
    for (const role of ROLES) {
      this.inputAge[role] += dt
      const p = this.players[role]
      const l = this.loadouts[role]
      const f = this.inputs[role]
      frames[role] = createInputFrame()
      if (!f || this.inputAge[role] > INPUT_TIMEOUT || p.dead) {
        p.update(dt, frames[role])
        continue
      }
      p.yaw = f.yaw
      p.pitch = f.pitch
      switchWeapon(l.weaponState, f.weapon)
      if (f.reloadSerial > this.usedReload[role]) {
        this.usedReload[role] = f.reloadSerial
        startReload(l.weaponState)
      }
      frames[role] = { ...f, ads: f.ads && canAim(l.weaponState),
        firePressed: f.fireSerial > this.usedFire[role] }
      this.usedFire[role] = f.fireSerial
      p.update(dt, frames[role])
      p.weaponId = l.weaponState.current
    }
    for (const role of ROLES) {
      if (this.players[role].dead) continue
      this.loadouts[role].updateCombat(dt, frames[role], {
        onShot: (event) => this.shotEvent(role, event)
      })
    }
    const result = this.match.checkVictory()
    if (result?.over) {
      this.endRound(result.winner === TEAM.A ? 'host' : 'guest')
    }
  }

  endRound(winner) {
    if (!['playing', 'countdown'].includes(this.phase)) return
    this.winner = winner
    this.phase = 'ended'
    this.ready = { host: false, guest: false }
    this.send(MSG.ROUND, { action: 'end', snapshot: this.snapshot() })
    this.onFinish({ win: this.winner === this.role, winner: this.winner }, this)
  }

  forfeit() {
    if (this.closed || !['playing', 'countdown'].includes(this.phase)) return false
    if (this.isHost) this.endRound('guest')
    else this.send(MSG.ROUND, { action: 'forfeit' })
    return true
  }

  shotEvent(role, { weapon: id, origin, endPoint, shot }) {
    const event = { id: ++this.shotSequence, shooter: role, weapon: id,
      origin: origin.toArray(), end: endPoint.toArray(),
      target: shot.type === 'enemy' ? shot.enemy.id : null,
      part: shot.type === 'enemy' ? shot.part : null, damage: shot.damage || 0 }
    this.send(MSG.SHOT, event)
    this.onEvent(event, this)
  }

  disconnect(reason) {
    if (this.closed) return
    this.phase = 'disconnected'
    this.closed = true
    this.offMessage?.()
    this.offState?.()
    this.transport.close(reason)
    this.onDisconnect(reason, this)
  }

  dispose() {
    if (!this.closed) this.send(MSG.BYE, {})
    this.closed = true
    this.offMessage?.()
    this.offState?.()
  }
}
