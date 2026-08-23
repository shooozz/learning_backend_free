import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Code2,
  Eye,
  EyeOff,
  Info,
  Lightbulb,
  Loader2,
  Maximize2,
  Minimize2,
  Play,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import { useProgress } from '@/context/progress-store'
import { clearDraft, draftKey, loadDraft, saveDraft } from '@/lib/code-drafts'
import { isBrowserRunnable } from '@/lib/runtime/capabilities'
import { runPython } from '@/lib/runtime/python'
import { checkSql, runSql } from '@/lib/runtime/sql'
import type { SqlTable } from '@/lib/runtime/sql'
import type { CodeExercise } from '@/types/course'
import CodeBlock from './CodeBlock'
import RichText from './RichText'

// CodeMirror весит ~350 КБ: грузим его отдельным чанком, чтобы страницы
// с одними квизами (например, сборник по карьере) его вообще не тянули
const CodeEditor = lazy(() => import('./CodeEditor'))

// Первый запуск Python тянет рантайм с CDN (~10 МБ) — предупреждаем об этом
// один раз за сессию, дальше он лежит в кэше браузера
let pythonWarmed = false

type RunState =
  | { kind: 'idle' }
  | { kind: 'running'; mode: 'run' | 'check' }
  | { kind: 'output'; stdout: string; tables?: SqlTable[] }
  | { kind: 'passed'; stdout?: string; tables?: SqlTable[] }
  | {
      kind: 'failed'
      message: string
      stdout?: string
      tables?: SqlTable[]
      expected?: SqlTable
      actual?: SqlTable
      /** Ожидаемый вывод программы — при сверке Python-задачи с эталоном */
      expectedOutput?: string
    }
  | { kind: 'unavailable'; message: string; stdout?: string }
  | { kind: 'error'; message: string; stdout?: string; frames?: string[] }

/** На узком экране в полноэкранном режиме условие и редактор — разные вкладки */
type MobileTab = 'task' | 'code'

interface CodeTaskCardProps {
  exercise: CodeExercise
  courseSlug: string
  lessonSlug: string
  number: number
}

function ResultTable({ table, caption }: { table: SqlTable; caption?: string }) {
  return (
    <div className="mt-2">
      {caption && <div className="mb-1 text-xs text-fg-muted">{caption}</div>}
      <div className="overflow-x-auto rounded border border-[#1A1A1A]">
        <table className="w-full border-collapse text-left font-mono text-xs">
          <thead>
            <tr className="border-b border-[#1A1A1A] bg-[#0F0F0F]">
              {table.columns.map((column, index) => (
                <th key={index} className="whitespace-nowrap px-3 py-2 font-medium text-[#8A8A8A]">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.values.slice(0, 50).map((row, rowIndex) => (
              <tr key={rowIndex} className="border-b border-[#1A1A1A] last:border-b-0">
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex} className="whitespace-nowrap px-3 py-1.5 text-[#D6D6D6]">
                    {cell === null ? <span className="text-[#666]">NULL</span> : String(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.values.length > 50 && (
        <div className="mt-1 text-xs text-fg-faint">
          Показаны первые 50 строк из {table.values.length}.
        </div>
      )}
    </div>
  )
}

export default function CodeTaskCard({ exercise, courseSlug, lessonSlug, number }: CodeTaskCardProps) {
  const { isExerciseCompleted, setExerciseCompleted } = useProgress()
  const completed = isExerciseCompleted(courseSlug, lessonSlug, exercise.id)

  const key = useMemo(
    () => draftKey(courseSlug, lessonSlug, exercise.id),
    [courseSlug, lessonSlug, exercise.id],
  )
  const initialCode = exercise.starterCode ?? ''

  const [hintsShown, setHintsShown] = useState(0)
  // Открытые подсказки можно свернуть: счётчик при этом сохраняется,
  // чтобы не открывать их заново по одной
  const [hintsCollapsed, setHintsCollapsed] = useState(false)
  const [solutionOpen, setSolutionOpen] = useState(false)
  const [code, setCode] = useState(() => loadDraft(key) ?? initialCode)
  const [result, setResult] = useState<RunState>({ kind: 'idle' })
  const [coldStart, setColdStart] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [mobileTab, setMobileTab] = useState<MobileTab>('code')

  // Переход к другому заданию: подсказки, решение и результат прошлой задачи
  // не должны «переезжать» на новую. Сброс делается прямо во время рендера
  // (рекомендованный React способ), чтобы эффекты ниже увидели уже новое
  // состояние и не сохранили чужой черновик
  const [renderedKey, setRenderedKey] = useState(key)
  if (renderedKey !== key) {
    setRenderedKey(key)
    setHintsShown(0)
    setHintsCollapsed(false)
    setSolutionOpen(false)
    setResult({ kind: 'idle' })
    setCode(loadDraft(key) ?? initialCode)
    setFullscreen(false)
  }

  // Черновик пишем с задержкой: набор текста не должен дёргать localStorage на каждый символ
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (code === initialCode) clearDraft(key)
      else saveDraft(key, code)
    }, 500)
    return () => window.clearTimeout(timer)
  }, [code, initialCode, key])

  // Полный экран: Esc закрывает, фон под ним не прокручивается
  useEffect(() => {
    if (!fullscreen) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFullscreen(false)
    }
    document.addEventListener('keydown', onKeyDown)

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [fullscreen])

  // Часть заданий по своей природе требует сервера или внешних сервисов
  // (FastAPI, Redis, Celery) — их браузерный Python выполнить не может
  const runnable = isBrowserRunnable(exercise)
  const canRunPython = runnable && exercise.language === 'python'
  const canRunSql = runnable && exercise.language === 'sql'
  // Проверить можно всё, что исполняется: у Python при отсутствии авторских
  // тестов эталоном служит решение автора (сверяем вывод программы)
  const checkable = runnable
  // Точная проверка поведения (assert'ы или сравнение выборок) против
  // приблизительной сверки вывода — от этого зависит подпись бейджа
  const authoredCheck = (canRunPython && Boolean(exercise.tests)) || canRunSql
  const busy = result.kind === 'running'

  const execute = async (mode: 'run' | 'check') => {
    if (!runnable || busy) return
    setResult({ kind: 'running', mode })
    if (canRunPython && !pythonWarmed) setColdStart(true)

    const source = code

    if (canRunPython) {
      const response = await runPython(
        source,
        mode === 'check'
          ? exercise.tests
            ? { tests: exercise.tests }
            : { solution: exercise.solution }
          : {},
      )
      pythonWarmed = true
      setColdStart(false)

      if (response.status === 'ok') {
        if (mode === 'check') {
          setExerciseCompleted(courseSlug, lessonSlug, exercise.id, true)
          setResult({ kind: 'passed', stdout: response.stdout })
        } else {
          setResult({ kind: 'output', stdout: response.stdout })
        }
        return
      }
      if (response.status === 'test-failed') {
        const raw = response.error ?? 'Проверка не пройдена.'
        // Упавший assert: его сообщение и есть подсказка студенту, служебный
        // префикс «AssertionError:» ничего не добавляет. Любое другое
        // исключение означает, что код студента сломался на тестовых данных
        const isAssert = response.errorType === 'AssertionError'
        setResult({
          kind: 'failed',
          message: isAssert
            ? raw.replace(/^AssertionError:\s*/, '')
            : `Код упал на проверочных данных:\n${raw}`,
          stdout: response.stdout,
        })
        return
      }
      if (response.status === 'output-diff') {
        setResult({
          kind: 'failed',
          message: 'Вывод вашей программы отличается от ожидаемого.',
          stdout: response.stdout,
          expectedOutput: response.expected,
        })
        return
      }
      if (response.status === 'check-unavailable') {
        setResult({
          kind: 'unavailable',
          message: response.error ?? 'Автоматическая проверка для этой задачи недоступна.',
          stdout: response.stdout,
        })
        return
      }
      setResult({
        kind: 'error',
        message: response.error ?? 'Не удалось выполнить код.',
        frames: response.frames,
        stdout: response.stdout,
      })
      return
    }

    // SQL
    if (mode === 'check') {
      const check = await checkSql(source, exercise.solution, exercise.fixture)
      if (check.status === 'passed') {
        setExerciseCompleted(courseSlug, lessonSlug, exercise.id, true)
        setResult({ kind: 'passed', tables: check.tables })
      } else if (check.status === 'failed') {
        setResult({
          kind: 'failed',
          message: check.reason,
          tables: check.tables,
          expected: check.expected,
          actual: check.actual,
        })
      } else {
        setResult({ kind: 'error', message: check.error })
      }
      return
    }

    const response = await runSql(source, exercise.fixture)
    if (response.status === 'ok') setResult({ kind: 'output', stdout: '', tables: response.tables })
    else setResult({ kind: 'error', message: response.error ?? 'Ошибка выполнения запроса.' })
  }

  const reset = () => {
    setCode(initialCode)
    clearDraft(key)
    setResult({ kind: 'idle' })
  }

  const secondaryButton =
    'flex items-center gap-1.5 rounded border border-line px-4 py-2 text-sm text-fg-dim transition-colors hover:border-line-2 hover:text-fg disabled:cursor-not-allowed disabled:opacity-50'

  // ---------- Раскладка ----------
  // Обычный режим — карточка в потоке страницы. Полноэкранный — панель поверх
  // всего окна: слева условие, справа редактор; на узком экране вместо колонок
  // вкладки, иначе редактор остался бы в четверть экрана
  const shellClass = fullscreen
    ? 'fixed inset-0 z-[60] flex h-[100dvh] flex-col bg-base'
    : 'overflow-hidden rounded-xl border border-line bg-surface'

  const gridClass = fullscreen
    ? 'min-h-0 flex-1 gap-4 p-4 sm:p-5 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-6 lg:overflow-hidden'
    : 'grid gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-8'

  const taskColumnClass = fullscreen
    ? `min-w-0 lg:h-full lg:overflow-y-auto lg:pr-2 ${mobileTab === 'task' ? 'flex h-full flex-col overflow-y-auto' : 'hidden'} lg:block`
    : 'min-w-0'

  const codeColumnClass = fullscreen
    ? `min-w-0 flex-col lg:flex lg:h-full lg:min-h-0 ${mobileTab === 'code' ? 'flex h-full min-h-0' : 'hidden'}`
    : 'min-w-0'

  const tabButton = (tab: MobileTab, label: string) => (
    <button
      type="button"
      onClick={() => setMobileTab(tab)}
      className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
        mobileTab === tab ? 'bg-brand text-brand-contrast' : 'text-fg-muted hover:text-fg'
      }`}
    >
      {label}
    </button>
  )

  const fullscreenToggle = (
    <button
      type="button"
      onClick={() => setFullscreen((value) => !value)}
      title={fullscreen ? 'Свернуть (Esc)' : 'Развернуть задание на весь экран'}
      aria-label={fullscreen ? 'Свернуть задание' : 'Развернуть задание на весь экран'}
      className="flex items-center gap-1.5 rounded border border-line px-2 py-1 text-fg-muted transition-colors hover:border-line-2 hover:text-fg"
    >
      {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
      <span className="hidden text-xs sm:inline">{fullscreen ? 'Свернуть' : 'Во весь экран'}</span>
    </button>
  )

  return (
    // Внешняя обёртка всегда остаётся в потоке страницы: отступы вроде
    // space-y родительского списка достаются ей, а не полноэкранной панели
    // (margin сдвинул бы даже position: fixed). Структура DOM при этом
    // одинакова в обоих режимах — редактор не пересоздаётся
    <div>
      <div className={shellClass}>
      {/* Шапка полноэкранного режима: что за задание, вкладки и выход */}
      {fullscreen && (
        <div className="flex flex-shrink-0 items-center gap-3 border-b border-line bg-surface px-4 py-3">
          <span className="flex flex-shrink-0 items-center gap-2 text-xs font-semibold uppercase tracking-[0.05em] text-brand">
            <Code2 size={14} />
            Задание {number}
          </span>
          <h3 className="min-w-0 flex-1 truncate text-sm font-medium text-fg">{exercise.title}</h3>
          {completed && (
            <span className="hidden flex-shrink-0 items-center gap-1.5 rounded-full border border-green-400/30 bg-green-400/10 px-2.5 py-1 text-xs font-medium text-green-400 sm:flex">
              <CheckCircle2 size={12} />
              Выполнено
            </span>
          )}
          <div className="flex flex-shrink-0 items-center gap-2">
            <div className="flex items-center gap-1 rounded border border-line p-0.5 lg:hidden">
              {tabButton('task', 'Условие')}
              {tabButton('code', 'Код')}
            </div>
            {fullscreenToggle}
          </div>
        </div>
      )}

      <div className={gridClass}>
        {/* ---------- Левая колонка: о задаче ---------- */}
        <div className={taskColumnClass}>
          {!fullscreen && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.05em] text-brand">
                <Code2 size={14} />
                Задание {number}
              </div>
              <div className="flex items-center gap-2">
                {checkable && (
                  <span className="flex items-center gap-1.5 rounded-full border border-brand/30 bg-brand/10 px-3 py-1 text-xs font-medium text-brand">
                    <ShieldCheck size={13} />
                    {authoredCheck ? 'Автопроверка' : 'Сверка с эталоном'}
                  </span>
                )}
                {completed && (
                  <span className="flex items-center gap-1.5 rounded-full border border-green-400/30 bg-green-400/10 px-3 py-1 text-xs font-medium text-green-400">
                    <CheckCircle2 size={13} />
                    Выполнено
                  </span>
                )}
              </div>
            </div>
          )}

          {!fullscreen && (
            <h3 className="font-display mt-3 text-lg font-medium text-fg">{exercise.title}</h3>
          )}
          <p className={`text-sm leading-relaxed text-fg-dim ${fullscreen ? '' : 'mt-2'}`}>
            <RichText text={exercise.description} />
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            {hintsShown < exercise.hints.length && (
              <button
                type="button"
                onClick={() => {
                  setHintsShown((n) => n + 1)
                  // Новую подсказку показываем сразу, даже если блок был свёрнут
                  setHintsCollapsed(false)
                }}
                className={secondaryButton}
              >
                <Lightbulb size={14} />
                Подсказка ({hintsShown + 1}/{exercise.hints.length})
              </button>
            )}
            {hintsShown > 0 && (
              <button
                type="button"
                onClick={() => setHintsCollapsed((value) => !value)}
                className={secondaryButton}
              >
                {hintsCollapsed ? <Eye size={14} /> : <EyeOff size={14} />}
                {hintsCollapsed ? `Показать подсказки (${hintsShown})` : 'Скрыть подсказки'}
              </button>
            )}
            <button type="button" onClick={() => setSolutionOpen((open) => !open)} className={secondaryButton}>
              {solutionOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              {solutionOpen ? 'Скрыть решение' : 'Показать решение'}
            </button>
          </div>

          {hintsShown > 0 && !hintsCollapsed && (
            <div className="mt-4 space-y-3">
              {exercise.hints.slice(0, hintsShown).map((hint, i) => (
                <div key={i} className="rounded-lg border border-green-400/30 bg-green-400/5 p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-green-400">
                    <Lightbulb size={13} />
                    Подсказка {i + 1}
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-fg-soft">
                    <RichText text={hint} />
                  </p>
                </div>
              ))}
            </div>
          )}

          {solutionOpen && (
            <div className="mt-4">
              <p className="mb-3 text-xs text-fg-muted">
                Сначала попробуйте решить самостоятельно — так материал закрепится намного лучше.
              </p>
              <CodeBlock code={exercise.solution} language={exercise.language} filename="Решение" />
            </div>
          )}

          {!runnable && (
            <p className="mt-4 text-xs leading-relaxed text-fg-muted">
              {exercise.language === 'python'
                ? 'Это задание нельзя выполнить в браузере: решению нужен настоящий сервер или внешний сервис. Напишите код здесь, сверьтесь с решением автора и отметьте выполнение сами.'
                : 'Для этого языка запуск в браузере не предусмотрен: напишите код, сверьтесь с решением автора и отметьте выполнение сами.'}
            </p>
          )}
        </div>

        {/* ---------- Правая колонка: редактор и запуск ---------- */}
        <div className={codeColumnClass}>
          <div className="mb-1.5 flex flex-shrink-0 items-center justify-between gap-3 text-xs text-fg-muted">
            <span className="truncate">
              {runnable ? 'Ваш код — выполняется прямо в браузере' : 'Ваш код'}
            </span>
            <div className="flex flex-shrink-0 items-center gap-3">
              {runnable && <span className="hidden lg:inline">Ctrl/Cmd + Enter — запустить</span>}
              {!fullscreen && fullscreenToggle}
            </div>
          </div>

          <Suspense
            fallback={
              <div
                className={`rounded-lg border border-[#1A1A1A] bg-[#0A0A0A] ${
                  fullscreen ? 'min-h-0 flex-1' : 'h-[320px]'
                }`}
              />
            }
          >
            <CodeEditor
              value={code}
              onChange={setCode}
              language={exercise.language}
              onRun={() => void execute('run')}
              placeholder={
                runnable ? 'Напишите решение здесь…' : 'Напишите решение здесь (проверка вручную)…'
              }
              // В полноэкранном режиме редактор забирает всю свободную высоту
              className={
                fullscreen ? 'min-h-0 flex-1 [--editor-h:100%] [--editor-max-h:100%] [--editor-min-h:0px]' : ''
              }
            />
          </Suspense>

          <div className="mt-4 flex flex-shrink-0 flex-wrap items-center gap-3">
            {runnable && (
              <button
                type="button"
                onClick={() => void execute('run')}
                disabled={busy}
                className="flex items-center gap-1.5 rounded border border-brand px-4 py-2 text-sm text-brand transition-colors hover:bg-brand hover:text-brand-contrast disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy && result.mode === 'run' ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Play size={14} />
                )}
                Запустить
              </button>
            )}
            {checkable && (
              <button
                type="button"
                onClick={() => void execute('check')}
                disabled={busy}
                className="flex items-center gap-1.5 rounded bg-brand px-5 py-2 text-sm font-medium text-brand-contrast transition-colors hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy && result.mode === 'check' ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <ShieldCheck size={14} />
                )}
                Проверить
              </button>
            )}
            <button type="button" onClick={reset} disabled={busy} className={secondaryButton}>
              <RotateCcw size={14} />
              Сбросить
            </button>

            {/* Ручная отметка остаётся там, где авторской проверки нет: языки
                без рантайма и Python-задачи, которые сверяются лишь по выводу */}
            {!authoredCheck && (
              <button
                type="button"
                onClick={() => setExerciseCompleted(courseSlug, lessonSlug, exercise.id, !completed)}
                className={`flex items-center gap-2 rounded px-4 py-2 text-sm font-medium transition-colors sm:ml-auto ${
                  completed
                    ? 'border border-green-400/40 bg-green-400/10 text-green-400 hover:bg-green-400/15'
                    : 'border border-line text-fg-dim hover:border-line-2 hover:text-fg'
                }`}
              >
                {completed ? <CheckCircle2 size={16} /> : <Circle size={16} />}
                {completed ? 'Выполнено' : 'Отметить выполненным'}
              </button>
            )}
          </div>

          {coldStart && (
            <p className="mt-3 flex-shrink-0 text-xs text-fg-muted">
              Первый запуск загружает Python в браузер (~10 МБ) — дальнейшие запуски мгновенные.
            </p>
          )}

          {/* Результат выполнения. На весь экран он живёт в своей области
              прокрутки, чтобы длинный вывод не выталкивал редактор */}
          {result.kind !== 'idle' && result.kind !== 'running' && (
            <div className={`mt-4 ${fullscreen ? 'max-h-[38%] flex-shrink-0 overflow-y-auto' : ''}`}>
              {result.kind === 'passed' && (
                <div className="rounded-lg border border-green-400/30 bg-green-400/5 p-4">
                  <div className="flex items-center gap-2 text-sm font-medium text-green-400">
                    <CheckCircle2 size={15} />
                    Все проверки пройдены — задание засчитано
                  </div>
                  {result.stdout && (
                    <pre className="mt-3 overflow-x-auto font-mono text-xs leading-relaxed text-fg-soft">
                      {result.stdout}
                    </pre>
                  )}
                  {result.tables?.map((table, i) => (
                    <ResultTable key={i} table={table} />
                  ))}
                </div>
              )}

              {result.kind === 'failed' && (
                <div className="rounded-lg border border-red-400/30 bg-red-400/5 p-4">
                  <div className="flex items-center gap-2 text-sm font-medium text-red-400">
                    <XCircle size={15} />
                    Проверка не пройдена
                  </div>
                  <pre className="mt-2 overflow-x-auto whitespace-pre-wrap font-mono text-xs leading-relaxed text-fg-soft">
                    {result.message}
                  </pre>
                  {result.expected && <ResultTable table={result.expected} caption="Ожидалось:" />}
                  {result.actual && <ResultTable table={result.actual} caption="Получилось:" />}
                  {result.expectedOutput !== undefined && (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div>
                        <div className="mb-1 text-xs text-fg-muted">Ожидалось:</div>
                        <pre className="overflow-x-auto rounded border border-line bg-[#0A0A0A] p-3 font-mono text-xs leading-relaxed text-[#D6D6D6]">
                          {result.expectedOutput.trim() || '(пусто)'}
                        </pre>
                      </div>
                      <div>
                        <div className="mb-1 text-xs text-fg-muted">Ваш вывод:</div>
                        <pre className="overflow-x-auto rounded border border-line bg-[#0A0A0A] p-3 font-mono text-xs leading-relaxed text-[#D6D6D6]">
                          {(result.stdout ?? '').trim() || '(пусто)'}
                        </pre>
                      </div>
                    </div>
                  )}
                  {/* При сверке вывод уже показан в панели «Ваш вывод» — не дублируем */}
                  {result.stdout && result.expectedOutput === undefined && (
                    <pre className="mt-3 overflow-x-auto font-mono text-xs leading-relaxed text-fg-muted">
                      {result.stdout}
                    </pre>
                  )}
                </div>
              )}

              {result.kind === 'unavailable' && (
                <div className="rounded-lg border border-amber-400/30 bg-amber-400/5 p-4">
                  <div className="flex items-center gap-2 text-sm font-medium text-amber-400">
                    <Info size={15} />
                    Автоматическая проверка недоступна
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-fg-dim">{result.message}</p>
                  <p className="mt-1 text-xs text-fg-muted">
                    Сравните свой код с решением автора и отметьте задание выполненным вручную.
                  </p>
                  {result.stdout && (
                    <pre className="mt-3 overflow-x-auto font-mono text-xs leading-relaxed text-fg-muted">
                      {result.stdout}
                    </pre>
                  )}
                </div>
              )}

              {result.kind === 'error' && (
                <div className="rounded-lg border border-red-400/30 bg-red-400/5 p-4">
                  <div className="text-xs font-semibold uppercase tracking-wide text-red-400">
                    Ошибка выполнения
                  </div>
                  <pre className="mt-2 overflow-x-auto whitespace-pre-wrap font-mono text-xs leading-relaxed text-fg-soft">
                    {result.message}
                  </pre>
                  {result.frames && result.frames.length > 0 && (
                    <div className="mt-2">
                      <div className="text-xs text-fg-muted">Где это произошло:</div>
                      <pre className="mt-1 overflow-x-auto font-mono text-xs leading-relaxed text-fg-muted">
                        {result.frames.join('\n')}
                      </pre>
                    </div>
                  )}
                  {result.stdout && (
                    <pre className="mt-3 overflow-x-auto font-mono text-xs leading-relaxed text-fg-muted">
                      {result.stdout}
                    </pre>
                  )}
                </div>
              )}

              {result.kind === 'output' && (
                <div className="rounded-lg border border-line bg-[#0A0A0A] p-4">
                  <div className="text-xs font-semibold uppercase tracking-wide text-[#8A8A8A]">Вывод</div>
                  {result.stdout ? (
                    <pre className="mt-2 overflow-x-auto font-mono text-xs leading-relaxed text-[#D6D6D6]">
                      {result.stdout}
                    </pre>
                  ) : (
                    !result.tables?.length && (
                      <p className="mt-2 text-xs text-[#666]">
                        Код выполнился без ошибок и ничего не вывел.
                      </p>
                    )
                  )}
                  {result.tables?.map((table, i) => (
                    <ResultTable key={i} table={table} />
                  ))}
                </div>
              )}
            </div>
          )}
          </div>
        </div>
      </div>
    </div>
  )
}
