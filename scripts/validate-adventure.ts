/**
 * Проверка 3D-приключения: уровни проходимы, терминалы нельзя обойти рывком,
 * эталонные решения верны, а заготовки и типичные ошибки — нет.
 * Запуск: npm run validate:adventure (нужен Python в системе)
 */
import { execFile } from 'node:child_process'
import initSqlJs from 'sql.js'
import { pythonBasicsCourse } from '../src/data/courses/python-basics.ts'
import { databasesCourse } from '../src/data/courses/databases.ts'
import { careerCourse } from '../src/data/courses/career.ts'
import { levels } from '../src/adventure/levels.ts'
import { cellAt, createWorld, DASH_SECONDS, DASH_SPEED, findCells, groundAt, stepWorld } from '../src/adventure/world.ts'
import type { Level, Puzzle } from '../src/adventure/types.ts'

const errors: string[] = []
const lessons = new Set(
  [pythonBasicsCourse, databasesCourse, careerCourse].flatMap((c) => c.lessons.map((l) => `${c.slug}/${l.slug}`)),
)

// ---------- Проходимость ----------

/**
 * Докуда можно добраться. generous — верхняя оценка (рывок на полную длину в
 * любую сторону): ею доказываем, что терминал НЕ обойти. Без неё — нижняя:
 * только ходьба и рывок через одну клетку, доступные любому игроку.
 */
function reachable(level: Level, opened: Set<string>, generous: boolean): Set<string> {
  const ground = (x: number, y: number) => groundAt(level, opened, x, y)
  const queue = [findCells(level.map, 'S')[0]]
  const seen = new Set([queue[0].join()])
  const range = generous ? DASH_SECONDS * DASH_SPEED + 1.4 : 2
  while (queue.length > 0) {
    const [x, y] = queue.pop()!
    for (let ny = y - 5; ny <= y + 5; ny += 1) {
      for (let nx = x - 5; nx <= x + 5; nx += 1) {
        const distance = Math.hypot(nx - x, ny - y)
        if (seen.has(`${nx},${ny}`) || distance > range || ground(nx, ny) !== 'floor') continue
        if (!generous && nx !== x && ny !== y) continue
        const samples = Math.ceil(distance * 8)
        const clear = Array.from({ length: samples }, (_, i) => i / samples).every(
          (t) => ground(Math.round(x + (nx - x) * t), Math.round(y + (ny - y) * t)) !== 'solid',
        )
        if (!clear) continue
        seen.add(`${nx},${ny}`)
        queue.push([nx, ny])
      }
    }
  }
  return seen
}

function touches(level: Level, area: Set<string>, char: string): boolean {
  return findCells(level.map, char).some(([x, y]) =>
    [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => area.has(`${x + dx},${y + dy}`)),
  )
}

for (const level of levels) {
  for (const char of ['S', 'E', '1', '2']) {
    if (findCells(level.map, char).length !== 1) errors.push(`${level.id}: символ ${char} должен быть один`)
  }
  const [first, second] = level.puzzles
  const none = new Set<string>()
  const afterFirst = new Set(first.opens)
  const all = new Set([...first.opens, ...second.opens])

  if (!touches(level, reachable(level, none, false), '1')) errors.push(`${level.id}: не дойти до терминала 1`)
  if (touches(level, reachable(level, none, true), '2')) errors.push(`${level.id}: терминал 1 можно обойти`)
  if (!touches(level, reachable(level, afterFirst, false), '2')) errors.push(`${level.id}: не дойти до терминала 2`)
  const exit = findCells(level.map, 'E')[0].join()
  if (reachable(level, afterFirst, true).has(exit)) errors.push(`${level.id}: терминал 2 можно обойти`)
  const end = reachable(level, all, false)
  if (!end.has(exit)) errors.push(`${level.id}: не дойти до выхода`)
  for (const [x, y] of findCells(level.map, 'c')) {
    if (!end.has(`${x},${y}`)) errors.push(`${level.id}: кристалл ${x},${y} не достать`)
  }
  for (const enemy of level.enemies) {
    enemy.path.forEach(([x, y], i) => {
      const [px, py] = enemy.path[(i + enemy.path.length - 1) % enemy.path.length]
      for (let t = 0; t <= 1; t += 0.05) {
        const c = [Math.round(px + (x - px) * t), Math.round(py + (y - py) * t)] as const
        if (groundAt(level, all, ...c) !== 'floor') {
          errors.push(`${level.id}: враг ${enemy.id} проходит через «${cellAt(level, ...c)}» в ${c.join()}`)
          break
        }
      }
    })
    const [sx, sy] = findCells(level.map, 'S')[0]
    if (enemy.path.some(([x, y]) => Math.hypot(x - sx, y - sy) < 4)) errors.push(`${level.id}: враг ${enemy.id} у старта`)
  }

  // На островок в одну клетку рывок должен именно приземлять, а не проносить мимо —
  // и с середины соседней клетки, и от самого её края
  for (const [x, y] of findCells(level.map, 'c')) {
    const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    const floor = (cx: number, cy: number) => groundAt(level, all, cx, cy) === 'floor'
    if (sides.some(([dx, dy]) => floor(x + dx, y + dy))) continue
    const from = sides.filter(([dx, dy]) => floor(x + dx * 2, y + dy * 2))
    if (from.length === 0) errors.push(`${level.id}: к островку ${x},${y} не подойти по прямой`)
    for (const [dx, dy] of from) {
      for (const edge of [0, 0.4]) {
        const test = createWorld({ map: level.map, enemies: [] }, all)
        test.player.x = x + dx * (2 - edge)
        test.player.y = y + dy * (2 - edge)
        for (let i = 0; i < 90; i += 1) {
          const push = i === 0 ? 1 : 0
          stepWorld(test, { x: -dx * push, y: -dy * push, dash: i === 0, pulse: false }, 1 / 60)
        }
        if (test.player.hearts !== 3 || test.crystals.has(`${x},${y}`)) {
          errors.push(`${level.id}: рывок на островок ${x},${y} не приземляет`)
        }
      }
    }
  }

  // Физика: стоим — не падаем; уходим в пустоту — теряем сердце и возвращаемся
  const world = createWorld(level)
  for (let i = 0; i < 60; i += 1) stepWorld(world, { x: 0, y: 0, dash: false, pulse: false }, 1 / 60)
  if (world.player.falling > 0) errors.push(`${level.id}: игрок падает на старте`)
  let hearts = 3
  for (let i = 0; i < 600 && hearts === 3; i += 1) {
    stepWorld(world, { x: -1, y: 0, dash: false, pulse: false }, 1 / 60)
    hearts = world.player.hearts
  }
  if (hearts !== 2) errors.push(`${level.id}: падение не сработало`)
}

// ---------- Код ----------

const SQL = await initSqlJs()

function rows(puzzle: Puzzle, sql: string): string {
  const db = new SQL.Database()
  try {
    db.run(puzzle.fixture ?? '')
    return JSON.stringify([...(db.exec(sql).at(-1)?.values ?? [])].map(String).sort())
  } catch (error) {
    return `ошибка: ${(error as Error).message}`
  } finally {
    db.close()
  }
}

const KINDS = new Set(['spawn', 'move', 'turn', 'height', 'color', 'remove', 'beam', 'tile', 'zap', 'bump', 'wait'])
const RUNNER = `import sys, json
parts = json.loads(sys.stdin.buffer.read().decode('utf-8'))
ns = {}
error = None
try:
    for name, part in parts:
        exec(compile(part, name, 'exec'), ns)
except BaseException as e:
    error = f'{type(e).__name__}: {e}'
sys.__stdout__.write('\\n@@' + json.dumps({'error': error, 'events': ns.get('__events__', [])}))
`

function run(puzzle: Puzzle, code: string): Promise<{ error: string | null; events: unknown[][] }> {
  return new Promise((resolve) => {
    const child = execFile(
      process.env.PYTHON_BIN ?? 'python',
      ['-c', RUNNER],
      { timeout: 20_000, env: { ...process.env, PYTHONUTF8: '1' } },
      (error, stdout) => {
        const json = stdout.split('@@').at(-1)
        try {
          resolve(JSON.parse(json ?? ''))
        } catch {
          resolve({ error: `запуск не удался: ${error?.message}`, events: [] })
        }
      },
    )
    child.stdin?.end(JSON.stringify([['<world>', puzzle.setup], ['<exec>', code], ['<check>', puzzle.check]]))
  })
}

const ids = new Set<string>()
await Promise.all(
  levels.flatMap((level) =>
    level.puzzles.map(async (puzzle) => {
      const where = `${level.id}/${puzzle.id}`
      if (ids.has(puzzle.id)) errors.push(`${where}: дубликат id`)
      ids.add(puzzle.id)
      if (!lessons.has(puzzle.lesson)) errors.push(`${where}: нет урока ${puzzle.lesson}`)

      if (puzzle.language === 'sql') {
        const want = rows(puzzle, puzzle.solution)
        if (want === '[]' || want.startsWith('ошибка')) errors.push(`${where}: эталон вернул ${want}`)
        if (rows(puzzle, puzzle.starter) === want) errors.push(`${where}: заготовка уже верна`)
        if (puzzle.id === 'tiles' && want !== JSON.stringify(findCells(level.map, 'a').map(String).sort())) {
          errors.push(`${where}: запрос возвращает не те плитки, что откроются на карте`)
        }
        return
      }

      const known = new Set(puzzle.props.map((e) => e[1]))
      const [solution, ...bad] = await Promise.all(
        [puzzle.solution, puzzle.starter, ...(puzzle.wrong ?? [])].map((code) => run(puzzle, code)),
      )
      if (solution.error) errors.push(`${where}: эталон не проходит — ${solution.error}`)
      bad.forEach((result, i) => {
        if (!result.error) errors.push(`${where}: ${i === 0 ? 'заготовка' : `ошибочное решение ${i}`} проходит проверку`)
        else if (process.argv.includes('-v')) console.log(`${where}: ${result.error}`)
      })
      for (const [kind, id] of solution.events) {
        if (!KINDS.has(String(kind))) errors.push(`${where}: неизвестное событие ${String(kind)}`)
        if (kind === 'spawn') known.add(id as string)
        if (['move', 'turn', 'height', 'color', 'remove', 'bump'].includes(String(kind)) && !known.has(id as string)) {
          errors.push(`${where}: событие ${String(kind)} для несуществующего ${String(id)}`)
        }
      }
    }),
  ),
)

console.log(`Секторов: ${levels.length}, заданий с кодом: ${ids.size}`)
if (errors.length > 0) {
  console.error(`\nОШИБКИ (${errors.length}):`)
  for (const error of errors) console.error(' -', error)
  process.exit(1)
}
console.log('Приключение проходимо, решения верны ✓')
