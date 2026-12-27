import { lazy, Suspense, useState } from 'react'
import { Lightbulb, Loader2, Play } from 'lucide-react'
import RichText from '@/components/course/RichText'
import type { Hotfix } from '@/game/types'
import { runPython } from '@/lib/runtime/python'
import { checkSql } from '@/lib/runtime/sql'
import type { SqlTable } from '@/lib/runtime/sql'

const CodeEditor = lazy(() => import('@/components/course/CodeEditor'))

type Verdict =
  | { kind: 'passed' }
  | { kind: 'failed'; message: string }
  /** Рантайм не загрузился: вины игрока нет, попытку не считаем */
  | { kind: 'offline'; message: string }

const formatTable = (table: SqlTable): string =>
  [table.columns.join(' | '), ...table.values.slice(0, 8).map((row) => row.map((c) => c ?? 'NULL').join(' | '))].join('\n')

async function check(hotfix: Hotfix, code: string): Promise<Verdict> {
  if (hotfix.language === 'sql') {
    const result = await checkSql(code, hotfix.solution, hotfix.fixture)
    if (result.status === 'passed') return { kind: 'passed' }
    if (result.status === 'error') {
      const offline = /загрузить|инициализир|fetch|wasm/i.test(result.error)
      return { kind: offline ? 'offline' : 'failed', message: result.error }
    }
    const actual = result.actual ? `\n\nВаш запрос вернул:\n${formatTable(result.actual)}` : ''
    return { kind: 'failed', message: result.reason + actual }
  }
  const result = await runPython(code, { tests: hotfix.tests })
  if (result.status === 'ok') return { kind: 'passed' }
  if (result.status === 'load-error') {
    return { kind: 'offline', message: result.error ?? 'Не удалось загрузить Python' }
  }
  return { kind: 'failed', message: result.error ?? 'Проверка не пройдена' }
}

interface HotfixEditorProps {
  hotfix: Hotfix
  /** Первая подсказка открыта сразу — награда за пройденный урок */
  freeHint: boolean
  onFail: () => void
  onPass: (usedHints: boolean) => void
}

export default function HotfixEditor({ hotfix, freeHint, onFail, onPass }: HotfixEditorProps) {
  const [code, setCode] = useState(hotfix.starterCode)
  const [hints, setHints] = useState(freeHint ? 1 : 0)
  const [busy, setBusy] = useState(false)
  const [verdict, setVerdict] = useState<Verdict | null>(null)

  const run = async () => {
    if (busy) return
    setBusy(true)
    setVerdict(null)
    const result = await check(hotfix, code)
    setBusy(false)
    setVerdict(result)
    if (result.kind === 'passed') onPass(hints > (freeHint ? 1 : 0))
    else if (result.kind === 'failed') onFail()
  }

  return (
    <div>
      <p className="max-w-3xl text-[15px] leading-relaxed text-fg-soft">
        <RichText text={hotfix.task} />
      </p>
      <div className="mt-4">
        <Suspense fallback={<div className="h-[240px] rounded-lg bg-[#0A0A0A]" />}>
          <CodeEditor
            value={code}
            onChange={setCode}
            language={hotfix.language}
            onRun={() => void run()}
            className="[--editor-max-h:50vh] [--editor-min-h:220px]"
          />
        </Suspense>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void run()}
          disabled={busy}
          className="flex items-center gap-2 rounded bg-brand px-5 py-2.5 text-sm font-medium text-brand-contrast transition-colors hover:bg-brand-strong disabled:opacity-60"
        >
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}
          {busy ? 'Проверяем…' : 'Выкатить хотфикс'}
        </button>
        {hints < hotfix.hints.length && (
          <button
            type="button"
            onClick={() => setHints(hints + 1)}
            className="flex items-center gap-2 rounded border border-line-2 px-4 py-2.5 text-sm text-fg transition-colors hover:border-brand"
          >
            <Lightbulb size={15} />
            Подсказка ({hints}/{hotfix.hints.length})
          </button>
        )}
        {busy && hotfix.language === 'python' && (
          <span className="text-xs text-fg-muted">Первый запуск загружает Python (~10 МБ), игра на паузе</span>
        )}
      </div>

      {hints > 0 && (
        <ul className="mt-4 max-w-3xl space-y-2 text-sm leading-relaxed text-fg-soft">
          {hotfix.hints.slice(0, hints).map((hint) => (
            <li key={hint} className="flex gap-2.5">
              <Lightbulb size={15} className="mt-1 shrink-0 text-amber-400" />
              <span>
                <RichText text={hint} />
              </span>
            </li>
          ))}
        </ul>
      )}

      {verdict && verdict.kind !== 'passed' && (
        <div role="status" className="mt-4 rounded-lg border border-red-400/40 bg-red-400/10 p-4">
          <div className="text-sm font-medium text-red-400">
            {verdict.kind === 'offline' ? 'Среда выполнения не загрузилась — попытка не засчитана' : 'Хотфикс не прошёл проверку'}
          </div>
          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap font-mono text-xs leading-relaxed text-fg-soft">
            {verdict.message}
          </pre>
        </div>
      )}
    </div>
  )
}
