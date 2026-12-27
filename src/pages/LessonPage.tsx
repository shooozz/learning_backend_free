import { Link, Navigate, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, CheckCircle2, Circle, Clock, Siren } from 'lucide-react'
import CodeTaskCard from '@/components/course/CodeTaskCard'
import LessonBlocks from '@/components/course/LessonBlocks'
import QuizCard from '@/components/course/QuizCard'
import { useProgress } from '@/context/progress-store'
import { getLesson } from '@/data/courses'
import { incidentsForLesson } from '@/game/incidents'
import { usePageTitle } from '@/hooks/use-page-title'

export default function LessonPage() {
  const { courseSlug, lessonSlug } = useParams()
  const ref = getLesson(courseSlug, lessonSlug)
  usePageTitle(ref ? `${ref.lesson.title} — ${ref.course.title}` : 'Урок — Roadmap Hero')
  const { isLessonCompleted, setLessonCompleted, isExerciseCompleted } = useProgress()

  if (!ref) {
    return <Navigate to={courseSlug ? `/courses/${courseSlug}` : '/courses'} replace />
  }

  const { course, lesson, index } = ref
  const completed = isLessonCompleted(course.slug, lesson.slug)
  const prevLesson = index > 0 ? course.lessons[index - 1] : undefined
  const nextLesson = index < course.lessons.length - 1 ? course.lessons[index + 1] : undefined
  const lessonIncidents = incidentsForLesson(`${course.slug}/${lesson.slug}`)
  const doneExercises = lesson.exercises.filter((e) =>
    isExerciseCompleted(course.slug, lesson.slug, e.id),
  ).length

  const exerciseCards = lesson.exercises.map((exercise, i) => {
    // Порядковый номер внутри своего типа: «Вопрос 2», «Задание 1»
    const number = lesson.exercises
      .slice(0, i + 1)
      .filter((e) => e.type === exercise.type).length
    return exercise.type === 'quiz' ? (
      <QuizCard
        key={`${lesson.slug}/${exercise.id}`}
        exercise={exercise}
        courseSlug={course.slug}
        lessonSlug={lesson.slug}
        number={number}
      />
    ) : (
      <CodeTaskCard
        key={`${lesson.slug}/${exercise.id}`}
        exercise={exercise}
        courseSlug={course.slug}
        lessonSlug={lesson.slug}
        number={number}
      />
    )
  })

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pb-24 pt-28 sm:px-6 lg:px-8">
      <div className="lg:grid lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-12">
        {/* Боковая навигация по модулю */}
        <aside className="hidden lg:block">
          <div className="sticky top-24 rounded-xl border border-line bg-surface p-5">
            <Link
              to={`/courses/${course.slug}`}
              className="flex items-center gap-2 text-sm text-fg-muted transition-colors hover:text-fg"
            >
              <ArrowLeft size={14} />
              <span className="truncate">{course.title}</span>
            </Link>
            <div className="mt-4 space-y-1">
              {course.lessons.map((l, i) => {
                const active = l.slug === lesson.slug
                const done = isLessonCompleted(course.slug, l.slug)
                return (
                  <Link
                    key={l.slug}
                    to={`/courses/${course.slug}/${l.slug}`}
                    className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition-colors ${
                      active
                        ? 'bg-brand/10 text-fg'
                        : 'text-fg-muted hover:bg-surface-2 hover:text-fg'
                    }`}
                  >
                    {done ? (
                      <CheckCircle2 size={15} className="flex-shrink-0 text-brand" />
                    ) : (
                      <span
                        className={`flex h-[18px] w-[18px] flex-shrink-0 items-center justify-center rounded-full border font-mono text-[10px] ${
                          active ? 'border-brand text-brand' : 'border-line-2'
                        }`}
                      >
                        {i + 1}
                      </span>
                    )}
                    <span className="truncate">{l.title}</span>
                  </Link>
                )
              })}
            </div>
          </div>
        </aside>

        {/* Контент урока */}
        <article className="min-w-0">
          <Link
            to={`/courses/${course.slug}`}
            className="inline-flex items-center gap-2 text-sm text-fg-muted transition-colors hover:text-fg lg:hidden"
          >
            <ArrowLeft size={14} />
            {course.title}
          </Link>

          <header className="mt-4 lg:mt-0">
            <div className="flex flex-wrap items-center gap-4 text-xs text-fg-muted">
              <span className="font-semibold uppercase tracking-[0.05em] text-brand">
                Урок {index + 1} из {course.lessons.length}
              </span>
              <span className="flex items-center gap-1.5">
                <Clock size={13} />
                {lesson.duration} мин
              </span>
              {completed && (
                <span className="flex items-center gap-1.5 rounded-full border border-green-400/30 bg-green-400/10 px-3 py-1 font-medium text-green-400">
                  <CheckCircle2 size={13} />
                  Пройден
                </span>
              )}
            </div>
            <h1 className="font-display mt-4 text-3xl font-medium tracking-[-0.02em] text-fg sm:text-4xl">
              {lesson.title}
            </h1>
            <p className="mt-3 text-base leading-relaxed text-fg-muted">{lesson.description}</p>
          </header>

          <div className="mt-10">
            <LessonBlocks blocks={lesson.blocks} />
          </div>

          {lesson.exercises.length > 0 && (
            <section className="mt-14">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-2xl font-medium text-fg">Практика</h2>
                <span className="text-sm text-fg-muted">
                  {doneExercises}/{lesson.exercises.length} выполнено
                </span>
              </div>
              <div className="mt-6 space-y-6">{exerciseCards}</div>
            </section>
          )}

          {lessonIncidents.length > 0 && (
            <section className="mt-14">
              <h2 className="font-display text-2xl font-medium text-fg">Проверьте себя на проде</h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-fg-muted">
                Инциденты на тему этого урока из игры «Дежурный».
              </p>
              <ul className="mt-5 space-y-3">
                {lessonIncidents.map((incident) => (
                  <li key={incident.id}>
                    <Link
                      to={`/game/incidents/${incident.id}`}
                      className="group flex items-center gap-4 rounded-xl border border-line bg-surface p-4 transition-colors hover:border-brand/40"
                    >
                      <Siren size={18} className="flex-shrink-0 text-red-400" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-fg">{incident.title}</span>
                        <span className="mt-0.5 block text-sm leading-relaxed text-fg-muted">{incident.alert}</span>
                      </span>
                      <ArrowRight
                        size={16}
                        className="flex-shrink-0 text-fg-muted transition-transform group-hover:translate-x-0.5"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="mt-14 border-t border-line pt-8">
            <button
              type="button"
              onClick={() => setLessonCompleted(course.slug, lesson.slug, !completed)}
              className={`flex items-center gap-2 rounded px-6 py-3 text-sm font-medium transition-colors ${
                completed
                  ? 'border border-green-400/40 bg-green-400/10 text-green-400 hover:bg-green-400/15'
                  : 'bg-brand text-brand-contrast hover:bg-brand-strong'
              }`}
            >
              {completed ? <CheckCircle2 size={16} /> : <Circle size={16} />}
              {completed ? 'Урок пройден' : 'Отметить пройденным'}
            </button>

            <div className="mt-8 flex flex-col gap-4 sm:flex-row">
              {prevLesson ? (
                <Link
                  to={`/courses/${course.slug}/${prevLesson.slug}`}
                  className="group flex flex-1 items-center gap-3 rounded-xl border border-line bg-surface p-4 transition-colors hover:border-brand/40"
                >
                  <ArrowLeft
                    size={16}
                    className="flex-shrink-0 text-fg-muted transition-transform group-hover:-translate-x-0.5"
                  />
                  <div className="min-w-0">
                    <div className="text-xs text-fg-muted">Предыдущий урок</div>
                    <div className="truncate text-sm font-medium text-fg">
                      {prevLesson.title}
                    </div>
                  </div>
                </Link>
              ) : (
                <div className="hidden flex-1 sm:block" />
              )}
              {nextLesson ? (
                <Link
                  to={`/courses/${course.slug}/${nextLesson.slug}`}
                  className="group flex flex-1 items-center justify-end gap-3 rounded-xl border border-line bg-surface p-4 text-right transition-colors hover:border-brand/40"
                >
                  <div className="min-w-0">
                    <div className="text-xs text-fg-muted">Следующий урок</div>
                    <div className="truncate text-sm font-medium text-fg">
                      {nextLesson.title}
                    </div>
                  </div>
                  <ArrowRight
                    size={16}
                    className="flex-shrink-0 text-fg-muted transition-transform group-hover:translate-x-0.5"
                  />
                </Link>
              ) : (
                <Link
                  to={`/courses/${course.slug}`}
                  className="group flex flex-1 items-center justify-end gap-3 rounded-xl border border-brand/40 bg-brand/5 p-4 text-right transition-colors hover:bg-brand/10"
                >
                  <div>
                    <div className="text-xs text-fg-muted">Это был последний урок</div>
                    <div className="text-sm font-medium text-brand">Завершить модуль</div>
                  </div>
                  <ArrowRight size={16} className="flex-shrink-0 text-brand" />
                </Link>
              )}
            </div>
          </div>
        </article>
      </div>
    </div>
  )
}
