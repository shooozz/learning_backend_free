import type { CodeExercise } from '@/types/course'

/**
 * Пакеты, которых нет в браузерном Python (Pyodide) и которые нельзя
 * туда доставить: им нужен настоящий сервер, сеть или системные сокеты.
 * Задание, чьё решение их импортирует, исполнить в браузере невозможно —
 * такие задания честно помечаются как «пишем код, проверяем себя сами».
 */
const UNAVAILABLE_MODULES = [
  'fastapi',
  'starlette',
  'uvicorn',
  'django',
  'rest_framework',
  'flask',
  'httpx',
  'requests',
  'aiohttp',
  'redis',
  'celery',
  'kombu',
  'kafka',
  'confluent_kafka',
  'aiokafka',
  'pika',
  'psycopg',
  'psycopg2',
  'asyncpg',
  'sqlalchemy',
  'alembic',
  'pymongo',
  'motor',
  'boto3',
  'pytest',
  'prometheus_client',
  'pandas',
  'numpy',
]

const IMPORT_PATTERN = new RegExp(
  `^\\s*(?:from|import)\\s+(${UNAVAILABLE_MODULES.join('|')})\\b`,
  'm',
)

/** Можно ли выполнить это задание прямо в браузере */
export function isBrowserRunnable(exercise: CodeExercise): boolean {
  if (exercise.language === 'python') {
    // Смотрим на эталонное решение: именно оно показывает, что задача
    // требует по-настоящему (заготовка обычно пустая)
    return !IMPORT_PATTERN.test(exercise.solution)
  }
  // SQL исполняем только там, где есть фикстура: без таблиц запрос бессмыслен
  if (exercise.language === 'sql') return Boolean(exercise.fixture)
  return false
}
