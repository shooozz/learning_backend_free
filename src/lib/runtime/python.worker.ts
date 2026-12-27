/// <reference lib="webworker" />
/**
 * Воркер с Python-рантаймом (Pyodide — CPython, скомпилированный в WebAssembly).
 *
 * Почему отдельный воркер, а не главный поток: код студента выполняется
 * синхронно, и любой `while True` намертво повесил бы вкладку. Воркер живёт
 * в отдельном потоке — интерфейс не блокируется, а зависший запуск главный
 * поток просто убивает через worker.terminate().
 *
 * Проверка задания работает в двух режимах:
 *   1. Если у задания есть авторские тесты — они выполняются после кода
 *      студента в том же пространстве имён (точная проверка поведения).
 *   2. Если тестов нет — эталоном служит авторское решение: оно и код
 *      студента запускаются независимо, после чего сравнивается вывод.
 */

// Pyodide грузится с CDN и кэшируется браузером (~10 МБ, только при первом запуске).
// Версия зафиксирована: обновлять осознанно, а не «поедет само»
const PYODIDE_VERSION = '314.0.5'
const PYODIDE_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/pyodide.mjs`

interface PyNamespace {
  set: (key: string, value: unknown) => void
  get: (key: string) => unknown
  destroy?: () => void
}

interface PyodideApi {
  runPythonAsync: (code: string, options?: { globals?: unknown; filename?: string }) => Promise<unknown>
  runPython: (code: string) => PyNamespace
  setStdout: (options: { batched: (text: string) => void }) => void
  setStderr: (options: { batched: (text: string) => void }) => void
}

export interface WorkerRequest {
  id: number
  /** Код студента */
  code: string
  /** Авторские тесты: выполняются после кода студента в том же пространстве имён */
  tests?: string
  /** Эталонное решение: используется как оракул, когда тестов нет */
  solution?: string
  /**
   * Код, выполняемый ДО кода студента в том же пространстве имён: объекты
   * игрового мира (см. src/adventure). События мира он копит в `__events__`
   */
  setup?: string
}

export type WorkerStage =
  | 'load' // не удалось поднять рантайм
  | 'code' // упал код студента
  | 'tests' // не прошли авторские тесты
  | 'diff' // вывод не совпал с эталонным
  | 'unavailable' // сверку с эталоном провести нельзя
  | 'done'

/** Python загружен, код начинает выполняться */
export interface WorkerReady {
  id: number
  stage: 'ready'
}

export interface WorkerResponse {
  id: number
  stage: WorkerStage
  ok: boolean
  stdout: string
  /** Одна строка: «TypeError: ...» или текст упавшего assert'а */
  error?: string
  /** Класс исключения: по AssertionError отличаем непройденную проверку от поломки кода */
  errorType?: string
  /** Строки кода студента из traceback — показываем только для ошибок в его коде */
  frames?: string[]
  /** Для режима сверки: что должно было вывестись */
  expected?: string
  /** JSON со списком событий мира — только для запусков с `setup` */
  trace?: string
}

let pyodidePromise: Promise<PyodideApi> | null = null
let output = ''

async function getPyodide(): Promise<PyodideApi> {
  if (!pyodidePromise) {
    pyodidePromise = (async () => {
      // @vite-ignore — адрес CDN не должен превращаться в локальный импорт при сборке
      const module = (await import(/* @vite-ignore */ PYODIDE_URL)) as {
        loadPyodide: (options: { indexURL: string }) => Promise<PyodideApi>
      }
      const pyodide = await module.loadPyodide({
        indexURL: `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`,
      })
      // print() и traceback уходят в нашу строку, а не в консоль браузера
      pyodide.setStdout({ batched: (text) => { output += text + '\n' } })
      pyodide.setStderr({ batched: (text) => { output += text + '\n' } })
      return pyodide
    })()
  }
  return pyodidePromise
}

/** Строка вида «TypeError: ...» — конец traceback, самое важное для студента */
const ERROR_LINE = /^([A-Za-z_][\w.]*(?:Error|Exception|Warning|Interrupt|Exit))\b:?\s*(.*)$/

/**
 * Превращает traceback Pyodide в понятное студенту сообщение.
 *
 * В стеке лежат кадры самого рантайма (CodeRunner, eval и прочее) — они
 * студенту ничего не говорят. Полезны только кадры его кода: Pyodide
 * помечает их файлом «<exec>», из них берём номер строки и её содержимое.
 */
function formatError(raw: string): { message: string; type: string; frames: string[] } {
  const text = String(raw).replace(/^PythonError:\s*/, '')
  const lines = text.split('\n')

  const frames: string[] = []
  let message = ''
  let type = ''

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? ''

    const frame = line.match(/File "([^"]*)", line (\d+)/)
    if (frame) {
      if ((frame[1] ?? '').includes('exec')) {
        const next = (lines[index + 1] ?? '').trim()
        // Следующая строка — исходный код кадра, но только если это не сама
        // строка ошибки и не указатель «^^^»
        const source = next && !ERROR_LINE.test(next) && !next.startsWith('^') ? `:  ${next}` : ''
        frames.push(`  строка ${frame[2]}${source}`)
      }
      continue
    }

    const failure = line.match(ERROR_LINE)
    if (failure) {
      type = failure[1] ?? ''
      message = line.trim()
    }
  }

  if (!message) {
    // Непредвиденный формат — отдаём последнюю непустую строку, чтобы не молчать
    message = lines.filter((l) => l.trim()).pop()?.trim() ?? text.trim()
  }

  return { message, type, frames }
}

interface RunOutcome {
  stdout: string
  failure?: { message: string; type: string; frames: string[] }
  namespace: PyNamespace
}

/** Один изолированный запуск: своё пространство имён, свой перехваченный вывод */
async function runOnce(
  pyodide: PyodideApi,
  code: string,
  reuse?: PyNamespace,
  filename = '<exec>',
): Promise<RunOutcome> {
  const namespace = reuse ?? pyodide.runPython('dict()')
  output = ''
  try {
    await pyodide.runPythonAsync(code, { globals: namespace, filename })
    return { stdout: output, namespace }
  } catch (error) {
    return { stdout: output, failure: formatError(String(error)), namespace }
  }
}

/**
 * Сравнение выводов: пробелы по краям строк и хвостовые пустые строки
 * не должны решать судьбу правильного решения.
 */
/** Забирает накопленные события; они нужны и после ошибки — показать, где она случилась */
async function readTrace(pyodide: PyodideApi, namespace: PyNamespace): Promise<string | undefined> {
  try {
    await pyodide.runPythonAsync('import json as _j; __trace__ = _j.dumps(__events__)', { globals: namespace })
    return String(namespace.get('__trace__'))
  } catch {
    return undefined
  }
}

const normalize = (text: string): string =>
  text
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trim()

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, code, tests, solution, setup } = event.data

  let pyodide: PyodideApi
  try {
    pyodide = await getPyodide()
  } catch (error) {
    const response: WorkerResponse = {
      id,
      stage: 'load',
      ok: false,
      stdout: '',
      error: `Не удалось загрузить Python-рантайм: ${String(error)}`,
    }
    self.postMessage(response)
    return
  }

  // Рантайм готов: с этого момента главный поток отсчитывает время выполнения
  const ready: WorkerReady = { id, stage: 'ready' }
  self.postMessage(ready)

  // Игровой режим: мир → код игрока → проверка, в одном пространстве имён.
  // Имя файла '<world>' убирает кадры мира из traceback игрока
  if (setup) {
    const world = await runOnce(pyodide, setup, undefined, '<world>')
    const played = world.failure ? world : await runOnce(pyodide, code, world.namespace)
    const checked =
      played.failure || !tests ? null : await runOnce(pyodide, tests, world.namespace, '<world>')
    const failure = played.failure ?? checked?.failure
    const response: WorkerResponse = {
      id,
      stage: failure ? (played.failure ? 'code' : 'tests') : 'done',
      ok: !failure,
      stdout: played.stdout + (checked?.stdout ?? ''),
      error: failure?.message,
      errorType: failure?.type,
      frames: failure?.frames,
      trace: await readTrace(pyodide, world.namespace),
    }
    self.postMessage(response)
    return
  }

  // 1. Код студента. Пространство имён своё на каждый запуск: переменные
  // прошлого запуска не должны «магически» существовать в следующем
  const user = await runOnce(pyodide, code)
  if (user.failure) {
    const response: WorkerResponse = {
      id,
      stage: 'code',
      ok: false,
      stdout: user.stdout,
      error: user.failure.message,
      errorType: user.failure.type,
      frames: user.failure.frames,
    }
    self.postMessage(response)
    return
  }

  // 2. Авторские тесты — самая точная проверка, если они есть
  if (tests) {
    try {
      user.namespace.set('__printed__', user.stdout)
    } catch {
      // Не критично: тесты, не использующие вывод, работают и без этого
    }
    const checked = await runOnce(pyodide, tests, user.namespace)
    if (checked.failure) {
      const response: WorkerResponse = {
        id,
        stage: 'tests',
        ok: false,
        stdout: user.stdout,
        error: checked.failure.message,
        errorType: checked.failure.type,
        // Кадры указывают на строки проверочного кода, а не студента
      }
      self.postMessage(response)
      return
    }
    const response: WorkerResponse = { id, stage: 'done', ok: true, stdout: user.stdout }
    self.postMessage(response)
    return
  }

  // 3. Сверка с эталоном: решение автора — оракул правильного вывода
  if (solution) {
    const first = await runOnce(pyodide, solution)
    if (first.failure) {
      // Решение опирается на то, чего в браузере нет (сеть, внешние пакеты)
      const response: WorkerResponse = {
        id,
        stage: 'unavailable',
        ok: false,
        stdout: user.stdout,
        error: 'Эту задачу нельзя проверить автоматически: эталонное решение требует окружения, которого нет в браузере.',
      }
      self.postMessage(response)
      return
    }

    const second = await runOnce(pyodide, solution)
    if (normalize(first.stdout) !== normalize(second.stdout)) {
      // Случайные числа, текущее время и подобное — сверять вывод бессмысленно
      const response: WorkerResponse = {
        id,
        stage: 'unavailable',
        ok: false,
        stdout: user.stdout,
        error: 'Результат задачи меняется от запуска к запуску, поэтому сверить вывод с эталоном нельзя.',
      }
      self.postMessage(response)
      return
    }

    if (!normalize(first.stdout)) {
      const response: WorkerResponse = {
        id,
        stage: 'unavailable',
        ok: false,
        stdout: user.stdout,
        error: 'Эталонное решение ничего не выводит, поэтому сравнить результаты нельзя — отметьте выполнение вручную.',
      }
      self.postMessage(response)
      return
    }

    const matches = normalize(user.stdout) === normalize(first.stdout)
    const response: WorkerResponse = {
      id,
      stage: matches ? 'done' : 'diff',
      ok: matches,
      stdout: user.stdout,
      expected: matches ? undefined : first.stdout,
      error: matches ? undefined : 'Вывод вашей программы отличается от ожидаемого.',
    }
    self.postMessage(response)
    return
  }

  const response: WorkerResponse = { id, stage: 'done', ok: true, stdout: user.stdout }
  self.postMessage(response)
}
