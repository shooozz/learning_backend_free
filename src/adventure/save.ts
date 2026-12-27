const KEY = 'roadmap-hero:adventure:v1'

export interface Save {
  /** Сколько секторов пройдено — следующий открыт */
  cleared: number
  solved: string[]
  /** Собранные кристаллы: «сектор:x,y» */
  crystals: string[]
  spent: number
  /** Сколько подсказок открыто в каждом задании */
  hints: Record<string, number>
  drafts: Record<string, string>
}

export const emptySave = (): Save => ({ cleared: 0, solved: [], crystals: [], spent: 0, hints: {}, drafts: {} })

export function loadSave(): Save {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as Partial<Save> | null
    return {
      cleared: Number(raw?.cleared) || 0,
      solved: Array.isArray(raw?.solved) ? raw.solved : [],
      crystals: Array.isArray(raw?.crystals) ? raw.crystals : [],
      spent: Number(raw?.spent) || 0,
      hints: raw?.hints ?? {},
      drafts: raw?.drafts ?? {},
    }
  } catch {
    return emptySave()
  }
}

export function storeSave(save: Save): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(save))
  } catch {
    // приватный режим — прогресс проживёт до закрытия вкладки
  }
}
