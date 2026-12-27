import { useState } from 'react'
import RichText from '@/components/course/RichText'
import { useProgress } from '@/context/progress-store'
import { courses } from '@/data/courses'
import { BRIEFING_REWARD } from '@/game/engine'
import { hashString, stableOrder } from '@/lib/shuffle'
import type { QuizExercise } from '@/types/course'

const QUESTIONS = 3

interface Question {
  key: string
  lessonTitle: string
  exercise: QuizExercise
}

/** Сначала вопросы из пройденных уроков: разминка работает как повторение */
function pickQuestions(seed: string, isLessonCompleted: (c: string, l: string) => boolean): Question[] {
  const rank = new Map<string, number>()
  const all = courses.flatMap((course) =>
    course.lessons.flatMap((lesson) =>
      lesson.exercises
        .filter((e): e is QuizExercise => e.type === 'quiz')
        .map((exercise) => {
          const key = `${course.slug}/${lesson.slug}/${exercise.id}`
          const studied = isLessonCompleted(course.slug, lesson.slug)
          rank.set(key, hashString(`${seed}/${key}`) / 2 ** 32 + (studied ? 0 : 1))
          return { key, lessonTitle: lesson.title, exercise }
        }),
    ),
  )
  return all.sort((a, b) => rank.get(a.key)! - rank.get(b.key)!).slice(0, QUESTIONS)
}

interface WarmUpProps {
  seed: string
  onFinish: (correct: number) => void
}

export default function WarmUp({ seed, onFinish }: WarmUpProps) {
  const { isLessonCompleted } = useProgress()
  const [questions] = useState(() => pickQuestions(seed, isLessonCompleted))
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const [correct, setCorrect] = useState(0)

  const { exercise, key, lessonTitle } = questions[index]
  const last = index === questions.length - 1

  const choose = (option: number) => {
    if (selected !== null) return
    setSelected(option)
    if (option === exercise.correctIndex) setCorrect(correct + 1)
  }

  const next = () => {
    if (last) {
      onFinish(correct)
      return
    }
    setIndex(index + 1)
    setSelected(null)
  }

  return (
    <div>
      <p className="text-xs text-fg-muted">
        Вопрос {index + 1} из {questions.length}, урок «{lessonTitle}»
      </p>
      <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-fg">
        <RichText text={exercise.question} />
      </p>
      <div className="mt-4 max-w-3xl space-y-2">
        {stableOrder(exercise.options.length, `${seed}/${key}`).map((option) => {
          const tone =
            selected === null
              ? 'border-line-2 text-fg-soft hover:border-brand hover:text-fg'
              : option === exercise.correctIndex
                ? 'border-green-400/40 bg-green-400/10 text-fg'
                : option === selected
                  ? 'border-red-400/40 bg-red-400/10 text-fg'
                  : 'border-line text-fg-muted'
          return (
            <button
              key={option}
              type="button"
              disabled={selected !== null}
              onClick={() => choose(option)}
              className={`block w-full rounded-lg border px-4 py-3 text-left text-sm leading-relaxed transition-colors ${tone}`}
            >
              <RichText text={exercise.options[option]} />
            </button>
          )
        })}
      </div>
      {selected !== null && (
        <div role="status" className="mt-4 max-w-3xl">
          <p className="text-sm leading-relaxed text-fg-soft">
            <span className={`font-medium ${selected === exercise.correctIndex ? 'text-green-400' : 'text-red-400'}`}>
              {selected === exercise.correctIndex ? `Верно, +$${BRIEFING_REWARD}.` : 'Неверно.'}
            </span>{' '}
            <RichText text={exercise.explanation} />
          </p>
          <button
            type="button"
            onClick={next}
            className="mt-4 rounded border border-brand px-5 py-2 text-sm font-medium text-brand transition-colors hover:bg-brand hover:text-brand-contrast"
          >
            {last ? 'Закончить разминку' : 'Дальше'}
          </button>
        </div>
      )}
    </div>
  )
}
