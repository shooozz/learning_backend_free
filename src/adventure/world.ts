/**
 * Мир приключения: карта, движение, враги. Чистая логика без three.js —
 * её же использует scripts/validate-adventure.ts, проверяя проходимость.
 *
 * Символы карты:
 *   .  пол            #  колонна         пробел  пустота (падение)
 *   S  старт          E  выход           c  кристалл
 *   1 2  терминалы    a b  плитки, которые появятся после решения
 *   A B  барьеры, которые после решения исчезнут
 *   d f  трассы дронов (игрок по ним не ходит)
 *   P Q  якоря для декораций терминалов
 */
export interface Point {
  x: number
  y: number
}

export interface EnemySpec {
  id: string
  path: [number, number][]
  speed?: number
  /** Замечает игрока и гонится за ним */
  hunter?: boolean
}

export interface MapSpec {
  map: string[]
  enemies: EnemySpec[]
}

export interface Enemy extends Point {
  id: string
  spec: EnemySpec
  leg: number
  stunned: number
  alive: boolean
}

export interface Player extends Point {
  /** Куда смотрит, радианы */
  angle: number
  hearts: number
  dash: number
  dashX: number
  dashY: number
  dashCooldown: number
  pulseCooldown: number
  /** Неуязвимость после удара */
  safe: number
  falling: number
  moving: boolean
}

export interface World {
  spec: MapSpec
  opened: Set<string>
  crystals: Set<string>
  player: Player
  checkpoint: Point
  enemies: Enemy[]
}

export interface Input {
  x: number
  y: number
  dash: boolean
  pulse: boolean
}

export type WorldEvent = 'crystal' | 'hurt' | 'fall' | 'respawn' | 'dash' | 'pulse' | 'exit'

export const MAX_HEARTS = 3
const SPEED = 4.6
const RADIUS = 0.28
// Рывок ≈ 2 клетки: перелететь одну пустую и встать на островок, не дальше
export const DASH_SECONDS = 0.16
export const DASH_SPEED = 13
export const DASH_COOLDOWN = 0.9
export const PULSE_COOLDOWN = 4
export const PULSE_RADIUS = 3
const FALL_SECONDS = 0.7

export const cellAt = (spec: MapSpec, x: number, y: number): string => spec.map[y]?.[x] ?? ' '

export function findCells(map: string[], char: string): [number, number][] {
  return map.flatMap((row, y) => [...row].flatMap((c, x) => (c === char ? [[x, y] as [number, number]] : [])))
}

export type Ground = 'floor' | 'solid' | 'void'

export function groundAt(spec: MapSpec, opened: ReadonlySet<string>, x: number, y: number): Ground {
  const c = cellAt(spec, x, y)
  if ('.SEc'.includes(c) && c !== '') return 'floor'
  if (c === 'a' || c === 'b') return opened.has(c) ? 'floor' : 'void'
  if (c === 'A' || c === 'B') return opened.has(c) ? 'floor' : 'solid'
  if (c === '#' || c === '1' || c === '2') return 'solid'
  return 'void'
}

const spawnEnemies = (spec: MapSpec, dead: ReadonlySet<string>): Enemy[] =>
  spec.enemies.map((e) => ({
    id: e.id,
    spec: e,
    x: e.path[0][0],
    y: e.path[0][1],
    leg: 1 % e.path.length,
    stunned: 0,
    alive: !dead.has(e.id),
  }))

export function createWorld(
  spec: MapSpec,
  opened: Iterable<string> = [],
  takenCrystals: ReadonlySet<string> = new Set(),
  dead: ReadonlySet<string> = new Set(),
): World {
  const [sx, sy] = findCells(spec.map, 'S')[0]
  return {
    spec,
    opened: new Set(opened),
    crystals: new Set(findCells(spec.map, 'c').map(([x, y]) => `${x},${y}`).filter((k) => !takenCrystals.has(k))),
    checkpoint: { x: sx, y: sy },
    enemies: spawnEnemies(spec, dead),
    player: {
      x: sx, y: sy, angle: 0, hearts: MAX_HEARTS, dash: 0, dashX: 0, dashY: 0,
      dashCooldown: 0, pulseCooldown: 0, safe: 0, falling: 0, moving: false,
    },
  }
}

/** Мешает ли твёрдая клетка стоять в точке: круг против квадратов сетки */
function blocked(world: World, x: number, y: number): boolean {
  for (let cy = Math.round(y) - 1; cy <= Math.round(y) + 1; cy += 1) {
    for (let cx = Math.round(x) - 1; cx <= Math.round(x) + 1; cx += 1) {
      if (groundAt(world.spec, world.opened, cx, cy) !== 'solid') continue
      const dx = Math.max(Math.abs(x - cx) - 0.5, 0)
      const dy = Math.max(Math.abs(y - cy) - 0.5, 0)
      if (dx * dx + dy * dy < RADIUS * RADIUS) return true
    }
  }
  return false
}

function move(world: World, dx: number, dy: number): void {
  const p = world.player
  // По осям отдельно — вдоль стены скользим, а не застреваем
  if (!blocked(world, p.x + dx, p.y)) p.x += dx
  if (!blocked(world, p.x, p.y + dy)) p.y += dy
}

/** Стоит ли игрок хоть краем на плитке: прощаем полступни за кромкой */
function supported(world: World): boolean {
  const { x, y } = world.player
  const m = 0.18
  return [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]].some(
    ([ox, oy]) => groundAt(world.spec, world.opened, Math.round(x + ox), Math.round(y + oy)) !== 'void',
  )
}

function respawn(world: World): void {
  const p = world.player
  p.x = world.checkpoint.x
  p.y = world.checkpoint.y
  p.dash = 0
  p.falling = 0
  p.safe = 1.6
  if (p.hearts <= 0) p.hearts = MAX_HEARTS
}

function stepEnemy(world: World, enemy: Enemy, dt: number): void {
  if (!enemy.alive) return
  if (enemy.stunned > 0) {
    enemy.stunned -= dt
    return
  }
  const speed = enemy.spec.speed ?? 1.8
  const p = world.player
  let [tx, ty] = enemy.spec.path[enemy.leg]
  let pace = speed
  const chase = enemy.spec.hunter && p.falling <= 0 && Math.hypot(p.x - enemy.x, p.y - enemy.y) < 4.2
  if (chase) {
    tx = p.x
    ty = p.y
    pace = speed * 1.35
  }
  const dx = tx - enemy.x
  const dy = ty - enemy.y
  const distance = Math.hypot(dx, dy)
  if (distance < 0.06) {
    if (!chase) enemy.leg = (enemy.leg + 1) % enemy.spec.path.length
    return
  }
  const k = Math.min(distance, pace * dt) / distance
  const nx = enemy.x + dx * k
  const ny = enemy.y + dy * k
  // Охотник не выходит за пределы платформы — на мосту игрок в безопасности
  if (chase && !'.SEc'.includes(cellAt(world.spec, Math.round(nx), Math.round(ny)).trim() || '?')) return
  enemy.x = nx
  enemy.y = ny
}

export function stepWorld(world: World, input: Input, dt: number): WorldEvent[] {
  const events: WorldEvent[] = []
  const p = world.player
  p.dashCooldown = Math.max(0, p.dashCooldown - dt)
  p.pulseCooldown = Math.max(0, p.pulseCooldown - dt)
  p.safe = Math.max(0, p.safe - dt)
  for (const enemy of world.enemies) stepEnemy(world, enemy, dt)

  if (p.falling > 0) {
    p.falling -= dt
    if (p.falling <= 0) {
      p.hearts -= 1
      respawn(world)
      events.push('respawn')
    }
    return events
  }

  const length = Math.hypot(input.x, input.y)
  p.moving = length > 0.15
  if (p.moving) p.angle = Math.atan2(input.x, input.y)

  if (input.dash && p.dashCooldown <= 0) {
    p.dash = DASH_SECONDS
    p.dashCooldown = DASH_COOLDOWN
    p.dashX = Math.sin(p.angle)
    p.dashY = Math.cos(p.angle)
    events.push('dash')
  }
  if (input.pulse && p.pulseCooldown <= 0) {
    p.pulseCooldown = PULSE_COOLDOWN
    for (const enemy of world.enemies) {
      if (Math.hypot(enemy.x - p.x, enemy.y - p.y) < PULSE_RADIUS) enemy.stunned = 3.5
    }
    events.push('pulse')
  }

  if (p.dash > 0) {
    const slice = Math.min(p.dash, dt)
    p.dash -= dt
    move(world, p.dashX * DASH_SPEED * slice, p.dashY * DASH_SPEED * slice)
  } else if (p.moving) {
    const k = (SPEED * dt) / Math.max(1, length)
    move(world, input.x * k, input.y * k)
  }

  if (p.dash <= 0 && !supported(world)) {
    p.falling = FALL_SECONDS
    events.push('fall')
    return events
  }

  const key = `${Math.round(p.x)},${Math.round(p.y)}`
  if (world.crystals.delete(key)) events.push('crystal')

  if (p.safe <= 0 && p.dash <= 0) {
    const hit = world.enemies.find((e) => e.alive && e.stunned <= 0 && Math.hypot(e.x - p.x, e.y - p.y) < 0.62)
    if (hit) {
      p.hearts -= 1
      p.safe = 1.4
      events.push('hurt')
      if (p.hearts <= 0) {
        respawn(world)
        events.push('respawn')
      }
    }
  }

  if (cellAt(world.spec, Math.round(p.x), Math.round(p.y)) === 'E') events.push('exit')
  return events
}

/** Терминал взломан: открывает путь, убирает врагов, ставит точку возврата */
export function unlock(world: World, opens: string[], kills: string[] = []): void {
  for (const char of opens) world.opened.add(char)
  for (const enemy of world.enemies) if (kills.includes(enemy.id)) enemy.alive = false
  // Терминал могли закрыть, не дождавшись ответа: точка возврата не должна
  // оказаться над пропастью
  if (nearTerminal(world) !== null && world.player.falling <= 0) {
    world.checkpoint = { x: world.player.x, y: world.player.y }
  }
  world.player.hearts = MAX_HEARTS
}

/** Номер терминала, у которого стоит игрок */
export function nearTerminal(world: World): number | null {
  const p = world.player
  for (const char of ['1', '2']) {
    const cell = findCells(world.spec.map, char)[0]
    if (cell && Math.hypot(cell[0] - p.x, cell[1] - p.y) < 1.6) return Number(char)
  }
  return null
}
