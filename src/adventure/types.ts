import type { MapSpec } from './world.ts'

/**
 * Событие мира: его создаёт Python-код (или результат SQL), проигрывает сцена.
 *   ["spawn", id, вид, x, y]      появиться
 *   ["move", id, x, y]            переместиться
 *   ["turn", id, сторона]         повернуться: 0 — восток, далее по часовой
 *   ["height", id, h]             изменить высоту
 *   ["color", id, цвет]           перекрасить
 *   ["remove", id]                рассыпаться
 *   ["beam", x1, y1, x2, y2, цвет]
 *   ["tile", x, y]                временная плитка
 *   ["zap", idВрага]              вспышка на враге
 *   ["bump", id]                  удариться
 *   ["wait", секунды]
 */
export type TraceEvent = [string, ...(string | number)[]]

export interface Puzzle {
  id: string
  title: string
  /** Реплика помощника Пинга перед заданием */
  intro: string
  task: string
  /** Что доступно в коде: подпись и пояснение */
  api: [string, string][]
  language: 'python' | 'sql'
  starter: string
  solution: string
  hints: string[]
  /** Python: создаёт объекты мира до кода игрока */
  setup?: string
  /** Python: проверка после кода игрока */
  check?: string
  /** SQL: таблицы */
  fixture?: string
  /** SQL: строки результата превращаются в события */
  rowsToTrace?: (rows: unknown[][]) => TraceEvent[]
  /** Декорации, видимые до запуска */
  props: TraceEvent[]
  /** Символы карты, которые откроет решение */
  opens: string[]
  /** Враги, которых решение убирает */
  kills?: string[]
  /** Куда смотрит камера, пока открыт терминал */
  focus: [number, number]
  /** Правдоподобные, но неверные решения — их обязана отсеять проверка */
  wrong?: string[]
  lesson: string
  success: string
}

export interface Level extends MapSpec {
  id: string
  title: string
  topic: string
  story: string
  color: string
  puzzles: [Puzzle, Puzzle]
}
