import test from 'node:test'
import assert from 'node:assert/strict'
import { DuelSession, validDuelInput, DUEL_GAME_VERSION, INPUT_TIMEOUT, PEER_TIMEOUT_MS } from './duel-session.js'
import { createLoopbackPair, CHANNEL } from './transport.js'
import { msg, MSG } from './protocol.js'
import { PLAYER_SPAWN, buildLevel } from '../world.js'
import { WEAPONS, WEAPON_ORDER } from '../weapon-state.js'

const world = { solids: buildLevel().solids, playerSpawn: PLAYER_SPAWN }
const idle = (p, extra = {}) => ({ forward: 0, right: 0, yaw: p.yaw, pitch: p.pitch,
  jump: false, ads: false, fireHeld: false, firePressed: false, weapon: p.weaponId, ...extra })

function pair(t, opts = {}) {
  const [a, b] = createLoopbackPair(opts.link)
  const host = new DuelSession({ transport: a, world, countdown: 0, ...opts.host })
  const guest = new DuelSession({ transport: b, world, ...opts.guest })
  t.after(() => { host.dispose(); guest.dispose(); a.close(); b.close() })
  return { host, guest, a, b }
}

function advance(host, guest, seconds, hFrame = {}, gFrame = {}) {
  for (let i = 0; i < Math.ceil(seconds * 60); i++) {
    guest.update(1 / 60, idle(guest.local, gFrame))
    host.update(1 / 60, idle(host.local, hFrame))
  }
}

test('对战双方准备后同时开局，角色、出生点与武器一致', (t) => {
  let starts = 0
  const { host, guest } = pair(t, { guest: { onStart: () => starts++ } })
  assert.equal(host.requestReady('sniper'), true)
  assert.equal(host.phase, 'waiting')
  assert.equal(guest.requestReady('smg'), true)
  assert.equal(starts, 1)
  assert.equal(host.phase, 'playing')
  assert.equal(guest.phase, 'playing')
  assert.equal(host.round, guest.round)
  assert.equal(guest.opponent.weaponId, 'sniper')
  assert.deepEqual(host.local.position.toArray(), guest.opponent.position.toArray())
  assert.notDeepEqual(host.local.position.toArray(), guest.local.position.toArray())
})

test('房主推进挑战者移动，并把权威位置和碰撞结果同步回来', (t) => {
  const { host, guest } = pair(t)
  host.requestReady(); guest.requestReady()
  const before = host.opponent.position.clone()
  advance(host, guest, 1, {}, { forward: 1 })
  assert.ok(before.distanceTo(host.opponent.position) > 1)
  advance(host, guest, 0.2)
  assert.ok(host.opponent.position.distanceTo(guest.local.position) < 0.1)
})

test('畸形输入、旧序号与对手伪造快照不能改写权威位置和血量', (t) => {
  const { host, guest, b } = pair(t)
  host.requestReady(); guest.requestReady()
  const p = host.opponent.position.clone()
  const f = { seq: 10, forward: 0, right: 0, yaw: 0, pitch: 0,
    jump: false, ads: false, fireHeld: false, fireSerial: 0, reloadSerial: 0, weapon: 'smg' }
  const send = (input) => b.send(CHANNEL.RELIABLE, msg(MSG.INPUT, { g: DUEL_GAME_VERSION, round: 1, input }))
  send({ ...f, forward: 999, x: 100, hp: 999 })
  assert.equal(host.inputs.guest, null)
  send(f)
  send({ ...f, seq: 9, forward: 1 })
  assert.equal(host.inputs.guest.seq, 10)
  assert.equal(host.inputs.guest.forward, 0)
  b.send(CHANNEL.RELIABLE, msg(MSG.SNAPSHOT, { g: DUEL_GAME_VERSION, round: 1, snapshot: { hp: 0 } }))
  assert.deepEqual(host.opponent.position.toArray(), p.toArray())
  assert.equal(host.local.health, 100)
  assert.equal(validDuelInput({ ...f, yaw: NaN }), false)
  assert.equal(validDuelInput({ ...f, weapon: '__proto__' }), false)
})

test('挑战者断续发包后，过期的移动和连射会自动释放', (t) => {
  const { host, guest } = pair(t)
  host.requestReady(); guest.requestReady()
  guest.update(0.04, idle(guest.local, { forward: 1, fireHeld: true }))
  for (let i = 0; i < 90; i++) host.update(1 / 60, idle(host.local))
  assert.ok(host.inputAge.guest > INPUT_TIMEOUT)
  assert.ok(Math.abs(host.opponent.velocity.x) < 0.01 && Math.abs(host.opponent.velocity.z) < 0.01)
  assert.ok(host.loadouts.guest.stats.shots <= 5)
})

test('挑战者的子弹击中房主，伤害和胜负由房主广播且双方一致', (t) => {
  let hostResult, guestResult
  const { host, guest } = pair(t, { host: { onFinish: (r) => { hostResult = r } }, guest: { onFinish: (r) => { guestResult = r } } })
  host.requestReady(); guest.requestReady('sniper')
  // 西侧直道，身体无遮挡。两边的角色均使用真实的 Player 与射线判定。
  host.players.host.reset({ x: -19, z: 0 })
  host.players.guest.reset({ x: -19, z: 6 })
  host.send(MSG.SNAPSHOT, { snapshot: host.snapshot() })
  const pitch = Math.atan2(0.79 - 1.68, 6)
  guest.update(1 / 60, idle(guest.local, { yaw: 0, pitch, ads: true, firePressed: true }))
  host.update(1 / 60, idle(host.local))
  assert.equal(host.local.health, 0)
  assert.equal(guest.opponent.health, 0)
  assert.equal(hostResult.win, false)
  assert.equal(guestResult.win, true)
  assert.equal(host.winner, guest.winner)
  assert.equal(guest.localLoadout.stats.kills, 1)
})

test('输入重发不重复消费狙击开火边沿，换弹和切枪保持双端一致', (t) => {
  const { host, guest, b } = pair(t)
  host.requestReady('sniper'); guest.requestReady('sniper')
  const frame = idle(guest.local, { firePressed: true })
  guest.update(1 / 60, frame)
  const first = { ...host.inputs.guest }
  host.update(1 / 60, idle(host.local))
  for (let i = 0; i < 90; i++) {
    b.send(CHANNEL.RELIABLE, msg(MSG.INPUT, { g: DUEL_GAME_VERSION, round: 1, input: { ...first, seq: first.seq + i + 1 } }))
    host.update(1 / 60, idle(host.local))
  }
  assert.equal(host.loadouts.guest.stats.shots, 1)
  // 新会话正常输入，不受上面故意抬高序号的重发夹具影响。
  host.inputs.guest = null
  advance(host, guest, 0.1, {}, { reloadPressed: true })
  advance(host, guest, 2.5)
  assert.equal(host.loadouts.guest.weaponState.weapons.sniper.ammo, 5)
  assert.equal(guest.localLoadout.weaponState.weapons.sniper.ammo, 5)
  advance(host, guest, 0.7, {}, { weapon: 'smg' })
  assert.equal(host.opponent.weaponId, 'smg')
  assert.equal(guest.local.weaponId, 'smg')
})

test('只有双方再次准备才重开，旧回合包不能击穿新回合', (t) => {
  const { host, guest, b } = pair(t)
  host.requestReady(); guest.requestReady()
  host.opponent.takeDamage(100)
  advance(host, guest, 0.1)
  assert.equal(guest.phase, 'ended')
  host.requestReady()
  assert.equal(host.phase, 'ended')
  guest.requestReady()
  assert.equal(host.round, 2)
  assert.equal(guest.round, 2)
  assert.equal(guest.local.health, 100)
  b.send(CHANNEL.RELIABLE, msg(MSG.INPUT, { g: DUEL_GAME_VERSION, round: 1, input: {
    seq: 99, forward: 1, right: 0, yaw: 0, pitch: 0, jump: false, ads: false,
    fireHeld: true, fireSerial: 99, reloadSerial: 99, weapon: 'sniper' } }))
  assert.equal(host.inputs.guest, null)
  assert.equal(host.localLoadout.stats.shots, 0)
})

test('开局倒计时期间无法移动或开火，倒计时后双方进入交战', (t) => {
  const { host, guest } = pair(t, { host: { countdown: 0.25 } })
  host.requestReady(); guest.requestReady()
  const p = host.local.position.clone()
  advance(host, guest, 0.15, { forward: 1, firePressed: true })
  assert.equal(host.phase, 'countdown')
  assert.equal(host.localLoadout.stats.shots, 0)
  assert.deepEqual(host.local.position.toArray(), p.toArray())
  advance(host, guest, 0.25)
  assert.equal(host.phase, 'playing')
  assert.equal(guest.phase, 'playing')
})

test('挑战者认输的胜负由房主统一广播', (t) => {
  const { host, guest } = pair(t)
  host.requestReady(); guest.requestReady()
  assert.equal(guest.forfeit(), true)
  assert.equal(host.phase, 'ended')
  assert.equal(guest.phase, 'ended')
  assert.equal(host.winner, 'host')
  assert.equal(guest.winner, 'host')
  assert.equal(guest.forfeit(), false)
})

test('挑战者拒绝损坏和乱序快照，并去重可靠射击事件', (t) => {
  let events = 0
  const { host, guest, a } = pair(t, { guest: { onEvent: () => events++ } })
  host.requestReady(); guest.requestReady()
  const before = guest.local.position.clone()
  const broken = host.snapshot()
  broken.players[1].x = Infinity
  host.send(MSG.SNAPSHOT, { snapshot: broken })
  assert.deepEqual(guest.local.position.toArray(), before.toArray())
  const valid = host.snapshot()
  host.send(MSG.SNAPSHOT, { snapshot: valid })
  const old = { ...valid, seq: valid.seq - 1 }
  old.players[1].x = 19
  host.send(MSG.SNAPSHOT, { snapshot: old })
  assert.deepEqual(guest.local.position.toArray(), before.toArray())
  const event = msg(MSG.SHOT, { g: DUEL_GAME_VERSION, round: 1, id: 1,
    shooter: 'guest', weapon: 'smg', origin: [0, 1, 0], end: [0, 1, 2], target: null, part: null, damage: 0 })
  a.send(CHANNEL.RELIABLE, event)
  a.send(CHANNEL.RELIABLE, event)
  assert.equal(events, 1)
})

test('低帧率下心跳跟随真实时间，不依赖受限的游戏步长', (t) => {
  let clock = 0
  const { host, a } = pair(t, { host: { now: () => clock }, guest: { now: () => clock } })
  const sent = a.stats.sent
  clock = 2000
  host.update(0.001)
  assert.ok(a.stats.sent > sent)
  assert.equal(host.lastReceived, 2000)
  assert.equal(host.phase, 'waiting')
})

test('关闭会话通知对手，并且心跳超时有明确退出路径', (t) => {
  let reason = ''
  let clock = 0
  const { host, guest } = pair(t, { host: { now: () => clock }, guest: { onDisconnect: (s) => { reason = s } } })
  host.dispose()
  assert.equal(guest.phase, 'disconnected')
  assert.match(reason, /准备页/)
  const p = pair(t, { host: { now: () => clock } })
  clock = PEER_TIMEOUT_MS + 1
  p.host.update(0.1)
  assert.equal(p.host.phase, 'disconnected')
})

test('80ms 延迟与不可靠丢包下双方状态最终收敛', async (t) => {
  const { host, guest } = pair(t, { link: { latencyMs: 40, jitterMs: 8, lossRate: 0.1 } })
  host.requestReady(); guest.requestReady()
  await new Promise((r) => setTimeout(r, 110))
  assert.equal(guest.phase, 'playing')
  for (let i = 0; i < 20; i++) {
    guest.update(1 / 30, idle(guest.local, { forward: i < 8 ? 1 : 0 }))
    host.update(1 / 30, idle(host.local))
    await new Promise((r) => setTimeout(r, 12))
  }
  for (let i = 0; i < 20; i++) {
    guest.update(1 / 30, idle(guest.local))
    host.update(1 / 30, idle(host.local))
    await new Promise((r) => setTimeout(r, 12))
  }
  host.send(MSG.SNAPSHOT, { snapshot: host.snapshot() })
  await new Promise((r) => setTimeout(r, 60))
  assert.ok(host.opponent.position.distanceTo(guest.local.position) < 0.02)
  assert.equal(host.opponent.health, guest.local.health)
})

for (const role of ['host', 'guest']) {
  for (const part of ['body', 'head']) {
    test(`近战 ${role} ${part} 由房主权威结算，双端伤害、攻击事件和三件武器快照一致`, (t) => {
      const hostEvents = []
      const guestEvents = []
      const { host, guest } = pair(t, { host: { onEvent: (e) => hostEvents.push(e) }, guest: { onEvent: (e) => guestEvents.push(e) } })
      host.requestReady('knife'); guest.requestReady('knife')
      assert.equal(host.phase, 'playing')
      assert.equal(guest.phase, 'playing')
      host.players.host.reset({ x: -19, z: 0, yaw: Math.PI })
      host.players.guest.reset({ x: -19, z: 1.8, yaw: 0 })
      host.send(MSG.SNAPSHOT, { snapshot: host.snapshot() })
      const pitch = Math.atan2((part === 'head' ? 1.55 : 0.79) - host.players[role].eyeY, 1.8)
      const swing = { pitch, weapon: 'knife', ads: true, firePressed: true, fireHeld: true }
      guest.update(1 / 60, idle(guest.local, role === 'guest' ? swing : {}))
      host.update(1 / 60, idle(host.local, role === 'host' ? swing : {}))
      host.send(MSG.SNAPSHOT, { snapshot: host.snapshot() })
      const victim = role === 'host' ? 'guest' : 'host'
      const damage = part === 'head' ? 90 : 55
      assert.equal(host.players[victim].health, 100 - damage)
      assert.equal(guest.players[victim].health, 100 - damage)
      assert.equal(host.players[role].ads, false, '持刀输入不能造成瞄准减速')
      assert.equal(guest.players[role].ads, false)
      assert.equal(hostEvents.length, 1)
      assert.equal(guestEvents.length, 1)
      for (const event of [hostEvents[0], guestEvents[0]]) {
        assert.equal(event.shooter, role)
        assert.equal(event.weapon, 'knife')
        assert.equal(event.target, victim)
        assert.equal(event.part, part)
        assert.equal(event.damage, damage)
      }
      for (const actor of ['host', 'guest']) {
        assert.deepEqual(Object.keys(host.loadouts[actor].weaponState.weapons), WEAPON_ORDER)
        assert.deepEqual(guest.loadouts[actor].weaponState.weapons, host.loadouts[actor].weaponState.weapons)
        assert.deepEqual(guest.loadouts[actor].stats, host.loadouts[actor].stats)
      }
      assert.equal(host.loadouts[role].weaponState.weapons.knife.ammo, 0)
      assert.equal(host.loadouts[role].stats.shots, 1)
      assert.equal(host.loadouts[role].stats.hits, 1)
    })
  }
}

test('联机切刀先完成动画，连续攻击输入受 0.55 秒冷却限制，第二刀胜负双端一致', (t) => {
  const events = []
  const { host, guest } = pair(t, { guest: { onEvent: (e) => events.push(e) } })
  host.requestReady(); guest.requestReady()
  advance(host, guest, WEAPONS.knife.switchTime + 0.1, {}, { weapon: 'knife' })
  assert.equal(host.loadouts.guest.weaponState.current, 'knife')
  assert.equal(host.loadouts.guest.weaponState.switchTimer, 0, '先等真实切换动画完成，再攻击')
  host.players.host.reset({ x: -19, z: 0 })
  host.players.guest.reset({ x: -19, z: 1.8 })
  host.send(MSG.SNAPSHOT, { snapshot: host.snapshot() })
  const swing = { weapon: 'knife', yaw: 0, pitch: Math.atan2(0.79 - 1.68, 1.8), firePressed: true, fireHeld: true }
  advance(host, guest, 1 / 60, {}, swing)
  assert.equal(host.local.health, 45)
  advance(host, guest, 0.5, {}, swing)
  assert.equal(host.local.health, 45)
  assert.equal(host.loadouts.guest.stats.shots, 1)
  assert.equal(events.length, 1)
  advance(host, guest, 0.1, {}, swing)
  assert.equal(host.local.health, 0)
  assert.equal(guest.opponent.health, 0)
  assert.deepEqual(events.map((e) => e.damage), [55, 45])
  assert.equal(host.phase, 'ended')
  assert.equal(guest.phase, 'ended')
  assert.equal(host.winner, 'guest')
  assert.equal(guest.winner, 'guest')
  assert.equal(guest.localLoadout.stats.kills, 1)
})

test('三件武器权威快照不可省略纸刃，也不接受纸刃伪造弹量', (t) => {
  const { host, guest } = pair(t)
  host.requestReady('knife'); guest.requestReady('knife')
  const before = guest.lastSequence
  const missing = host.snapshot()
  delete missing.players[1].weapons.knife
  assert.equal(guest.acceptSnapshot(missing), false)
  const invalidAmmo = host.snapshot()
  invalidAmmo.players[1].weapons.knife.ammo = 1
  assert.equal(guest.acceptSnapshot(invalidAmmo), false)
  assert.equal(guest.lastSequence, before)
  const valid = host.snapshot()
  valid.players[1].weapons.smg.ammo = 23
  valid.players[1].weapons.sniper.cooldown = 0.9
  valid.players[1].weapons.knife.cooldown = 0.37
  assert.equal(guest.acceptSnapshot(valid), true)
  for (const id of WEAPON_ORDER) assert.deepEqual(guest.localLoadout.weaponState.weapons[id], valid.players[1].weapons[id])
  assert.equal(guest.local.weaponId, 'knife')
})

test('旧版双武器客户端收到明确的版本不兼容提示', (t) => {
  let reason = ''
  const { host, b } = pair(t, { host: { onDisconnect: (value) => { reason = value } } })
  assert.equal(DUEL_GAME_VERSION, 'paper-duel-2')
  b.send(CHANNEL.RELIABLE, msg(MSG.ROUND, { g: 'paper-duel-1', round: 0, action: 'ready', weapon: 'smg' }))
  assert.equal(host.phase, 'disconnected')
  assert.match(reason, /版本不同/)
  assert.match(reason, /双方刷新/)
})
