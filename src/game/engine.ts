/**
 * Движок симуляции «Дежурный».
 *
 * Чистые функции без React и DOM: состояние на входе — новое состояние на
 * выходе, случайность — из зерна внутри состояния. Поэтому одну и ту же игру
 * гоняет и страница, и скрипт scripts/validate-game.ts, который проверяет баланс.
 */
import { nextRandom } from '../lib/shuffle.ts'
import { incidents, getIncident } from './incidents.ts'
import type { Incident, IncidentEffect, Upgrade, UpgradeId } from './types.ts'

export const CAMPAIGN_DAYS = 7
/** Длина смены в игровых секундах (на скорости 1× — реальные секунды) */
export const SHIFT_SECONDS = 80
export const SLO_LATENCY_MS = 800
export const SLO_ERROR_RATE = 0.02
export const CLUE_SECONDS = 3
export const WRONG_SECONDS = 10
export const ESCALATE_COST = 120
export const BRIEFING_REWARD = 30
const BANKRUPT_AT = -150
const START_MONEY = 260
const LESSON_BONUS = 15
const MAX_LESSON_BONUS = 300
const PRICE_PER_REQUEST = 0.065

export const upgrades: Upgrade[] = [
  {
    id: 'monitoring',
    title: 'Мониторинг',
    description: 'Точная загрузка узлов и прогноз на завтра. Первая улика в инциденте — бесплатно по времени.',
    why: 'Без метрик о проблеме узнают от пользователей. Метрики показывают узкое место раньше, чем оно станет аварией.',
    costs: [80],
    upkeep: 5,
    lesson: 'infrastructure/monitoring',
  },
  {
    id: 'index',
    title: 'Индексы в БД',
    description: 'Каждый запрос к базе обходится вдвое дешевле.',
    why: 'Seq Scan читает всю таблицу, Index Scan — несколько страниц. Обычно это самая дешёвая оптимизация из всех.',
    costs: [90],
    upkeep: 0,
    lesson: 'databases/indexes-optimization',
  },
  {
    id: 'celery',
    title: 'Очередь Celery',
    description: 'Письма и отчёты уходят в фон — приложению на треть легче.',
    why: 'Тяжёлая работа внутри запроса держит воркер занятым. Очередь отвечает сразу, а делает потом.',
    costs: [140],
    upkeep: 10,
    lesson: 'advanced/celery',
  },
  {
    id: 'nginx',
    title: 'Nginx-балансировщик',
    description: 'Позволяет запустить больше одной копии приложения.',
    why: 'Пока вход один, второй сервер бесполезен: кто-то должен распределять запросы между копиями.',
    costs: [70],
    upkeep: 5,
    lesson: 'infrastructure/nginx-gunicorn',
  },
  {
    id: 'app',
    title: 'Копия приложения',
    description: '+60 единиц мощности приложения.',
    why: 'Горизонтальное масштабирование. Работает, только если приложение не хранит состояние в памяти процесса.',
    costs: [110, 130, 160, 200, 250],
    upkeep: 15,
    requires: 'nginx',
    lesson: 'career/system-design',
  },
  {
    id: 'redis',
    title: 'Кэш Redis',
    description: '65% чтений перестают доходить до базы.',
    why: 'Горячие данные читают намного чаще, чем меняют. Цена — нужно думать об инвалидации.',
    costs: [170],
    upkeep: 15,
    lesson: 'advanced/redis-caching',
  },
  {
    id: 'limiter',
    title: 'Rate limiter',
    description: 'Отсекает 90% ботов. С третьей смены они едят заметную долю мощности.',
    why: 'Дешёвый отказ 429 на входе спасает дорогие ресурсы внутри.',
    costs: [100],
    upkeep: 5,
    lesson: 'web-frameworks/middleware',
  },
  {
    id: 'ci',
    title: 'Тесты в CI',
    description: 'Инциденты, приехавшие с релизом, случаются втрое реже.',
    why: 'Баг, пойманный до мержа, стоит минуты. Тот же баг в проде — ночь и репутацию.',
    costs: [130],
    upkeep: 10,
    lesson: 'infrastructure/ci-cd',
  },
  {
    id: 'db',
    title: 'Сервер БД мощнее',
    description: '+55 единиц мощности базы.',
    why: 'Вертикальное масштабирование: просто и без правок кода, но дорого и с потолком.',
    costs: [220, 320],
    upkeep: 30,
    lesson: 'databases/postgresql',
  },
  {
    id: 'replica',
    title: 'Реплика для чтения',
    description: 'Две трети чтений и отчётов уходят с основной базы.',
    why: 'Реплика масштабирует только чтение: каждую запись всё равно выполняет primary.',
    costs: [260],
    upkeep: 30,
    lesson: 'advanced/performance',
  },
]

export type Phase = 'briefing' | 'running' | 'won' | 'lost'

export interface LogEntry {
  id: number
  day: number
  time: number
  tone: 'info' | 'good' | 'bad'
  text: string
}

export interface ShiftStats {
  served: number
  failed: number
  income: number
  upkeep: number
  /** Секунды, когда сервис был в пределах SLO */
  goodSeconds: number
  totalSeconds: number
  incidents: { id: string; clean: boolean; escalated: boolean }[]
}

export interface Metrics {
  /** Живые пользователи, запросов в секунду */
  rps: number
  botRps: number
  appLoad: number
  dbLoad: number
  latency: number
  errorRate: number
  healthy: boolean
}

export interface GameState {
  version: 1
  seed: number
  phase: Phase
  lossReason?: 'reputation' | 'money'
  day: number
  time: number
  money: number
  reputation: number
  levels: Record<UpgradeId, number>
  /** Расписание инцидентов смены: момент появления */
  schedule: number[]
  activeIncident: string | null
  seenIncidents: string[]
  stats: ShiftStats
  /** Итоги прошлой смены — для отчёта на брифинге */
  lastShift: ShiftStats | null
  briefingDone: boolean
  log: LogEntry[]
  nextLogId: number
}

const emptyStats = (): ShiftStats => ({
  served: 0,
  failed: 0,
  income: 0,
  upkeep: 0,
  goodSeconds: 0,
  totalSeconds: 0,
  incidents: [],
})

export function lessonBonus(completedLessons: number): number {
  return Math.min(MAX_LESSON_BONUS, completedLessons * LESSON_BONUS)
}

export function newGame(seed: number, completedLessons = 0): GameState {
  return {
    version: 1,
    seed: seed >>> 0,
    phase: 'briefing',
    day: 1,
    time: 0,
    money: START_MONEY + lessonBonus(completedLessons),
    reputation: 70,
    levels: {
      monitoring: 0, index: 0, celery: 0, nginx: 0, app: 0,
      redis: 0, limiter: 0, ci: 0, db: 0, replica: 0,
    },
    schedule: [],
    activeIncident: null,
    seenIncidents: [],
    stats: emptyStats(),
    lastShift: null,
    briefingDone: false,
    log: [],
    nextLogId: 1,
  }
}

const DAY_RPS = [18, 30, 46, 70, 100, 135, 175]
const DAY_INCIDENTS = [2, 2, 3, 3, 3, 4, 4]

/** Средний трафик смены; после кампании растёт на четверть каждую смену */
export function dayRps(day: number): number {
  if (day <= CAMPAIGN_DAYS) return DAY_RPS[day - 1]
  return DAY_RPS[CAMPAIGN_DAYS - 1] * 1.25 ** (day - CAMPAIGN_DAYS)
}

/** Суточная волна: тихое утро, пик после середины смены, спад к концу */
function trafficAt(day: number, time: number): number {
  const phase = Math.min(1, time / SHIFT_SECONDS)
  const wave = 0.75 + 0.55 * Math.sin(Math.PI * phase ** 1.3)
  const ripple = 1 + 0.04 * Math.sin(time * 1.7) + 0.03 * Math.sin(time * 0.6 + day)
  return dayRps(day) * wave * ripple
}

export const PEAK_FACTOR = 1.3

/** Время ответа узла растёт как 1/(1-ρ): у полки загрузки задержка взлетает */
const queueing = (load: number): number => 1 / (1 - Math.min(load, 0.97))

/** Считает состояние системы при заданном трафике — и для игры, и для прогноза */
export function computeMetrics(
  levels: Record<UpgradeId, number>,
  day: number,
  rps: number,
  effect: IncidentEffect = {},
): Metrics {
  const background = day >= 3 ? 0.2 : 0
  const limiter = levels.limiter > 0 ? 0.1 : 1
  const botRps = rps * (background + (effect.botShare ?? 0)) * limiter
  const total = rps + botRps

  const reads = total * 0.7
  const writes = total * 0.2
  const heavy = total * 0.1

  const appUnits = (reads + writes + heavy * (levels.celery ? 1 : 6)) * (effect.appCostMul ?? 1)
  const appCap = 60 * (1 + levels.app) * (effect.appCapMul ?? 1)
  const appLoad = appUnits / appCap

  const cacheWorks = levels.redis > 0 && !effect.cacheOff
  const readUnits = (reads * (cacheWorks ? 0.35 : 1) + heavy * 3) * (levels.replica ? 1 / 3 : 1)
  const dbUnits = (readUnits + writes * 1.5) * (levels.index ? 0.5 : 1) * (effect.dbCostMul ?? 1)
  const dbCap = (60 + 55 * levels.db) * (effect.dbCapMul ?? 1)
  const dbLoad = dbUnits / dbCap

  // Всё, что не помещается в самый загруженный узел, падает с ошибкой
  const bottleneck = Math.max(appLoad, dbLoad)
  const overload = bottleneck > 1 ? 1 - 1 / bottleneck : 0
  const errorRate = Math.min(1, 1 - (1 - overload) * (1 - (effect.errorRate ?? 0)))
  const latency = Math.min(5000, 40 + 45 * queueing(appLoad) + 40 * queueing(dbLoad))

  return {
    rps,
    botRps,
    appLoad,
    dbLoad,
    latency,
    errorRate,
    healthy: errorRate <= SLO_ERROR_RATE && latency <= SLO_LATENCY_MS,
  }
}

export function currentMetrics(state: GameState): Metrics {
  const incident = getIncident(state.activeIncident)
  const rps = trafficAt(state.day, state.time)
  return computeMetrics(state.levels, state.day, rps, incident?.effect)
}

/** Загрузка в пик следующей смены при текущей инфраструктуре */
export function forecast(state: GameState): Metrics {
  return computeMetrics(state.levels, state.day, dayRps(state.day) * PEAK_FACTOR)
}

export function totalUpkeep(levels: Record<UpgradeId, number>): number {
  return upgrades.reduce((acc, u) => acc + u.upkeep * levels[u.id], 0)
}

export function nextCost(state: GameState, id: UpgradeId): number | null {
  const upgrade = upgrades.find((u) => u.id === id)
  return upgrade?.costs[state.levels[id]] ?? null
}

export type BuyBlock = 'maxed' | 'requires' | 'money' | null

export function buyBlock(state: GameState, id: UpgradeId): BuyBlock {
  const cost = nextCost(state, id)
  if (cost === null) return 'maxed'
  const requires = upgrades.find((u) => u.id === id)?.requires
  if (requires && !state.levels[requires]) return 'requires'
  return state.money < cost ? 'money' : null
}

function addLog(state: GameState, tone: LogEntry['tone'], text: string): GameState {
  const entry: LogEntry = { id: state.nextLogId, day: state.day, time: state.time, tone, text }
  return { ...state, nextLogId: state.nextLogId + 1, log: [entry, ...state.log].slice(0, 40) }
}

export function buy(state: GameState, id: UpgradeId): GameState {
  if (state.phase !== 'briefing' && state.phase !== 'running') return state
  if (buyBlock(state, id) !== null) return state
  const cost = nextCost(state, id) as number
  const title = upgrades.find((u) => u.id === id)?.title
  return addLog(
    {
      ...state,
      money: state.money - cost,
      levels: { ...state.levels, [id]: state.levels[id] + 1 },
    },
    'info',
    `Куплено: ${title} (−$${cost})`,
  )
}

export function startShift(state: GameState): GameState {
  if (state.phase !== 'briefing') return state
  const count = DAY_INCIDENTS[Math.min(state.day, CAMPAIGN_DAYS) - 1]
  let seed = state.seed
  const slot = (SHIFT_SECONDS - 24) / count
  const schedule = Array.from({ length: count }, (_, i) => {
    const [value, next] = nextRandom(seed)
    seed = next
    return 9 + slot * i + value * slot * 0.6
  })
  return addLog(
    { ...state, seed, schedule, phase: 'running', time: 0, stats: emptyStats(), activeIncident: null },
    'info',
    `Смена ${state.day} началась`,
  )
}

/** Какие инциденты вообще возможны при текущей системе */
function pickIncident(state: GameState): [Incident, number] {
  const possible = incidents.filter(
    (i) => i.minDay <= state.day && (!i.needs || state.levels[i.needs] > 0),
  )
  const fresh = possible.filter((i) => !state.seenIncidents.includes(i.id))
  const previous = state.seenIncidents[state.seenIncidents.length - 1]
  const pool = fresh.length > 0 ? fresh : possible.filter((i) => i.id !== previous)
  const weights = pool.map((i) => (i.fromDeploy && state.levels.ci ? 1 : 3))
  const [value, seed] = nextRandom(state.seed)
  let point = value * weights.reduce((a, b) => a + b, 0)
  const index = weights.findIndex((w) => (point -= w) < 0)
  return [pool[Math.max(0, index)], seed]
}

function finishShift(state: GameState): GameState {
  const upkeep = totalUpkeep(state.levels)
  const lastShift = { ...state.stats, upkeep }
  const next: GameState = {
    ...state,
    money: state.money - upkeep,
    lastShift,
    schedule: [],
    briefingDone: false,
  }
  if (next.money < BANKRUPT_AT) return { ...next, phase: 'lost', lossReason: 'money' }
  if (state.day === CAMPAIGN_DAYS) return { ...next, phase: 'won' }
  return { ...next, phase: 'briefing', day: state.day + 1, time: 0 }
}

/** Продвигает смену на dt игровых секунд */
export function step(state: GameState, dt: number): GameState {
  if (state.phase !== 'running') return state
  const metrics = currentMetrics(state)
  const effect = getIncident(state.activeIncident)?.effect ?? {}

  const served = metrics.rps * (1 - metrics.errorRate) * dt
  const income = served * PRICE_PER_REQUEST

  let drift = 0.12
  if (metrics.errorRate > SLO_ERROR_RATE) drift = -(0.25 + 1.4 * metrics.errorRate)
  else if (metrics.latency > SLO_LATENCY_MS) drift = -0.3
  drift += effect.reputationPerSec ?? 0

  let next: GameState = {
    ...state,
    time: state.time + dt,
    money: state.money + income + (effect.moneyPerSec ?? 0) * dt,
    reputation: Math.max(0, Math.min(100, state.reputation + drift * dt)),
    stats: {
      ...state.stats,
      served: state.stats.served + served,
      failed: state.stats.failed + metrics.rps * metrics.errorRate * dt,
      income: state.stats.income + income,
      goodSeconds: state.stats.goodSeconds + (metrics.healthy ? dt : 0),
      totalSeconds: state.stats.totalSeconds + dt,
    },
  }

  if (next.reputation <= 0) return { ...next, phase: 'lost', lossReason: 'reputation' }
  if (next.money < BANKRUPT_AT) return { ...next, phase: 'lost', lossReason: 'money' }

  if (!next.activeIncident && next.schedule.length > 0 && next.time >= next.schedule[0]) {
    const [incident, seed] = pickIncident(next)
    next = addLog(
      {
        ...next,
        seed,
        schedule: next.schedule.slice(1),
        activeIncident: incident.id,
        seenIncidents: [...next.seenIncidents.filter((id) => id !== incident.id), incident.id],
      },
      'bad',
      `Инцидент: ${incident.title}`,
    )
  }

  // Пока горит — домой не уходим: смена закрывается только без открытых инцидентов
  if (next.time >= SHIFT_SECONDS && !next.activeIncident && next.schedule.length === 0) {
    return finishShift(next)
  }
  return next
}

/** Прокручивает несколько секунд разом — цена улик и неверных решений */
export function spendTime(state: GameState, seconds: number): GameState {
  let next = state
  for (let left = seconds; left > 0; left -= 0.5) next = step(next, Math.min(0.5, left))
  return next
}

export interface Resolution {
  /** Решено с первой попытки, без помощи */
  clean: boolean
  escalated: boolean
}

export function incidentReward(incident: Incident, resolution: Resolution): number {
  if (resolution.escalated) return 0
  return (incident.hotfix ? 90 : 40) + (resolution.clean ? 30 : 0)
}

export function resolveIncident(state: GameState, resolution: Resolution): GameState {
  const incident = getIncident(state.activeIncident)
  if (state.phase !== 'running' || !incident) return state
  const reward = incidentReward(incident, resolution)
  const money = state.money + reward - (resolution.escalated ? ESCALATE_COST : 0)
  return addLog(
    {
      ...state,
      activeIncident: null,
      money,
      reputation: Math.min(100, state.reputation + (resolution.escalated ? 0 : resolution.clean ? 5 : 2)),
      stats: {
        ...state.stats,
        incidents: [...state.stats.incidents, { id: incident.id, ...resolution }],
      },
    },
    resolution.escalated ? 'info' : 'good',
    resolution.escalated
      ? `Сеньор закрыл инцидент «${incident.title}» (−$${ESCALATE_COST})`
      : `Закрыт инцидент «${incident.title}» (+$${reward})`,
  )
}

/** Награда за разминку на брифинге: один раз за утро */
export function finishBriefing(state: GameState, correct: number): GameState {
  if (state.phase !== 'briefing' || state.briefingDone) return state
  const reward = correct * BRIEFING_REWARD
  const next = { ...state, briefingDone: true, money: state.money + reward }
  return reward > 0 ? addLog(next, 'good', `Разминка: верных ответов ${correct} (+$${reward})`) : next
}

/** После победы можно остаться: трафик растёт, пока система не сломается */
export function continueEndless(state: GameState): GameState {
  if (state.phase !== 'won') return state
  return { ...state, phase: 'briefing', day: state.day + 1, time: 0 }
}
