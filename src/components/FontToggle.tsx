import { useEffect, useRef, useState } from 'react'
import { Check, Type } from 'lucide-react'
import {
  applyFont,
  applyMono,
  FONT_OPTIONS,
  getStoredFont,
  getStoredMono,
  MONO_OPTIONS,
  preloadFont,
} from '@/lib/fonts'
import type { FontId, MonoId } from '@/lib/fonts'

export default function FontToggle({ className = '' }: { className?: string }) {
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useState<FontId>(() => getStoredFont())
  const [mono, setMono] = useState<MonoId>(() => getStoredMono())
  const containerRef = useRef<HTMLDivElement>(null)

  // Закрываем меню по клику вне и по Esc — привычное поведение выпадашки
  useEffect(() => {
    if (!open) return

    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }

    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const openMenu = () => {
    // Подтягиваем гарнитуры заранее, чтобы образцы в списке были настоящими
    for (const option of [...FONT_OPTIONS, ...MONO_OPTIONS]) preloadFont(option.id)
    setOpen((value) => !value)
  }

  const choose = (id: FontId) => {
    applyFont(id)
    setCurrent(id)
    setOpen(false)
  }

  const chooseMono = (id: MonoId) => {
    applyMono(id)
    setMono(id)
    setOpen(false)
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={openMenu}
        title="Шрифт интерфейса"
        aria-label="Шрифт интерфейса"
        aria-expanded={open}
        className={`text-fg-muted hover:text-fg transition-colors ${className}`}
      >
        <Type size={18} />
      </button>

      {open && (
        <div className="absolute right-0 top-9 z-50 w-64 overflow-hidden rounded-lg border border-line bg-surface shadow-xl">
          <div className="border-b border-line px-4 py-2 text-xs uppercase tracking-wide text-fg-muted">
            Шрифт интерфейса
          </div>
          {FONT_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => choose(option.id)}
              className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface-2 ${
                current === option.id ? 'text-brand' : 'text-fg'
              }`}
            >
              <span className="min-w-0">
                <span className="block text-sm" style={{ fontFamily: option.preview }}>
                  {option.label}
                </span>
                <span className="mt-0.5 block truncate text-xs text-fg-muted">{option.hint}</span>
              </span>
              {current === option.id && <Check size={15} className="flex-shrink-0" />}
            </button>
          ))}

          <div className="border-y border-line px-4 py-2 text-xs uppercase tracking-wide text-fg-muted">
            Шрифт кода
          </div>
          {MONO_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => chooseMono(option.id)}
              className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface-2 ${
                mono === option.id ? 'text-brand' : 'text-fg'
              }`}
            >
              <span className="min-w-0">
                <span className="block text-sm" style={{ fontFamily: option.preview }}>
                  {option.label}
                </span>
                <span className="mt-0.5 block truncate text-xs text-fg-muted">{option.hint}</span>
              </span>
              {mono === option.id && <Check size={15} className="flex-shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
