import PythonWorker from './python.worker.ts?worker'
import type { WorkerRequest, WorkerResponse } from './python.worker'

/** Сколько ждём выполнения, прежде чем счесть код зациклившимся */
const TIMEOUT_MS = 20_000

export interface PythonRunResult {
  status:
    | 'ok'
    | 'code-error' // код студента упал
    | 'test-failed' // не прошли авторские тесты
    | 'output-diff' // вывод не совпал с эталонным
    | 'check-unavailable' // сверку с эталоном провести нельзя
    | 'timeout'
    | 'load-error'
  /** Всё, что код вывел через print() */
  stdout: string
  /** Человекочитаемая ошибка (traceback или сообщение assert'а) */
  error?: string
  /** Класс исключения: по AssertionError отличаем непройденную проверку от поломки кода */
  errorType?: string
  /** Строки кода студента из traceback (только для ошибок в его коде) */
  frames?: string[]
  /** Ожидаемый вывод — при расхождении с эталоном */
  expected?: string
}

interface RunOptions {
  /** Авторские тесты (assert'ы) */
  tests?: string
  /** Эталонное решение — оракул для сверки вывода, когда тестов нет */
  solution?: string
}

let worker: Worker | null = null
let nextId = 1

function getWorker(): Worker {
  if (!worker) worker = new PythonWorker()
  return worker
}

/** Убить зависший воркер: следующий запуск поднимет новый (рантайм возьмётся из кэша) */
function resetWorker(): void {
  worker?.terminate()
  worker = null
}

const STAGE_TO_STATUS: Record<WorkerResponse['stage'], PythonRunResult['status']> = {
  load: 'load-error',
  code: 'code-error',
  tests: 'test-failed',
  diff: 'output-diff',
  unavailable: 'check-unavailable',
  done: 'ok',
}

/**
 * Запускает Python-код в браузере.
 *
 * Без опций — просто выполняет код и возвращает вывод. С `tests` — проверяет
 * задание авторскими assert'ами. С `solution` — сверяет вывод с эталонным.
 */
export function runPython(code: string, options: RunOptions = {}): Promise<PythonRunResult> {
  const id = nextId++
  const activeWorker = getWorker()

  return new Promise<PythonRunResult>((resolve) => {
    const timer = window.setTimeout(() => {
      cleanup()
      // Воркер, скорее всего, крутит бесконечный цикл — снимаем его целиком
      resetWorker()
      resolve({
        status: 'timeout',
        stdout: '',
        error: `Выполнение прервано через ${TIMEOUT_MS / 1000} с. Похоже на бесконечный цикл.`,
      })
    }, TIMEOUT_MS)

    const onMessage = (event: MessageEvent<WorkerResponse>) => {
      if (event.data.id !== id) return // ответ на прошлый, уже отменённый запуск
      cleanup()
      const { ok, stage, stdout, error, errorType, frames, expected } = event.data
      resolve({
        status: ok ? 'ok' : STAGE_TO_STATUS[stage],
        stdout,
        error,
        errorType,
        frames,
        expected,
      })
    }

    const onError = (event: ErrorEvent) => {
      cleanup()
      resetWorker()
      resolve({ status: 'load-error', stdout: '', error: event.message })
    }

    function cleanup() {
      window.clearTimeout(timer)
      activeWorker.removeEventListener('message', onMessage)
      activeWorker.removeEventListener('error', onError)
    }

    activeWorker.addEventListener('message', onMessage)
    activeWorker.addEventListener('error', onError)

    const request: WorkerRequest = { id, code, tests: options.tests, solution: options.solution }
    activeWorker.postMessage(request)
  })
}
