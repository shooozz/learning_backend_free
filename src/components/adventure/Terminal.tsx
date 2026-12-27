import { lazy, Suspense, useState } from 'react'
import { Link } from 'react-router-dom'
import { Gem, Lightbulb, Loader2, Play, RotateCcw, X } from 'lucide-react'
import RichText from '@/components/course/RichText'
import type { Puzzle, TraceEvent } from '@/adventure/types'
import { runPython } from '@/lib/runtime/python'
import { checkSql } from '@/lib/runtime/sql'

const CodeEditor = lazy(() => import('@/components/course/CodeEditor'))

/** После стольких неудач подсказки становятся бесплатными */
const FREE_HINTS_AFTER = 3
const SOLUTION_AFTER = 5
export const HINT_COST = 1

interface Outcome {
  ok: boolean
  offline?: boolean
  message: string
  output: string
  trace: TraceEvent[]
}

async function execute(puzzle: Puzzle, code: string): Promise<Outcome> {
  if (puzzle.language === 'sql') {
    const result = await checkSql(code, puzzle.solution, puzzle.fixture)
    if (result.status === 'error') {
      const offline = /загрузить|инициализир|fetch|wasm/i.test(result.error)
      return { ok: false, offline, message: result.error, output: '', trace: [] }
    }
    const table = result.tables[result.tables.length - 1]
    return {
      ok: result.status === 'passed',
      message: result.status === 'failed' ? result.reason : '',
      output: table ? `Строк в ответе: ${table.values.length}` : '',
      trace: puzzle.rowsToTrace?.(table?.values.slice(0, 80) ?? []) ?? [],
    }
  }
  const result = await runPython(code, { setup: puzzle.setup, tests: puzzle.check })
  let trace: TraceEvent[] = []
  try {
    trace = JSON.parse(result.trace ?? '[]') as TraceEvent[]
  } catch {
    // без событий обойдёмся: результат проверки всё равно известен
  }
  // У проверок игрок видит только пояснение, без технического «AssertionError»
  const message = (result.error ?? '').replace(/^(AssertionError|CrashError): /, '')
  return {
    ok: result.status === 'ok',
    offline: result.status === 'load-error',
    message: [message, ...(result.frames ?? [])].join('\n').trim(),
    output: result.stdout.trim(),
    trace,
  }
}

interface TerminalProps {
  puzzle: Puzzle
  draft: string | undefined
  hintsOpen: number
  crystals: number
  solved: boolean
  onDraft: (code: string) => void
  onHint: (cost: number) => void
  /** Проигрывает события в мире и ждёт конца анимации */
  onPlay: (trace: TraceEvent[]) => Promise<void>
  onSolved: () => void
  onFail: () => void
  onClose: () => void
}

export default function Terminal({
  puzzle, draft, hintsOpen, crystals, solved, onDraft, onHint, onPlay, onSolved, onFail, onClose,
}: TerminalProps) {
  const [code, setCode] = useState(draft ?? puzzle.starter)
  const [phase, setPhase] = useState<'idle' | 'running' | 'playing'>('idle')
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [failures, setFailures] = useState(0)

  const hintCost = failures >= FREE_HINTS_AFTER ? 0 : HINT_COST
  const busy = phase !== 'idle'

  const change = (next: string) => {
    setCode(next)
    onDraft(next)
  }

  const run = async () => {
    if (busy) return
    setPhase('running')
    setOutcome(null)
    const result = await execute(puzzle, code)
    setPhase('playing')
    await onPlay(result.trace)
    setPhase('idle')
    setOutcome(result)
    if (result.ok) onSolved()
    else if (!result.offline) {
      setFailures((n) => n + 1)
      onFail()
    }
  }

  return (
    <section
      aria-label={`Терминал: ${puzzle.title}`}
      className="flex h-full flex-col border-l border-white/10 bg-[#0b111e] text-[#dbe4f5]"
    >
      <header className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-3">
        <h2 className="font-display text-lg font-medium text-white">{puzzle.title}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть терминал"
          className="flex items-center gap-2 rounded px-2 py-1 text-sm text-[#9fb0cf] hover:text-white"
        >
          Esc <X size={18} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <p className="text-sm leading-relaxed text-[#9fb0cf]">
          <span className="font-medium text-[#fbbf24]">Пинг:</span> {puzzle.intro}
        </p>
        <p className="mt-3 text-[15px] leading-relaxed [&_code]:border-white/10 [&_code]:bg-white/10 [&_code]:text-[#8fd0ff] [&_strong]:text-white">
          <RichText text={puzzle.task} />
        </p>
        <dl className="mt-3 space-y-1 text-[13px]">
          {puzzle.api.map(([name, about]) => (
            <div key={name} className="flex flex-wrap gap-x-3">
              <dt className="font-mono text-[#8fd0ff]">{name}</dt>
              <dd className="text-[#9fb0cf]">{about}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-4">
          <Suspense fallback={<div className="h-[220px] rounded-lg bg-[#0A0A0A]" />}>
            <CodeEditor
              value={code}
              onChange={change}
              language={puzzle.language}
              onRun={() => void run()}
              className="[--editor-max-h:46vh] [--editor-min-h:200px]"
            />
          </Suspense>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void run()}
            disabled={busy}
            className="flex items-center gap-2 rounded bg-[#2f6bff] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#4a7fff] disabled:opacity-60"
          >
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}
            {phase === 'running' ? 'Выполняем…' : phase === 'playing' ? 'Смотрите в мир' : 'Запустить'}
          </button>
          {hintsOpen < puzzle.hints.length && (
            <button
              type="button"
              disabled={crystals < hintCost}
              onClick={() => onHint(hintCost)}
              className="flex items-center gap-1.5 rounded border border-white/20 px-3.5 py-2.5 text-sm hover:border-white/50 disabled:opacity-50"
            >
              <Lightbulb size={15} />
              Подсказка
              {hintCost > 0 ? (
                <span className="flex items-center gap-1 text-[#67e8f9]">
                  {hintCost} <Gem size={13} aria-label="кристалл" />
                </span>
              ) : (
                <span className="text-[#4ade80]">бесплатно</span>
              )}
            </button>
          )}
          {failures >= SOLUTION_AFTER && (
            <button
              type="button"
              onClick={() => change(puzzle.solution)}
              className="rounded border border-white/20 px-3.5 py-2.5 text-sm hover:border-white/50"
            >
              Вставить решение
            </button>
          )}
          <button
            type="button"
            onClick={() => change(puzzle.starter)}
            aria-label="Вернуть исходный код"
            title="Вернуть исходный код"
            className="rounded p-2.5 text-[#9fb0cf] hover:text-white"
          >
            <RotateCcw size={16} />
          </button>
          {phase === 'running' && puzzle.language === 'python' && (
            <span className="text-xs text-[#9fb0cf]">Первый запуск загружает Python, ~10 МБ</span>
          )}
        </div>

        {outcome && (
          <div
            role="status"
            className={`mt-4 rounded-lg border p-4 text-sm leading-relaxed ${
              outcome.ok ? 'border-[#4ade80]/50 bg-[#4ade80]/10' : 'border-[#f87171]/50 bg-[#f87171]/10'
            }`}
          >
            {outcome.ok ? (
              <>
                <p>{puzzle.success}</p>
                <button
                  type="button"
                  autoFocus
                  onClick={onClose}
                  className="mt-3 rounded bg-[#4ade80] px-4 py-2 font-medium text-[#06240f] hover:bg-[#86efac]"
                >
                  Идти дальше
                </button>
              </>
            ) : (
              <pre className="whitespace-pre-wrap font-mono text-[13px]">
                {outcome.offline ? `Среда выполнения не загрузилась. ${outcome.message}` : outcome.message}
              </pre>
            )}
          </div>
        )}
        {outcome?.output && (
          <pre className="mt-3 max-h-40 overflow-auto rounded-lg bg-black/40 p-3 font-mono text-[13px] text-[#9fb0cf]">
            {outcome.output}
          </pre>
        )}

        {hintsOpen > 0 && (
          <ul className="mt-4 space-y-2 text-sm leading-relaxed [&_code]:border-white/10 [&_code]:bg-white/10 [&_code]:text-[#8fd0ff]">
            {puzzle.hints.slice(0, hintsOpen).map((hint) => (
              <li key={hint} className="flex gap-2.5">
                <Lightbulb size={15} className="mt-1 shrink-0 text-[#fbbf24]" />
                <span><RichText text={hint} /></span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-5 text-[13px] text-[#9fb0cf]">
          {solved && !outcome?.ok && 'Терминал уже взломан, можно экспериментировать. '}
          <Link to={`/courses/${puzzle.lesson}`} target="_blank" className="text-[#8fd0ff] hover:underline">
            Урок на эту тему
          </Link>
        </p>
      </div>
    </section>
  )
}
