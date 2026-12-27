import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, CheckCircle2, LifeBuoy, Search, Siren } from 'lucide-react'
import { useProgress } from '@/context/progress-store'
import { CLUE_SECONDS, ESCALATE_COST, WRONG_SECONDS } from '@/game/engine'
import type { Resolution } from '@/game/engine'
import type { Incident } from '@/game/types'
import { stableOrder } from '@/lib/shuffle'
import HotfixEditor from './HotfixEditor'

interface IncidentPanelProps {
  incident: Incident
  /** В тренировке нет ни денег, ни времени — цены не показываем */
  practice?: boolean
  /** Мониторинг куплен: первая улика не тратит время */
  freeClue?: boolean
  /** Меняет порядок вариантов от партии к партии */
  shuffleKey?: string
  onSpend?: (seconds: number) => void
  /** Вызывается по кнопке «Продолжить», когда игрок прочитал разбор */
  onResolved: (resolution: Resolution) => void
}

export default function IncidentPanel({
  incident,
  practice = false,
  freeClue = false,
  shuffleKey = '',
  onSpend,
  onResolved,
}: IncidentPanelProps) {
  const { isLessonCompleted } = useProgress()
  const [courseSlug, lessonSlug] = incident.lesson.split('/')
  const studied = isLessonCompleted(courseSlug, lessonSlug)

  const [opened, setOpened] = useState<number[]>([])
  const [tried, setTried] = useState<number[]>([])
  const [failures, setFailures] = useState(0)
  const [resolution, setResolution] = useState<Resolution | null>(null)

  const options = incident.options ?? []
  const order = useMemo(
    () => stableOrder(incident.options?.length ?? 0, `${incident.id}/${shuffleKey}`),
    [incident, shuffleKey],
  )
  // Пройденный урок вычёркивает одну неверную версию
  const struck = studied ? order.find((i) => !options[i].correct) : undefined

  const openClue = (index: number) => {
    if (opened.includes(index)) return
    if (!(freeClue && opened.length === 0)) onSpend?.(CLUE_SECONDS)
    setOpened([...opened, index])
  }

  const fail = () => {
    setFailures((n) => n + 1)
    onSpend?.(WRONG_SECONDS)
  }

  const choose = (index: number) => {
    if (resolution || tried.includes(index)) return
    setTried([...tried, index])
    if (options[index].correct) setResolution({ clean: failures === 0, escalated: false })
    else fail()
  }

  const lastTried = tried[tried.length - 1]
  const correct = options.find((o) => o.correct)

  return (
    <section className="rounded-xl border border-red-400/40 bg-surface p-5 sm:p-7" aria-label={incident.title}>
      <div className="flex items-center gap-2.5 text-red-400">
        <Siren size={18} />
        <span className="text-sm font-medium">{incident.hotfix ? 'Инцидент, нужен код' : 'Инцидент'}</span>
      </div>
      <h2 className="font-display mt-2 text-2xl font-medium text-fg">{incident.title}</h2>
      <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-fg-soft">{incident.alert}</p>

      {/* Улики */}
      <div className="mt-6 flex flex-wrap gap-2.5">
        {incident.clues.map((clue, index) => (
          <button
            key={clue.label}
            type="button"
            onClick={() => openClue(index)}
            disabled={opened.includes(index)}
            className="flex items-center gap-2 rounded border border-line-2 px-3.5 py-2 text-sm text-fg transition-colors hover:border-brand disabled:cursor-default disabled:text-fg-muted disabled:hover:border-line-2"
          >
            <Search size={14} />
            {clue.label}
            {!practice && !opened.includes(index) && (
              <span className="text-xs text-fg-muted">
                {freeClue && opened.length === 0 ? 'сразу' : `${CLUE_SECONDS} с`}
              </span>
            )}
          </button>
        ))}
      </div>
      {opened.map((index) => (
        <div key={index} className="mt-3 overflow-hidden rounded-lg border border-[#1A1A1A] bg-[#0A0A0A]">
          <div className="border-b border-[#1A1A1A] px-4 py-2 text-xs text-[#8A8A8A]">{incident.clues[index].label}</div>
          <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-relaxed text-[#d8dee9]">
            {incident.clues[index].output}
          </pre>
        </div>
      ))}

      {!resolution && (
        <div className="mt-7">
          {incident.hotfix ? (
            <HotfixEditor
              hotfix={incident.hotfix}
              freeHint={studied}
              onFail={fail}
              onPass={(usedHints) => setResolution({ clean: failures === 0 && !usedHints, escalated: false })}
            />
          ) : (
            <>
              <h3 className="text-sm font-medium text-fg">Что делаем?</h3>
              <div className="mt-3 max-w-3xl space-y-2.5">
                {order.map((index) => {
                  const wrong = tried.includes(index)
                  const excluded = index === struck
                  return (
                    <button
                      key={index}
                      type="button"
                      disabled={wrong || excluded}
                      onClick={() => choose(index)}
                      className={`block w-full rounded-lg border px-4 py-3 text-left text-sm leading-relaxed transition-colors ${
                        wrong
                          ? 'border-red-400/40 bg-red-400/10 text-fg-muted'
                          : excluded
                            ? 'border-line text-fg-faint line-through'
                            : 'border-line-2 text-fg-soft hover:border-brand hover:text-fg'
                      }`}
                    >
                      {options[index].text}
                    </button>
                  )
                })}
              </div>
              {lastTried !== undefined && (
                <p role="status" className="mt-4 max-w-3xl text-sm leading-relaxed text-fg-soft">
                  <span className="font-medium text-red-400">
                    Не помогло{practice ? '' : `, прошло ${WRONG_SECONDS} секунд`}.
                  </span>{' '}
                  {options[lastTried].feedback}
                </p>
              )}
            </>
          )}

          {studied && (
            <p className="mt-4 text-xs text-fg-muted">
              Вы прошли урок на эту тему: {incident.hotfix ? 'первая подсказка уже открыта' : 'одна неверная версия вычеркнута'}.
            </p>
          )}

          <button
            type="button"
            onClick={() => setResolution({ clean: false, escalated: true })}
            className="mt-6 flex items-center gap-2 text-sm text-fg-muted transition-colors hover:text-fg"
          >
            <LifeBuoy size={15} />
            {practice ? 'Показать решение' : `Позвать сеньора за $${ESCALATE_COST}`}
          </button>
        </div>
      )}

      {resolution && (
        <div role="status" className="mt-7 rounded-lg border border-green-400/40 bg-green-400/5 p-5">
          <div className="flex items-center gap-2 text-sm font-medium text-green-400">
            <CheckCircle2 size={17} />
            {resolution.escalated ? 'Вот как это решается' : resolution.clean ? 'Починили с первой попытки' : 'Починили'}
          </div>
          {correct && (
            <p className="mt-3 max-w-3xl text-sm leading-relaxed text-fg-soft">
              <span className="font-medium text-fg">{correct.text}.</span> {correct.feedback}
            </p>
          )}
          {incident.hotfix && resolution.escalated && (
            <pre className="mt-3 overflow-x-auto rounded-lg bg-[#0A0A0A] p-4 font-mono text-[13px] leading-relaxed text-[#d8dee9]">
              {incident.hotfix.solution}
            </pre>
          )}
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-fg-soft">{incident.principle}</p>
          <div className="mt-5 flex flex-wrap items-center gap-4">
            <button
              type="button"
              autoFocus
              onClick={() => onResolved(resolution)}
              className="rounded bg-brand px-5 py-2.5 text-sm font-medium text-brand-contrast transition-colors hover:bg-brand-strong"
            >
              {practice ? 'К журналу инцидентов' : 'Вернуться на смену'}
            </button>
            <Link
              to={`/courses/${incident.lesson}`}
              // Посреди смены урок открываем рядом, чтобы не потерять ход разбора
              target={practice ? undefined : '_blank'}
              className="flex items-center gap-2 text-sm text-brand hover:underline"
            >
              <BookOpen size={15} />
              Урок на эту тему
            </Link>
          </div>
        </div>
      )}
    </section>
  )
}
