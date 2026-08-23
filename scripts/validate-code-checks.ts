/**
 * Проверка автопроверок: что тесты Python и фикстуры SQL действительно работают.
 *
 * Для каждого задания с автопроверкой скрипт делает две вещи:
 *   1. Прогоняет ЭТАЛОННОЕ РЕШЕНИЕ через проверки — оно обязано их пройти.
 *      Иначе студент не решит задачу даже правильным кодом.
 *   2. Прогоняет ЗАГОТОВКУ (starterCode) — она обязана проверки НЕ пройти.
 *      Иначе проверка пустая: «выполнено» засчитается за нетронутый шаблон.
 *
 * Python исполняется системным интерпретатором (в браузере это делает Pyodide
 * той же версии), SQL — тем же движком sql.js, что и на странице задачи.
 *
 * Запуск:  npm run validate:code            — всё
 *          npm run validate:code -- databases-1   — только файлы, где встречается подстрока
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import initSqlJs from 'sql.js'

import { pythonBasicsCourse } from '../src/data/courses/python-basics.ts'
import { databasesCourse } from '../src/data/courses/databases.ts'
import { webFrameworksCourse } from '../src/data/courses/web-frameworks.ts'
import { infrastructureCourse } from '../src/data/courses/infrastructure.ts'
import { advancedCourse } from '../src/data/courses/advanced.ts'
import { careerCourse } from '../src/data/courses/career.ts'
import { problems as pythonBasics1 } from '../src/data/problems/python-basics-1.ts'
import { problems as pythonBasics2 } from '../src/data/problems/python-basics-2.ts'
import { problems as databases1 } from '../src/data/problems/databases-1.ts'
import { problems as databases2 } from '../src/data/problems/databases-2.ts'
import { problems as webFrameworks1 } from '../src/data/problems/web-frameworks-1.ts'
import { problems as webFrameworks2 } from '../src/data/problems/web-frameworks-2.ts'
import { problems as infrastructure1 } from '../src/data/problems/infrastructure-1.ts'
import { problems as infrastructure2 } from '../src/data/problems/infrastructure-2.ts'
import { problems as advanced1 } from '../src/data/problems/advanced-1.ts'
import { problems as advanced2 } from '../src/data/problems/advanced-2.ts'
import { problems as career1 } from '../src/data/problems/career-1.ts'
import { problems as career2 } from '../src/data/problems/career-2.ts'
import type { CodeExercise, Course, Problem } from '../src/types/course.ts'

interface Entry {
  /** Файл, в котором лежит задание — чтобы сразу знать, где чинить */
  file: string
  where: string
  exercise: CodeExercise
}

const entries: Entry[] = []

const courses: [Course, string][] = [
  [pythonBasicsCourse, 'src/data/courses/python-basics.ts'],
  [databasesCourse, 'src/data/courses/databases.ts'],
  [webFrameworksCourse, 'src/data/courses/web-frameworks.ts'],
  [infrastructureCourse, 'src/data/courses/infrastructure.ts'],
  [advancedCourse, 'src/data/courses/advanced.ts'],
  [careerCourse, 'src/data/courses/career.ts'],
]

for (const [course, file] of courses) {
  for (const lesson of course.lessons) {
    for (const exercise of lesson.exercises) {
      if (exercise.type === 'code') {
        entries.push({ file, where: `${course.slug}/${lesson.slug}/${exercise.id}`, exercise })
      }
    }
  }
}

const problemFiles: [Problem[], string, string][] = [
  [pythonBasics1, 'src/data/problems/python-basics-1.ts', 'python-basics'],
  [pythonBasics2, 'src/data/problems/python-basics-2.ts', 'python-basics'],
  [databases1, 'src/data/problems/databases-1.ts', 'databases'],
  [databases2, 'src/data/problems/databases-2.ts', 'databases'],
  [webFrameworks1, 'src/data/problems/web-frameworks-1.ts', 'web-frameworks'],
  [webFrameworks2, 'src/data/problems/web-frameworks-2.ts', 'web-frameworks'],
  [infrastructure1, 'src/data/problems/infrastructure-1.ts', 'infrastructure'],
  [infrastructure2, 'src/data/problems/infrastructure-2.ts', 'infrastructure'],
  [advanced1, 'src/data/problems/advanced-1.ts', 'advanced'],
  [advanced2, 'src/data/problems/advanced-2.ts', 'advanced'],
  [career1, 'src/data/problems/career-1.ts', 'career'],
  [career2, 'src/data/problems/career-2.ts', 'career'],
]

for (const [problems, file, slug] of problemFiles) {
  for (const problem of problems) {
    if (problem.type === 'code') {
      entries.push({ file, where: `${slug}/problems/${problem.id}`, exercise: problem })
    }
  }
}

// Фильтр из аргументов: удобно чинить один файл, не гоняя все 400 заданий
const filter = process.argv.slice(2).filter((a) => !a.startsWith('-'))
const selected = filter.length
  ? entries.filter((e) => filter.some((f) => e.file.includes(f) || e.where.includes(f)))
  : entries

const errors: string[] = []
const workDir = mkdtempSync(path.join(tmpdir(), 'roadmap-checks-'))

// ---------- Python ----------

const PYTHON = process.env.PYTHON_BIN ?? 'python'

/**
 * Раннер повторяет семантику браузера (см. src/lib/runtime/python.worker.ts):
 * код студента выполняется с перехватом вывода, затем в то же пространство
 * имён кладётся `__printed__` и запускаются проверки.
 */
const RUNNER = `import io, contextlib, pathlib, sys

code = pathlib.Path(sys.argv[1]).read_text(encoding='utf-8')
tests = pathlib.Path(sys.argv[2]).read_text(encoding='utf-8')

ns = {'__name__': '__main__'}
buffer = io.StringIO()
with contextlib.redirect_stdout(buffer):
    exec(compile(code, '<code>', 'exec'), ns)
ns['__printed__'] = buffer.getvalue()
exec(compile(tests, '<tests>', 'exec'), ns)
`

const runnerPath = path.join(workDir, 'runner.py')
writeFileSync(runnerPath, RUNNER, 'utf8')

/** Возвращает null, если код прошёл проверки, иначе текст ошибки */
function runPython(code: string, tests: string): string | null {
  const suffix = Math.random().toString(36).slice(2)
  const codePath = path.join(workDir, `code-${suffix}.py`)
  const testsPath = path.join(workDir, `tests-${suffix}.py`)
  writeFileSync(codePath, code, 'utf8')
  writeFileSync(testsPath, tests, 'utf8')
  try {
    execFileSync(PYTHON, [runnerPath, codePath, testsPath], {
      timeout: 20_000,
      stdio: 'pipe',
      encoding: 'utf8',
      // Русский текст в выводе не должен падать на кодировке консоли Windows:
      // в браузере (Pyodide) вывод всегда UTF-8, локально это надо задать явно
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      // Решения, которые создают файлы, пишут во временную папку, а не в репозиторий
      cwd: workDir,
    })
    return null
  } catch (error) {
    const err = error as { stderr?: string; stdout?: string; message: string }
    return (err.stderr || err.stdout || err.message).trim()
  } finally {
    rmSync(codePath, { force: true })
    rmSync(testsPath, { force: true })
  }
}

/** Раннер «просто выполнить и отдать вывод» — для сверки с эталоном */
const OUTPUT_RUNNER = `import io, contextlib, pathlib, sys

code = pathlib.Path(sys.argv[1]).read_text(encoding='utf-8')
ns = {'__name__': '__main__'}
buffer = io.StringIO()
with contextlib.redirect_stdout(buffer):
    exec(compile(code, '<code>', 'exec'), ns)
sys.stdout.write(buffer.getvalue())
`

const outputRunnerPath = path.join(workDir, 'runner_out.py')
writeFileSync(outputRunnerPath, OUTPUT_RUNNER, 'utf8')

/** Вывод программы либо ошибка выполнения */
function pythonOutput(code: string): { stdout?: string; error?: string } {
  const file = path.join(workDir, `out-${Math.random().toString(36).slice(2)}.py`)
  writeFileSync(file, code, 'utf8')
  try {
    const stdout = execFileSync(PYTHON, [outputRunnerPath, file], {
      timeout: 20_000,
      stdio: 'pipe',
      encoding: 'utf8',
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      cwd: workDir,
    })
    return { stdout }
  } catch (error) {
    const err = error as { stderr?: string; message: string }
    return { error: (err.stderr || err.message).trim() }
  } finally {
    rmSync(file, { force: true })
  }
}

const normalizeOutput = (text: string): string =>
  text
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trim()

const pythonEntries = selected.filter((e) => e.exercise.language === 'python' && e.exercise.tests)

for (const { file, where, exercise } of pythonEntries) {
  const tests = exercise.tests as string

  const solutionFailure = runPython(exercise.solution, tests)
  if (solutionFailure) {
    errors.push(
      `[${file}] ${where}: эталонное решение НЕ проходит собственные тесты\n    ${solutionFailure.split('\n').slice(-3).join('\n    ')}`,
    )
    continue
  }

  if (exercise.starterCode) {
    const starterFailure = runPython(exercise.starterCode, tests)
    if (!starterFailure) {
      errors.push(
        `[${file}] ${where}: заготовка ПРОХОДИТ тесты — проверка ничего не проверяет`,
      )
    }
  }
}

// ---------- Python без авторских тестов: сверка с эталоном ----------
// Такие задания проверяются сравнением вывода с эталонным решением
// (см. src/lib/runtime/python.worker.ts). Здесь считаем, для скольких
// заданий это реально работает, и ловим бессмысленные сверки.

const oracleEntries = selected.filter((e) => e.exercise.language === 'python' && !e.exercise.tests)
let oracleWorking = 0
const oracleUnavailable: string[] = []

for (const { file, where, exercise } of oracleEntries) {
  const first = pythonOutput(exercise.solution)
  if (first.error) {
    oracleUnavailable.push(`${where} (решению нужно окружение, которого нет в браузере)`)
    continue
  }
  const second = pythonOutput(exercise.solution)
  if (normalizeOutput(first.stdout ?? '') !== normalizeOutput(second.stdout ?? '')) {
    oracleUnavailable.push(`${where} (недетерминированный вывод)`)
    continue
  }
  if (!normalizeOutput(first.stdout ?? '')) {
    oracleUnavailable.push(`${where} (решение ничего не выводит)`)
    continue
  }

  if (exercise.starterCode) {
    const starter = pythonOutput(exercise.starterCode)
    // Заготовка, случайно дающая эталонный вывод, засчитала бы задание
    // студенту, который не написал ни строчки
    if (!starter.error && normalizeOutput(starter.stdout ?? '') === normalizeOutput(first.stdout ?? '')) {
      errors.push(`[${file}] ${where}: заготовка выводит то же, что эталон — сверка ничего не проверяет`)
      continue
    }
  }
  oracleWorking += 1
}

// ---------- SQL ----------

const SQL = await initSqlJs()

interface SqlOutcome {
  error?: string
  rows: number
  hasResult: boolean
}

function runSql(fixture: string, sql: string): SqlOutcome {
  const db = new SQL.Database()
  try {
    db.run(fixture)
    const result = db.exec(sql)
    const last = result[result.length - 1]
    return { rows: last ? last.values.length : 0, hasResult: Boolean(last) }
  } catch (error) {
    return { error: (error as Error).message, rows: 0, hasResult: false }
  } finally {
    db.close()
  }
}

const sqlEntries = selected.filter((e) => e.exercise.language === 'sql' && e.exercise.fixture)

for (const { file, where, exercise } of sqlEntries) {
  const fixture = exercise.fixture as string

  const solution = runSql(fixture, exercise.solution)
  if (solution.error) {
    errors.push(`[${file}] ${where}: эталонное решение падает на фикстуре\n    ${solution.error}`)
    continue
  }
  // Пустая выборка — почти всегда признак того, что данные фикстуры
  // не подходят под условие задачи: студент не поймёт, верен ли ответ
  if (solution.hasResult && solution.rows === 0) {
    errors.push(`[${file}] ${where}: эталонный запрос возвращает 0 строк — добавьте подходящие данные в фикстуру`)
  }
}

// ---------- Итог ----------

const skippedSql = selected.filter((e) => e.exercise.language === 'sql' && !e.exercise.fixture)
const other = selected.filter((e) => e.exercise.language !== 'python' && e.exercise.language !== 'sql')

rmSync(workDir, { recursive: true, force: true })

console.log(`Заданий с кодом: ${selected.length}`)
console.log(`  Python с авторскими тестами: ${pythonEntries.length}`)
console.log(`  Python со сверкой по эталону: ${oracleWorking} (не проверяются: ${oracleUnavailable.length})`)
console.log(`  SQL с автопроверкой:    ${sqlEntries.length} (без фикстуры: ${skippedSql.length})`)
console.log(`  Без автопроверки по языку (bash/yaml/docker/http/json/text): ${other.length}`)

if (oracleUnavailable.length > 0) {
  console.log(`
Без автоматической проверки (отмечаются вручную):`)
  for (const item of oracleUnavailable) console.log('  -', item)
}

if (errors.length > 0) {
  console.error(`\nОШИБКИ (${errors.length}):`)
  for (const error of errors) console.error(' -', error)
  process.exit(1)
}
console.log('\nВсе автопроверки исправны ✓')
