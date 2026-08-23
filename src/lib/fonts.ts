/**
 * Выбор шрифта интерфейса.
 *
 * Устроено так же, как темы: на <html> вешается класс, а сам шрифт берётся
 * из CSS-переменных --font-sans / --font-display (см. src/index.css).
 * Файлы шрифтов подгружаются только когда их действительно выбрали —
 * незачем тянуть четыре гарнитуры ради одной.
 */

export type FontId = 'inter' | 'manrope' | 'nunito' | 'golos'

export interface FontOption {
  id: FontId
  /** Название в переключателе */
  label: string
  /** Чем этот шрифт отличается — короткая подсказка для выбора */
  hint: string
  /** Семейство для превью прямо в списке выбора */
  preview: string
  /** Адрес Google Fonts; у шрифта по умолчанию его нет — он уже в index.css */
  href?: string
}

export const FONT_OPTIONS: FontOption[] = [
  {
    id: 'inter',
    label: 'Inter',
    hint: 'Строгий, по умолчанию',
    preview: "'Inter', system-ui, sans-serif",
  },
  {
    id: 'manrope',
    label: 'Manrope',
    hint: 'Мягкий, округлые формы',
    preview: "'Manrope', system-ui, sans-serif",
    href: 'https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&display=swap',
  },
  {
    id: 'nunito',
    label: 'Nunito',
    hint: 'Самый мягкий, для долгого чтения',
    preview: "'Nunito', system-ui, sans-serif",
    href: 'https://fonts.googleapis.com/css2?family=Nunito:wght@400;500;600;700&display=swap',
  },
  {
    id: 'golos',
    label: 'Golos Text',
    hint: 'Спокойный, отличная кириллица',
    preview: "'Golos Text', system-ui, sans-serif",
    href: 'https://fonts.googleapis.com/css2?family=Golos+Text:wght@400;500;600;700&display=swap',
  },
]

/** Шрифт кода: системный моноширинный или JetBrains Mono */
export type MonoId = 'system' | 'jetbrains'

export interface MonoOption {
  id: MonoId
  label: string
  hint: string
  preview: string
  href?: string
}

export const MONO_OPTIONS: MonoOption[] = [
  {
    id: 'system',
    label: 'Системный',
    hint: 'Ничего не загружается',
    preview: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: 'jetbrains',
    label: 'JetBrains Mono',
    hint: 'Мягче и просторнее для кода',
    preview: "'JetBrains Mono', ui-monospace, monospace",
    href: 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;700&display=swap',
  },
]

const STORAGE_KEY = 'roadmap-hero:font:v1'
const MONO_STORAGE_KEY = 'roadmap-hero:font-mono:v1'
export const DEFAULT_FONT: FontId = 'inter'
export const DEFAULT_MONO: MonoId = 'system'

const isFontId = (value: unknown): value is FontId =>
  FONT_OPTIONS.some((option) => option.id === value)

export function getStoredFont(): FontId {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    return isFontId(stored) ? stored : DEFAULT_FONT
  } catch {
    return DEFAULT_FONT
  }
}

const isMonoId = (value: unknown): value is MonoId =>
  MONO_OPTIONS.some((option) => option.id === value)

export function getStoredMono(): MonoId {
  try {
    const stored = window.localStorage.getItem(MONO_STORAGE_KEY)
    return isMonoId(stored) ? stored : DEFAULT_MONO
  } catch {
    return DEFAULT_MONO
  }
}

/** Подключает файл шрифта один раз — повторные вызовы ничего не делают */
export function preloadFont(id: FontId | MonoId): void {
  const option = [...FONT_OPTIONS, ...MONO_OPTIONS].find((item) => item.id === id)
  if (!option?.href) return
  if (document.querySelector(`link[data-font="${id}"]`)) return

  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = option.href
  link.dataset.font = id
  document.head.appendChild(link)
}

/** Применяет шрифт к странице и запоминает выбор */
export function applyFont(id: FontId, persist = true): void {
  preloadFont(id)

  const root = document.documentElement
  for (const option of FONT_OPTIONS) {
    root.classList.toggle(`font-${option.id}`, option.id === id)
  }

  if (persist) {
    try {
      window.localStorage.setItem(STORAGE_KEY, id)
    } catch {
      // Приватный режим — выбор просто не сохранится до перезагрузки
    }
  }
}

/** Применяет шрифт кода: класс на <html> переключает переменную --font-mono */
export function applyMono(id: MonoId, persist = true): void {
  preloadFont(id)

  document.documentElement.classList.toggle('font-mono-jetbrains', id === 'jetbrains')

  if (persist) {
    try {
      window.localStorage.setItem(MONO_STORAGE_KEY, id)
    } catch {
      // см. applyFont
    }
  }
}

/**
 * Вызывается до первого рендера (см. main.tsx): иначе страница на мгновение
 * покажется дефолтным шрифтом и «прыгнет» на выбранный.
 */
export function initFont(): void {
  applyFont(getStoredFont(), false)
  applyMono(getStoredMono(), false)
}
