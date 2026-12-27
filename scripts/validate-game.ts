/**
 * Проверка игры «Дежурный»: данные инцидентов, хотфиксы и баланс кампании.
 * Запуск: npm run validate:game (нужен Python в системе, как и validate:code)
 */
import { execFile } from 'node:child_process'
import initSqlJs from 'sql.js'
import { pythonBasicsCourse } from '../src/data/courses/python-basics.ts'
import { databasesCourse } from '../src/data/courses/databases.ts'
import { webFrameworksCourse } from '../src/data/courses/web-frameworks.ts'
import { infrastructureCourse } from '../src/data/courses/infrastructure.ts'
import { advancedCourse } from '../src/data/courses/advanced.ts'
import { careerCourse } from '../src/data/courses/career.ts'
import { incidents } from '../src/game/incidents.ts'
import {
  buy, buyBlock, CAMPAIGN_DAYS, CLUE_SECONDS, ESCALATE_COST, finishBriefing, forecast, newGame,
  resolveIncident, spendTime, startShift, step, upgrades, WRONG_SECONDS,
} from '../src/game/engine.ts'
import type { GameState } from '../src/game/engine.ts'
import type { UpgradeId } from '../src/game/types.ts'

const errors: string[] = []

// ---------- Данные ----------

const lessons = new Set(
  [pythonBasicsCourse, databasesCourse, webFrameworksCourse, infrastructureCourse, advancedCourse, careerCourse]
    .flatMap((course) => course.lessons.map((lesson) => `${course.slug}/${lesson.slug}`)),
)

const ids = new Set<string>()
for (const incident of incidents) {
  if (ids.has(incident.id)) errors.push(`${incident.id}: дубликат id`)
  ids.add(incident.id)
  if (!lessons.has(incident.lesson)) errors.push(`${incident.id}: нет урока ${incident.lesson}`)
  if (incident.clues.length === 0) errors.push(`${incident.id}: нет улик`)
  if (Boolean(incident.options) === Boolean(incident.hotfix)) {
    errors.push(`${incident.id}: нужно ровно одно из options и hotfix`)
  }
  if (incident.options) {
    if (incident.options.length !== 4) errors.push(`${incident.id}: ${incident.options.length} вариантов вместо 4`)
    if (incident.options.filter((o) => o.correct).length !== 1) {
      errors.push(`${incident.id}: правильный вариант должен быть один`)
    }
  }
}
for (const upgrade of upgrades) {
  if (!lessons.has(upgrade.lesson)) errors.push(`улучшение ${upgrade.id}: нет урока ${upgrade.lesson}`)
}

// ---------- Хотфиксы ----------

const SQL = await initSqlJs()

function sqlResult(fixture: string, sql: string): string {
  const db = new SQL.Database()
  try {
    db.run(fixture)
    return JSON.stringify(db.exec(sql).at(-1)?.values ?? [])
  } catch (error) {
    return `ошибка: ${(error as Error).message}`
  } finally {
    db.close()
  }
}

const passes = (code: string): Promise<boolean> =>
  new Promise((resolve) => {
    const child = execFile(
      process.env.PYTHON_BIN ?? 'python',
      ['-'],
      { timeout: 20_000, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } },
      (error) => resolve(!error),
    )
    child.stdin?.end(code)
  })

await Promise.all(
  incidents.map(async ({ id, hotfix }) => {
    if (!hotfix) return
    if (hotfix.language === 'sql') {
      const expected = sqlResult(hotfix.fixture ?? '', hotfix.solution)
      if (expected === '[]' || expected.startsWith('ошибка')) errors.push(`${id}: эталон вернул ${expected}`)
      if (sqlResult(hotfix.fixture ?? '', hotfix.starterCode) === expected) {
        errors.push(`${id}: заготовка уже даёт верный ответ`)
      }
      return
    }
    const [solution, starter] = await Promise.all([
      passes(`${hotfix.solution}\n${hotfix.tests}`),
      passes(`${hotfix.starterCode}\n${hotfix.tests}`),
    ])
    if (!solution) errors.push(`${id}: эталонное решение не проходит тесты`)
    if (starter) errors.push(`${id}: заготовка проходит тесты`)
  }),
)

// ---------- Баланс: играют боты ----------

interface Policy {
  label: string
  shops: boolean
  /** Вероятность починить с очередной попытки; null — игнорирует инциденты */
  skill: number | null
  /** Доля верных ответов на разминке */
  quiz: number
}

const PRIORITY: UpgradeId[] = ['index', 'nginx', 'celery', 'app', 'monitoring', 'limiter', 'redis', 'app', 'app', 'ci', 'db', 'app', 'replica', 'app', 'db']

function play(seed: number, policy: Policy): GameState {
  let state = newGame(seed)
  let dice = seed
  const chance = () => {
    dice = (dice * 1103515245 + 12345) % 2147483648
    return dice / 2147483648
  }
  for (let guard = 0; guard < 20_000 && (state.phase === 'briefing' || state.phase === 'running'); guard += 1) {
    if (state.phase === 'briefing') {
      state = finishBriefing(state, Math.round(3 * policy.quiz))
      if (policy.shops) {
        // Покупает по порядку, пока прогноз на пик не станет спокойным
        const plan = [...PRIORITY]
        for (const id of upgrades.map((u) => u.id)) {
          for (let i = 0; i < state.levels[id]; i += 1) plan.splice(plan.indexOf(id), 1)
        }
        for (const id of plan) {
          const { appLoad, dbLoad } = forecast(state)
          if (Math.max(appLoad, dbLoad) < 0.75) break
          if (buyBlock(state, id) !== null) break
          state = buy(state, id)
        }
      }
      state = startShift(state)
    }
    state = step(state, 0.5)
    if (state.activeIncident && policy.skill !== null && state.phase === 'running') {
      let tries = 1
      let escalated = false
      state = spendTime(state, CLUE_SECONDS)
      while (chance() > policy.skill) {
        state = spendTime(state, WRONG_SECONDS)
        tries += 1
        if (tries > 2 && state.money > ESCALATE_COST) {
          escalated = true
          break
        }
      }
      state = resolveIncident(state, { clean: tries === 1, escalated })
    }
  }
  return state
}

const RUNS = 300
function report(policy: Policy): number {
  const results = Array.from({ length: RUNS }, (_, i) => play(i * 7919 + 1, policy))
  const wins = results.filter((r) => r.phase === 'won')
  const rate = wins.length / RUNS
  const avg = (pick: (s: GameState) => number, list: GameState[]) =>
    list.length ? Math.round(list.reduce((a, s) => a + pick(s), 0) / list.length) : 0
  console.log(
    `  ${policy.label}: побед ${Math.round(rate * 100)}%, средний день ${avg((s) => s.day, results)}` +
      (wins.length ? `, у победителей $${avg((s) => s.money, wins)} и репутация ${avg((s) => s.reputation, wins)}` : ''),
  )
  return rate
}

console.log(`Инцидентов: ${incidents.length} (хотфиксов с кодом: ${incidents.filter((i) => i.hotfix).length})`)
console.log(`Баланс кампании (${CAMPAIGN_DAYS} смен, ${RUNS} партий):`)
const expert = report({ label: 'уверенный игрок', shops: true, skill: 0.85, quiz: 1 })
const learner = report({ label: 'новичок (угадывает треть)', shops: true, skill: 0.35, quiz: 0.34 })
const noShop = report({ label: 'чинит, но не развивает систему', shops: false, skill: 0.85, quiz: 1 })
const idle = report({ label: 'ничего не делает', shops: false, skill: null, quiz: 0 })

if (expert < 0.9) errors.push('баланс: уверенный игрок выигрывает реже 90%')
if (learner < 0.25 || learner > 0.9) errors.push('баланс: новичку слишком легко или слишком трудно')
if (noShop > 0.02) errors.push('баланс: можно выиграть без развития инфраструктуры')
if (idle > 0) errors.push('баланс: можно выиграть, ничего не делая')

if (errors.length > 0) {
  console.error(`\nОШИБКИ (${errors.length}):`)
  for (const error of errors) console.error(' -', error)
  process.exit(1)
}
console.log('\nИгра исправна ✓')
