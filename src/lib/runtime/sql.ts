/**
 * SQL-рантайм: настоящая SQLite, скомпилированная в WebAssembly (sql.js).
 * База создаётся в памяти на каждый запуск, наполняется фикстурой задачи
 * и уничтожается — «испортить» её запросом нельзя, всегда чистый старт.
 */

const SQLJS_VERSION = '1.14.2'
const SQLJS_BASE = `https://cdn.jsdelivr.net/npm/sql.js@${SQLJS_VERSION}/dist/`

export interface SqlTable {
  columns: string[]
  values: unknown[][]
}

export interface SqlRunResult {
  status: 'ok' | 'error' | 'load-error'
  /** Результаты SELECT-запросов (у INSERT/UPDATE результата нет) */
  tables: SqlTable[]
  error?: string
}

export type SqlCheckResult =
  | { status: 'passed'; tables: SqlTable[] }
  | { status: 'failed'; tables: SqlTable[]; reason: string; expected?: SqlTable; actual?: SqlTable }
  | { status: 'error'; error: string }

interface SqlJsDatabase {
  run: (sql: string) => void
  exec: (sql: string) => SqlTable[]
  close: () => void
}

interface SqlJsStatic {
  Database: new () => SqlJsDatabase
}

declare global {
  interface Window {
    initSqlJs?: (config: { locateFile: (file: string) => string }) => Promise<SqlJsStatic>
  }
}

let sqlPromise: Promise<SqlJsStatic> | null = null

/** sql.js поставляется как UMD-скрипт, поэтому подключаем тегом <script> */
function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = src
    script.onload = () => resolve()
    script.onerror = () => reject(new Error(`Не удалось загрузить ${src}`))
    document.head.appendChild(script)
  })
}

async function getSql(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    sqlPromise = (async () => {
      if (!window.initSqlJs) await loadScript(`${SQLJS_BASE}sql-wasm.js`)
      if (!window.initSqlJs) throw new Error('sql.js не инициализировался')
      return window.initSqlJs({ locateFile: (file) => `${SQLJS_BASE}${file}` })
    })()
  }
  return sqlPromise
}

/** Выполняет SQL поверх фикстуры и возвращает результаты запросов */
export async function runSql(sql: string, fixture?: string): Promise<SqlRunResult> {
  let SQL: SqlJsStatic
  try {
    SQL = await getSql()
  } catch (error) {
    return { status: 'load-error', tables: [], error: String(error) }
  }

  const db = new SQL.Database()
  try {
    if (fixture) db.run(fixture)
    const tables = db.exec(sql)
    return { status: 'ok', tables }
  } catch (error) {
    return { status: 'error', tables: [], error: (error as Error).message }
  } finally {
    db.close()
  }
}

/** Снимок всей базы: схема плюс содержимое каждой таблицы — для сравнения состояний */
function dumpDatabase(db: SqlJsDatabase): string {
  const schema = db.exec(
    "SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
  )
  const parts: string[] = [JSON.stringify(schema)]

  const tables = db.exec(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  )
  for (const row of tables[0]?.values ?? []) {
    const name = String(row[0])
    const rows = db.exec(`SELECT * FROM "${name}"`)
    // Порядок строк в таблице не определён — сравниваем как множество
    const values = (rows[0]?.values ?? []).map((r) => JSON.stringify(r)).sort()
    parts.push(`${name}:${values.join('|')}`)
  }
  return parts.join('\n')
}

const rowsToKey = (table: SqlTable, ordered: boolean): string => {
  const rows = table.values.map((row) => JSON.stringify(row))
  return (ordered ? rows : [...rows].sort()).join('|')
}

/**
 * Проверка SQL-задачи: эталоном служит решение автора. Оба запроса
 * выполняются на одинаковых копиях базы, после чего сравниваются
 * и результат выборки, и итоговое состояние базы (для INSERT/UPDATE/DDL).
 */
export async function checkSql(
  userSql: string,
  solutionSql: string,
  fixture?: string,
): Promise<SqlCheckResult> {
  let SQL: SqlJsStatic
  try {
    SQL = await getSql()
  } catch (error) {
    return { status: 'error', error: String(error) }
  }

  const userDb = new SQL.Database()
  const solutionDb = new SQL.Database()
  try {
    if (fixture) {
      userDb.run(fixture)
      solutionDb.run(fixture)
    }

    let userTables: SqlTable[]
    try {
      userTables = userDb.exec(userSql)
    } catch (error) {
      return { status: 'error', error: (error as Error).message }
    }

    const solutionTables = solutionDb.exec(solutionSql)
    const expected = solutionTables[solutionTables.length - 1]
    const actual = userTables[userTables.length - 1]

    // ORDER BY в эталоне означает, что порядок строк — часть правильного ответа
    const ordered = /order\s+by/i.test(solutionSql)

    if (expected) {
      if (!actual) {
        return {
          status: 'failed',
          tables: userTables,
          reason: 'Запрос не вернул результат, а должен вернуть выборку строк.',
          expected,
        }
      }
      if (expected.values.length !== actual.values.length) {
        return {
          status: 'failed',
          tables: userTables,
          reason: `Ожидалось строк: ${expected.values.length}, получено: ${actual.values.length}.`,
          expected,
          actual,
        }
      }
      if (rowsToKey(expected, ordered) !== rowsToKey(actual, ordered)) {
        return {
          status: 'failed',
          tables: userTables,
          reason: ordered
            ? 'Значения или их порядок отличаются от ожидаемых (в задаче важна сортировка).'
            : 'Значения в строках отличаются от ожидаемых.',
          expected,
          actual,
        }
      }
    }

    if (dumpDatabase(userDb) !== dumpDatabase(solutionDb)) {
      return {
        status: 'failed',
        tables: userTables,
        reason: 'Итоговое состояние базы отличается от ожидаемого (проверьте изменения данных или схемы).',
      }
    }

    return { status: 'passed', tables: userTables }
  } finally {
    userDb.close()
    solutionDb.close()
  }
}
