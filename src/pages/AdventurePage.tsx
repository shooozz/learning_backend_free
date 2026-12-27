import { lazy, Suspense, useEffect, useState } from 'react'
import { ArrowRight, Check, Gem, Lock } from 'lucide-react'
import { ENDING, levels } from '@/adventure/levels'
import { emptySave, loadSave, storeSave } from '@/adventure/save'
import type { Save } from '@/adventure/save'
import { findCells } from '@/adventure/world'
import { usePageTitle } from '@/hooks/use-page-title'

// three.js тяжёлый: грузим его, только когда игрок входит в сектор
const GameView = lazy(() => import('@/components/adventure/GameView'))

const totalCrystals = levels.reduce((sum, level) => sum + findCells(level.map, 'c').length, 0)

export default function AdventurePage() {
  usePageTitle('Узел-7 — 3D-приключение с кодом')
  const [save, setSave] = useState<Save>(loadSave)
  const [playing, setPlaying] = useState<number | null>(null)
  const [cleared, setCleared] = useState<number | null>(null)

  useEffect(() => storeSave(save), [save])

  const inGame = playing !== null && cleared === null
  useEffect(() => {
    if (!inGame) return
    // Игра занимает весь экран: страница под ней не должна прокручиваться
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [inGame])

  const enter = (index: number) => {
    setCleared(null)
    setPlaying(index)
  }
  const toMap = () => {
    setCleared(null)
    setPlaying(null)
    window.scrollTo({ top: 0 })
  }

  if (inGame) {
    const level = levels[playing]
    return (
      <div className="fixed inset-0 z-[60] bg-[#070b14]">
        <Suspense fallback={<div className="flex h-full items-center justify-center text-white">Загружаем сектор…</div>}>
          <GameView
            key={level.id}
            level={level}
            number={playing + 1}
            save={save}
            onSave={setSave}
            onExit={toMap}
            onClear={() => {
              setSave((s) => ({ ...s, cleared: Math.max(s.cleared, playing + 1) }))
              setCleared(playing)
            }}
          />
        </Suspense>
      </div>
    )
  }

  if (cleared !== null) {
    const level = levels[cleared]
    const last = cleared === levels.length - 1
    const inLevel = findCells(level.map, 'c').length
    const found = save.crystals.filter((c) => c.startsWith(`${level.id}:`)).length
    return (
      <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col justify-center px-4 pb-24 pt-28 sm:px-6">
        <h1 className="font-display text-4xl font-medium tracking-[-0.02em] text-fg sm:text-5xl">
          {last ? 'Узел-7 ожил' : `Сектор «${level.title}» восстановлен`}
        </h1>
        {last && <p className="mt-5 text-base leading-relaxed text-fg-soft">{ENDING}</p>}
        <p className="mt-5 flex items-center gap-2 text-sm text-fg-muted">
          <Gem size={16} className="text-brand" />
          Кристаллы: {found} из {inLevel}
          {found < inLevel && '. До дальних островков можно допрыгнуть рывком'}
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          {!last && (
            <button
              type="button"
              autoFocus
              onClick={() => enter(cleared + 1)}
              className="flex items-center gap-2 rounded bg-brand px-6 py-3 text-sm font-medium text-brand-contrast hover:bg-brand-strong"
            >
              Сектор {cleared + 2}: {levels[cleared + 1].title} <ArrowRight size={16} />
            </button>
          )}
          <button
            type="button"
            onClick={toMap}
            className="rounded border border-line-2 px-6 py-3 text-sm font-medium text-fg hover:border-brand"
          >
            К секторам
          </button>
        </div>
      </div>
    )
  }

  const current = Math.min(save.cleared, levels.length - 1)
  const started = save.cleared > 0 || save.solved.length > 0
  const finished = save.cleared >= levels.length

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-24 pt-28 sm:px-6 lg:px-8">
      <h1 className="font-display text-4xl font-medium tracking-[-0.02em] text-fg sm:text-5xl">Узел-7</h1>
      <p className="mt-4 max-w-2xl text-base leading-relaxed text-fg-soft">
        3D-приключение, в котором дорогу прокладывает ваш код. Вы — ремонтный робот в мёртвом дата-центре:
        исследуйте платформы, уворачивайтесь от глитчей и программируйте мосты, дронов и турели на Python и SQL.
      </p>
      <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
        <button
          type="button"
          onClick={() => {
            // Новое прохождение: мосты снова убраны, код чистый, кристаллы остаются
            if (finished) setSave((s) => ({ ...s, cleared: 0, solved: [], drafts: {} }))
            enter(finished ? 0 : current)
          }}
          className="rounded bg-brand px-6 py-3 text-sm font-medium text-brand-contrast hover:bg-brand-strong"
        >
          {finished ? 'Пройти снова' : started ? `Продолжить: сектор ${current + 1}` : 'Начать игру'}
        </button>
        <span className="flex items-center gap-2 text-sm text-fg-muted">
          <Gem size={16} className="text-brand" /> {save.crystals.length} из {totalCrystals} кристаллов
        </span>
        {started && (
          <button
            type="button"
            onClick={() => {
              if (window.confirm('Стереть прохождение, кристаллы и написанный код?')) setSave(emptySave())
            }}
            className="text-sm text-fg-muted underline-offset-4 hover:text-fg hover:underline"
          >
            Начать с нуля
          </button>
        )}
      </div>

      <ol className="mt-12 border-t border-line">
        {levels.map((level, index) => {
          const done = index < save.cleared
          const locked = index > save.cleared
          return (
            <li key={level.id} className="border-b border-line">
              <button
                type="button"
                disabled={locked}
                onClick={() => enter(index)}
                className="group flex w-full items-center gap-5 py-5 text-left disabled:opacity-45"
              >
                <span
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border-2 font-display text-lg font-medium text-fg"
                  style={{ borderColor: locked ? 'rgb(var(--t-line-2))' : level.color }}
                >
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-fg">{level.title}</span>
                  <span className="mt-0.5 block text-sm text-fg-muted">{level.topic}</span>
                </span>
                {locked ? (
                  <Lock size={17} className="text-fg-muted" aria-label="Закрыт" />
                ) : done ? (
                  <Check size={19} className="text-green-400" aria-label="Пройден" />
                ) : (
                  <ArrowRight size={19} className="text-fg-muted transition-transform group-hover:translate-x-1" />
                )}
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
