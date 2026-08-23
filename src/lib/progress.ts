import type { Course } from '@/types/course'

/**
 * Подсчёт прогресса вынесен из контекста намеренно.
 *
 * Раньше ProgressProvider импортировал весь учебный контент, чтобы знать
 * число уроков — и тянул сотни килобайт курсов в главный бандл, включая
 * лендинг, где они не нужны. Теперь считают эти функции, а данные курса
 * передаёт вызывающий: у него они и так есть.
 */

export interface ProgressSummary {
  completed: number
  total: number
  percent: number
}

const summarize = (completed: number, total: number): ProgressSummary => ({
  completed,
  total,
  percent: total === 0 ? 0 : Math.round((completed / total) * 100),
})

type LessonPredicate = (courseSlug: string, lessonSlug: string) => boolean

/** Прогресс по одному модулю */
export function courseProgress(course: Course, isLessonCompleted: LessonPredicate): ProgressSummary {
  const done = course.lessons.filter((lesson) => isLessonCompleted(course.slug, lesson.slug)).length
  return summarize(done, course.lessons.length)
}

/** Прогресс по всем модулям сразу */
export function overallProgress(
  courses: Course[],
  isLessonCompleted: LessonPredicate,
): ProgressSummary {
  const total = courses.reduce((acc, course) => acc + course.lessons.length, 0)
  const completed = courses.reduce(
    (acc, course) =>
      acc + course.lessons.filter((lesson) => isLessonCompleted(course.slug, lesson.slug)).length,
    0,
  )
  return summarize(completed, total)
}
