import type { Problem } from '@/types/course'

/**
 * Сборники задач грузятся по требованию.
 *
 * Раньше здесь были статические импорты всех двенадцати файлов, и любая
 * страница, где упоминались задачи, тянула все 360 задач сразу (~600 КБ).
 * import.meta.glob оставляет каждый файл отдельным чанком: модуль
 * подгружает только свои две части, когда студент до них дошёл.
 */
const loaders = import.meta.glob<{ problems: Problem[] }>('./*-[12].ts')

/** Задачи модуля: часть 1 (лёгкие → средние) плюс часть 2 (средние → сложные) */
export async function loadProblems(courseSlug: string): Promise<Problem[]> {
  const parts = await Promise.all(
    [1, 2].map(async (part) => {
      const loader = loaders[`./${courseSlug}-${part}.ts`]
      if (!loader) return []
      const module = await loader()
      return module.problems
    }),
  )
  return parts.flat()
}
