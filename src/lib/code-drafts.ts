/**
 * Черновики кода студента: то, что он написал в редакторе задания.
 *
 * Хранятся только в браузере и НЕ синхронизируются с аккаунтом — в отличие
 * от прогресса. Причина простая: это сотни килобайт текста на пользователя,
 * а ценность имеет факт «задача решена», а не каждая промежуточная правка.
 */
const DRAFTS_KEY = 'roadmap-hero:code-drafts:v1'

type Drafts = Record<string, string>

function readAll(): Drafts {
  try {
    const raw = window.localStorage.getItem(DRAFTS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as Drafts) : {}
  } catch {
    return {}
  }
}

export const draftKey = (courseSlug: string, lessonSlug: string, exerciseId: string) =>
  `${courseSlug}/${lessonSlug}/${exerciseId}`

export function loadDraft(key: string): string | null {
  const value = readAll()[key]
  return typeof value === 'string' ? value : null
}

export function saveDraft(key: string, code: string): void {
  try {
    const drafts = readAll()
    drafts[key] = code
    window.localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts))
  } catch {
    // Приватный режим или переполненное хранилище — работаем без сохранения
  }
}

export function clearDraft(key: string): void {
  try {
    const drafts = readAll()
    delete drafts[key]
    window.localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts))
  } catch {
    // см. saveDraft
  }
}
