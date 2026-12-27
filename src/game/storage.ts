import type { GameState } from './engine.ts'

const SAVE_KEY = 'roadmap-hero:game:v1'
const RECORDS_KEY = 'roadmap-hero:game-records:v1'

export interface Records {
  /** Инциденты, которые игрок закрыл сам хотя бы раз */
  solved: string[]
  bestDay: number
  /** Зёрна выигранных партий */
  wins: number[]
}

const EMPTY_RECORDS: Records = { solved: [], bestDay: 0, wins: [] }

function read(key: string): unknown {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // localStorage недоступен (приватный режим) — игра просто не сохранится
  }
}

export function loadGame(): GameState | null {
  const saved = read(SAVE_KEY) as GameState | null
  return saved?.version === 1 && saved.levels && saved.stats ? saved : null
}

export const saveGame = (state: GameState | null): void => write(SAVE_KEY, state)

export function loadRecords(): Records {
  const saved = read(RECORDS_KEY) as Partial<Records> | null
  return {
    ...EMPTY_RECORDS,
    ...saved,
    solved: Array.isArray(saved?.solved) ? saved.solved : [],
    wins: Array.isArray(saved?.wins) ? saved.wins : [],
  }
}

export function updateRecords(patch: (records: Records) => Records): Records {
  const next = patch(loadRecords())
  write(RECORDS_KEY, next)
  return next
}

export function markSolved(id: string): Records {
  return updateRecords((records) =>
    records.solved.includes(id) ? records : { ...records, solved: [...records.solved, id] },
  )
}
