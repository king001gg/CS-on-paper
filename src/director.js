// 纸上交锋 · PAPER STRIKE —— 波次导演（纯逻辑，可在 Node 里验证）
//
// 导演只回答四件事：这一波长什么样、什么时候刷怪、这一波什么时候算清完、
// 整局什么时候结束。它不碰 Three.js，也不直接 new Enemy —— 刷怪以事件的形式
// 交给 main.js，主循环确认生成了再回调 confirmSpawn()。这样「0.7 秒刷怪预警」
// 期间不会被误判成清波。
//
// 胜负判定必须走这里，而不是继续用 Match 的「敌人清零即胜利」：
// 波次之间 aliveCount 同样是 0，旧规则会提前宣布胜利。

export const RUN_WAVES = [
  {
    id: 1,
    label: '试探',
    entries: [{ type: 'grunt', count: 4 }]
  },
  {
    id: 2,
    label: '增援',
    entries: [
      { type: 'grunt', count: 3 },
      { type: 'rusher', count: 2 }
    ]
  },
  {
    id: 3,
    label: '交叉火力',
    entries: [
      { type: 'grunt', count: 2 },
      { type: 'rusher', count: 2 },
      { type: 'marksman', count: 2 }
    ]
  },
  {
    id: 4,
    label: '消耗',
    // 首次上盾卫与墨滴：一个逼你换角度，一个死后分裂
    entries: [
      { type: 'grunt', count: 1 },
      { type: 'shield', count: 1 },
      { type: 'rusher', count: 1 },
      { type: 'splitter', count: 1 },
      { type: 'marksman', count: 1 }
    ]
  },
  {
    id: 5,
    label: '墨潮',
    // 人数最多、同屏上限提高到 6、刷怪间隔缩短到 1 秒
    entries: [
      { type: 'grunt', count: 2 },
      { type: 'shield', count: 1 },
      { type: 'rusher', count: 2 },
      { type: 'splitter', count: 2 },
      { type: 'marksman', count: 2 }
    ],
    maxAlive: 6,
    spawnInterval: 1.0
  },
  {
    id: 6,
    label: '墨水瓶大王',
    // Boss 波：先刷 Boss，再补三个护卫；Boss 在 66%/33% 血线召唤小墨滴
    entries: [
      { type: 'boss', count: 1 },
      { type: 'shield', count: 1 },
      { type: 'splitter', count: 1 },
      { type: 'marksman', count: 1 }
    ],
    maxAlive: 4,
    spawnInterval: 1.4
  }
]

export const DEFAULT_SPAWN_INTERVAL = 1.35
export const DEFAULT_FIRST_SPAWN_DELAY = 0.6
export const DEFAULT_MIN_SPAWN_DISTANCE = 12
export const DEFAULT_MAX_ALIVE = 5

export class WaveDirector {
  constructor({
    waves = RUN_WAVES,
    spawnPoints = [],
    maxAlive = DEFAULT_MAX_ALIVE,
    rng = Math.random,
    spawnInterval = DEFAULT_SPAWN_INTERVAL,
    firstSpawnDelay = DEFAULT_FIRST_SPAWN_DELAY,
    minSpawnDistance = DEFAULT_MIN_SPAWN_DISTANCE
  } = {}) {
    this.waves = waves
    this.spawnPoints = spawnPoints
    this.maxAlive = maxAlive
    this.rng = rng
    this.spawnInterval = Math.max(0.05, spawnInterval)
    this.firstSpawnDelay = Math.max(0, firstSpawnDelay)
    this.minSpawnDistance = minSpawnDistance
    this.reset()
  }

  reset() {
    this.waveIndex = 0
    this.phase = 'idle' // idle | fighting | intermission | won
    this.queue = []
    this.total = 0
    this.spawned = 0
    this.inFlight = 0
    this.spawnTimer = 0
    this.waveMaxAlive = this.maxAlive
    this.waveSpawnInterval = this.spawnInterval
  }

  start() {
    this.reset()
    this._beginWave()
    return this.snapshot()
  }

  _beginWave() {
    const wave = this.waves[this.waveIndex]
    this.queue = []
    for (const entry of wave.entries) {
      for (let i = 0; i < entry.count; i++) this.queue.push(entry.type)
    }
    this.total = this.queue.length
    this.spawned = 0
    this.inFlight = 0
    this.spawnTimer = this.firstSpawnDelay
    // 单波可以覆写同屏上限与刷怪间隔（第 5 波「墨潮」就是靠这个提速）
    this.waveMaxAlive = Math.max(1, wave.maxAlive ?? this.maxAlive)
    this.waveSpawnInterval = Math.max(0.05, wave.spawnInterval ?? this.spawnInterval)
    this.phase = 'fighting'
  }

  get currentWave() {
    return this.waves[this.waveIndex] || null
  }

  get waveNumber() {
    return this.waveIndex + 1
  }

  get totalWaves() {
    return this.waves.length
  }

  get pendingCount() {
    return this.queue.length + this.inFlight
  }

  get isFighting() {
    return this.phase === 'fighting'
  }

  get isIntermission() {
    return this.phase === 'intermission'
  }

  get isWon() {
    return this.phase === 'won'
  }

  /** 主循环确认「预警结束、敌人已生成」后调用；波次完成判定等它归零 */
  confirmSpawn() {
    if (this.inFlight > 0) this.inFlight -= 1
    return this.inFlight
  }

  /** 选完印章后进入下一波。不在 intermission 状态时返回 false。 */
  beginNextWave() {
    if (this.phase !== 'intermission') return false
    if (this.waveIndex >= this.waves.length - 1) {
      this.phase = 'won'
      return false
    }
    this.waveIndex += 1
    this._beginWave()
    return true
  }

  /**
   * 推进刷怪与波次判定。返回本帧发生的事件：
   *   { type: 'spawn', enemyType, point }
   *   { type: 'intermission', wave, nextWave }
   *   { type: 'won', wave }
   *
   * ctx.aliveCount 由主循环传入；ctx.playerPosition / ctx.playerYaw 只用于
   * 挑一个离玩家远一点、尽量不在正前方的出生点。
   */
  update(dt, ctx = {}) {
    const events = []
    if (this.phase !== 'fighting') return events
    if (dt < 0) dt = 0

    const alive = Math.max(0, ctx.aliveCount || 0)
    const player = ctx.playerPosition || { x: 0, z: 0 }
    const yaw = ctx.playerYaw ?? 0

    this.spawnTimer -= dt
    // 同时受「同屏上限」和「一波总预算」约束。
    // 用一个很小的守卫防止 spawnInterval 异常时死循环。
    let guard = 0
    while (
      this.queue.length > 0 &&
      alive + this.inFlight < this.waveMaxAlive &&
      this.spawnTimer <= 0 &&
      guard++ < 64
    ) {
      const enemyType = this.queue.shift()
      const point = this.chooseSpawn(player, yaw)
      this.spawned += 1
      this.inFlight += 1
      this.spawnTimer += this.waveSpawnInterval
      events.push({ type: 'spawn', enemyType, point })
    }

    if (this.spawned >= this.total && this.inFlight === 0 && alive === 0) {
      if (this.waveIndex >= this.waves.length - 1) {
        this.phase = 'won'
        events.push({ type: 'won', wave: this.waveNumber })
      } else {
        this.phase = 'intermission'
        events.push({ type: 'intermission', wave: this.waveNumber, nextWave: this.waveNumber + 1 })
      }
    }
    return events
  }

  /**
   * 出生点选择：优先距离玩家 >= minSpawnDistance，且不在正前方 70° 内；
   * 都不满足时退而求其次，至少不要原地刷脸。
   */
  chooseSpawn(player = { x: 0, z: 0 }, yaw = 0) {
    const points = this.spawnPoints
    if (!points.length) return { x: 0, z: 0 }

    const fx = -Math.sin(yaw)
    const fz = -Math.cos(yaw)
    const px = player.x || 0
    const pz = player.z || 0

    const far = points.filter((p) => Math.hypot(p.x - px, p.z - pz) >= this.minSpawnDistance)
    const pool = far.length ? far : points

    const behind = pool.filter((p) => {
      const dx = p.x - px
      const dz = p.z - pz
      const d = Math.hypot(dx, dz) || 1
      return (dx / d) * fx + (dz / d) * fz < 0.35
    })
    const candidates = behind.length ? behind : pool
    const picked = candidates[Math.floor(this.rng() * candidates.length) % candidates.length]
    return { ...picked }
  }

  snapshot() {
    return {
      wave: this.waveNumber,
      totalWaves: this.totalWaves,
      label: this.currentWave ? this.currentWave.label : '',
      phase: this.phase,
      spawned: this.spawned,
      total: this.total,
      pending: this.pendingCount,
      inFlight: this.inFlight,
      maxAlive: this.waveMaxAlive
    }
  }
}
