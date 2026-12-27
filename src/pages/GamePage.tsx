import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { FastForward, Pause, Play, Siren } from 'lucide-react'
import IncidentPanel from '@/components/game/IncidentPanel'
import Journal from '@/components/game/Journal'
import Shop from '@/components/game/Shop'
import SystemMap from '@/components/game/SystemMap'
import WarmUp from '@/components/game/WarmUp'
import { useProgress } from '@/context/progress-store'
import { courses } from '@/data/courses'
import {
  BRIEFING_REWARD, buy, CAMPAIGN_DAYS, continueEndless, currentMetrics, dayRps, finishBriefing, forecast,
  lessonBonus, newGame, PEAK_FACTOR, resolveIncident, SHIFT_SECONDS, SLO_ERROR_RATE, SLO_LATENCY_MS,
  spendTime, startShift, step, totalUpkeep,
} from '@/game/engine'
import type { GameState, Metrics, ShiftStats } from '@/game/engine'
import { getIncident } from '@/game/incidents'
import { loadGame, loadRecords, markSolved, saveGame, updateRecords } from '@/game/storage'
import type { Records } from '@/game/storage'
import { usePageTitle } from '@/hooks/use-page-title'
import { lessonWord } from '@/lib/format'

const TICK_MS = 100

const primaryButton =
  'rounded bg-brand px-6 py-3 text-sm font-medium text-brand-contrast transition-colors hover:bg-brand-strong'
const secondaryButton =
  'rounded border border-line-2 px-6 py-3 text-sm font-medium text-fg transition-colors hover:border-brand'

const money = (value: number) => (value < 0 ? '−$' : '$') + Math.abs(Math.round(value)).toLocaleString('ru-RU')
const percent = (value: number) => `${(value * 100).toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`

function Stat({ label, children, bad = false }: { label: string; children: ReactNode; bad?: boolean }) {
  return (
    <div>
      <div className="text-xs text-fg-muted">{label}</div>
      <div className={`mt-0.5 text-lg font-medium tabular-nums ${bad ? 'text-red-400' : 'text-fg'}`}>{children}</div>
    </div>
  )
}

function Hud({ state, metrics, children }: { state: GameState; metrics?: Metrics; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 px-5 py-4">
        <div className="grid grid-cols-3 gap-x-8 gap-y-3 sm:flex sm:flex-wrap">
          <Stat label="Смена">
            {state.day}
            {state.day <= CAMPAIGN_DAYS && <span className="text-fg-muted"> / {CAMPAIGN_DAYS}</span>}
          </Stat>
          <Stat label="Бюджет" bad={state.money < 0}>{money(state.money)}</Stat>
          <Stat label="Репутация" bad={state.reputation < 30}>{Math.round(state.reputation)}</Stat>
          {metrics && (
            <>
              <Stat label="Трафик">{Math.round(metrics.rps)} rps</Stat>
              <Stat label="Ответ" bad={metrics.latency > SLO_LATENCY_MS}>{Math.round(metrics.latency)} мс</Stat>
              <Stat label="Ошибки" bad={metrics.errorRate > SLO_ERROR_RATE}>{percent(metrics.errorRate)}</Stat>
            </>
          )}
        </div>
        {children}
      </div>
      {metrics && (
        <div className="h-1 w-full overflow-hidden rounded-b-xl bg-surface-2">
          <div
            className="h-full bg-brand"
            style={{ width: `${Math.min(100, (state.time / SHIFT_SECONDS) * 100)}%` }}
          />
        </div>
      )}
    </div>
  )
}

function ShiftReport({ stats, day }: { stats: ShiftStats; day: number }) {
  const uptime = stats.totalSeconds ? stats.goodSeconds / stats.totalSeconds : 1
  return (
    <section className="rounded-xl border border-line bg-surface p-5 sm:p-7">
      <h2 className="font-display text-xl font-medium text-fg">Итоги смены {day}</h2>
      <div className="mt-4 grid grid-cols-2 gap-x-8 gap-y-4 sm:flex sm:flex-wrap">
        <Stat label="Время в норме" bad={uptime < 0.8}>{percent(uptime)}</Stat>
        <Stat label="Потеряно запросов">{Math.round(stats.failed).toLocaleString('ru-RU')}</Stat>
        <Stat label="Выручка">{money(stats.income)}</Stat>
        <Stat label="Содержание систем">{money(-stats.upkeep)}</Stat>
      </div>
      {stats.incidents.length > 0 && (
        <ul className="mt-6 space-y-3">
          {stats.incidents.map(({ id, clean, escalated }) => {
            const incident = getIncident(id)
            if (!incident) return null
            return (
              <li key={id} className="max-w-3xl text-sm leading-relaxed text-fg-soft">
                <span className="font-medium text-fg">{incident.title}</span>{' '}
                <span className={clean ? 'text-green-400' : 'text-fg-muted'}>
                  ({escalated ? 'помог сеньор' : clean ? 'с первой попытки' : 'не с первой попытки'})
                </span>
                . {incident.principle}{' '}
                <Link to={`/courses/${incident.lesson}`} target="_blank" className="text-brand hover:underline">
                  Урок
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function Forecast({ state }: { state: GameState }) {
  const peak = Math.round(dayRps(state.day) * PEAK_FACTOR)
  const load = forecast(state)
  const nodes = [
    { name: 'приложение', load: load.appLoad },
    { name: 'база', load: load.dbLoad },
  ]
  const worst = nodes[0].load >= nodes[1].load ? nodes[0] : nodes[1]
  return (
    <p className="mt-2 max-w-3xl text-sm leading-relaxed text-fg-soft">
      Ожидаемый пик — {peak} rps.{' '}
      {state.levels.monitoring ? (
        <>
          Загрузка в пик: приложение{' '}
          <b className={nodes[0].load >= 0.85 ? 'text-red-400' : 'text-fg'}>{Math.round(nodes[0].load * 100)}%</b>, база{' '}
          <b className={nodes[1].load >= 0.85 ? 'text-red-400' : 'text-fg'}>{Math.round(nodes[1].load * 100)}%</b>.
          После 85% время ответа растёт лавиной.
        </>
      ) : worst.load >= 0.85 ? (
        <>Похоже, первым не выдержит узел «{worst.name}». Точные цифры покажет мониторинг.</>
      ) : (
        <>Текущей мощности должно хватить, если не случится инцидент.</>
      )}
    </p>
  )
}

export default function GamePage() {
  usePageTitle('Дежурный — симулятор backend-инженера')
  const { isLessonCompleted } = useProgress()
  const [game, setGame] = useState<GameState | null>(loadGame)
  const [records, setRecords] = useState<Records>(loadRecords)
  const [showMenu, setShowMenu] = useState(true)
  const [paused, setPaused] = useState(true)
  const [speed, setSpeed] = useState<1 | 2>(1)
  /** Инцидент открыт на разборе: время стоит, его тратят только действия */
  const [investigating, setInvestigating] = useState(false)
  const [warmingUp, setWarmingUp] = useState(false)

  const completedLessons = courses.reduce(
    (sum, course) => sum + course.lessons.filter((l) => isLessonCompleted(course.slug, l.slug)).length,
    0,
  )

  const phase = game?.phase
  const ticking = !showMenu && !paused && !investigating && phase === 'running'

  useEffect(() => {
    if (!ticking) return
    const timer = window.setInterval(() => {
      // Во вкладке на фоне игра стоит: иначе авария случится, пока вас нет
      if (document.hidden) return
      setGame((g) => g && step(g, (TICK_MS / 1000) * speed))
    }, TICK_MS)
    return () => window.clearInterval(timer)
  }, [ticking, speed])

  // Сохраняем раз в игровую секунду и на каждой смене фазы, а не каждый тик
  const saveKey = game
    ? [game.day, game.phase, Math.floor(game.time), game.activeIncident, game.briefingDone, game.nextLogId].join('/')
    : ''
  useEffect(() => {
    if (game) saveGame(game)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveKey])

  // Рекорды пишем в хранилище по итогам партии; меню перечитывает их при открытии
  const seed = game?.seed
  const day = game?.day ?? 0
  useEffect(() => {
    if (seed === undefined || (phase !== 'won' && phase !== 'lost')) return
    updateRecords((r) => ({
      ...r,
      bestDay: Math.max(r.bestDay, day),
      // Победа хранится по зерну партии: перезагрузка страницы не засчитает её дважды
      wins: phase === 'won' && !r.wins.includes(seed) ? [...r.wins, seed] : r.wins,
    }))
  }, [phase, seed, day])

  const start = () => {
    setGame(newGame(Math.floor(Math.random() * 2 ** 32), completedLessons))
    setShowMenu(false)
    setInvestigating(false)
    setWarmingUp(false)
  }

  const openMenu = () => {
    setRecords(loadRecords())
    setShowMenu(true)
  }

  const page = (content: ReactNode) => (
    <div className="mx-auto w-full max-w-7xl px-4 pb-24 pt-24 sm:px-6 lg:px-8">{content}</div>
  )

  // ---------- Меню ----------
  if (!game || showMenu) {
    const resumable = game && game.phase !== 'lost'
    return page(
      <>
        <header className="grid gap-10 pt-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-center">
          <div>
            <h1 className="font-display text-4xl font-medium tracking-[-0.02em] text-fg sm:text-5xl">Дежурный</h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-fg-soft">
              Вы единственный backend-инженер растущего стартапа. Продержитесь {CAMPAIGN_DAYS} смен: стройте
              систему под трафик и чините то, что в ней ломается.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              {resumable && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false)
                    setPaused(true)
                  }}
                  className={primaryButton}
                >
                  {game.phase === 'won' ? 'Вернуться к итогам' : `Продолжить, смена ${game.day}`}
                </button>
              )}
              <button type="button" onClick={start} className={resumable ? secondaryButton : primaryButton}>
                {resumable ? 'Начать заново' : 'Начать дежурство'}
              </button>
            </div>
            {records.bestDay > 0 && (
              <p className="mt-4 text-sm text-fg-muted">
                Лучший результат: смена {records.bestDay}
                {records.wins.length > 0 && `, кампаний пройдено: ${records.wins.length}`}
              </p>
            )}
          </div>
          <SystemMap
            running
            metrics={currentMetrics(PREVIEW)}
            levels={PREVIEW.levels}
          />
        </header>

        <section className="mt-14 grid gap-8 border-y border-line py-8 text-sm leading-relaxed text-fg-soft md:grid-cols-3">
          <div>
            <h2 className="font-medium text-fg">Стройте</h2>
            <p className="mt-1.5">
              Трафик растёт каждую смену. Индексы, кэш, очередь или ещё один сервер — денег хватит не на всё сразу.
            </p>
          </div>
          <div>
            <h2 className="font-medium text-fg">Чините</h2>
            <p className="mt-1.5">
              Читайте логи и EXPLAIN, ищите причину. Иногда хотфикс придётся написать самому — на SQL или Python.
            </p>
          </div>
          <div>
            <h2 className="font-medium text-fg">Учитесь — это выгодно</h2>
            <p className="mt-1.5">
              {completedLessons > 0
                ? `У вас ${lessonWord(completedLessons)} за плечами: +${money(lessonBonus(completedLessons))} на старте и подсказки в инцидентах по этим темам.`
                : 'Каждый пройденный урок добавляет денег на старте и подсказку в инциденте по своей теме.'}
            </p>
          </div>
        </section>

        <div className="mt-14">
          <Journal solved={records.solved} />
        </div>
      </>,
    )
  }

  // ---------- Финал ----------
  if (game.phase === 'won' || game.phase === 'lost') {
    const won = game.phase === 'won'
    return page(
      <div className="space-y-6">
        <section className="py-8">
          <h1 className="font-display text-4xl font-medium tracking-[-0.02em] text-fg sm:text-5xl">
            {won ? 'Прод выстоял' : game.lossReason === 'money' ? 'Деньги кончились' : 'Пользователи ушли'}
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-fg-soft">
            {won
              ? `${CAMPAIGN_DAYS} смен позади: на счету ${money(game.money)}, репутация ${Math.round(game.reputation)}. Можно остаться и проверить, какой трафик ваша система не переживёт.`
              : game.lossReason === 'money'
                ? `На смене ${game.day} бюджет ушёл глубоко в минус. Утечки денег чините первыми и не покупайте мощность задолго до того, как она понадобится.`
                : `На смене ${game.day} репутация упала до нуля. Обычно причина одна из двух: инцидент горел слишком долго или узел упёрся в потолок. Начните с самых дешёвых улучшений — они часто сильнее дорогих.`}
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            {won && (
              <button type="button" onClick={() => setGame(continueEndless(game))} className={primaryButton}>
                Остаться на дежурстве
              </button>
            )}
            <button type="button" onClick={start} className={won ? secondaryButton : primaryButton}>
              Сыграть ещё раз
            </button>
            <button type="button" onClick={openMenu} className={secondaryButton}>
              В меню
            </button>
          </div>
        </section>
        <ShiftReport stats={won && game.lastShift ? game.lastShift : game.stats} day={game.day} />
      </div>,
    )
  }

  // ---------- Брифинг ----------
  if (game.phase === 'briefing') {
    return page(
      <div className="space-y-6">
        <Hud state={game}>
          <button type="button" onClick={openMenu} className="text-sm text-fg-muted hover:text-fg">
            В меню
          </button>
        </Hud>

        {game.lastShift && <ShiftReport stats={game.lastShift} day={game.day - 1} />}

        {!game.briefingDone && (
          <section className="rounded-xl border border-line bg-surface p-5 sm:p-7">
            <h2 className="font-display text-xl font-medium text-fg">Разминка перед сменой</h2>
            {warmingUp ? (
              <div className="mt-4">
                <WarmUp
                  seed={`${game.seed}/${game.day}`}
                  onFinish={(correct) => {
                    setGame(finishBriefing(game, correct))
                    setWarmingUp(false)
                  }}
                />
              </div>
            ) : (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
                <p className="max-w-xl text-sm leading-relaxed text-fg-soft">
                  Три вопроса из курса, ${BRIEFING_REWARD} за каждый верный ответ. Можно пропустить.
                </p>
                <button type="button" onClick={() => setWarmingUp(true)} className={secondaryButton}>
                  Размяться
                </button>
              </div>
            )}
          </section>
        )}

        <section className="rounded-xl border border-line bg-surface p-5 sm:p-7">
          <h2 className="font-display text-xl font-medium text-fg">Подготовка к смене {game.day}</h2>
          <Forecast state={game} />
          <p className="mt-1 text-sm text-fg-muted">
            Содержание систем: {money(totalUpkeep(game.levels))} за смену.
          </p>
          <div className="mt-4">
            <Shop state={game} onBuy={(id) => setGame(buy(game, id))} wide />
          </div>
          <button
            type="button"
            onClick={() => {
              setGame(startShift(game))
              setPaused(false)
              setInvestigating(false)
              setWarmingUp(false)
              window.scrollTo({ top: 0 })
            }}
            className={`mt-7 ${primaryButton}`}
          >
            Начать смену {game.day}
          </button>
        </section>
      </div>,
    )
  }

  // ---------- Смена ----------
  const metrics = currentMetrics(game)
  const incident = getIncident(game.activeIncident)
  const open = investigating && incident

  return page(
    <div className="space-y-5">
      <Hud state={game} metrics={metrics}>
        {!open && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPaused(!paused)}
              className="flex items-center gap-2 rounded border border-line-2 px-4 py-2 text-sm text-fg hover:border-brand"
            >
              {paused ? <Play size={15} /> : <Pause size={15} />}
              {paused ? 'Продолжить' : 'Пауза'}
            </button>
            <button
              type="button"
              aria-pressed={speed === 2}
              onClick={() => setSpeed(speed === 1 ? 2 : 1)}
              className={`flex items-center gap-2 rounded border px-3 py-2 text-sm ${
                speed === 2 ? 'border-brand text-brand' : 'border-line-2 text-fg hover:border-brand'
              }`}
            >
              <FastForward size={15} />
              2×
            </button>
          </div>
        )}
      </Hud>

      {open ? (
        <IncidentPanel
          key={`${game.day}/${incident.id}`}
          incident={incident}
          freeClue={game.levels.monitoring > 0}
          shuffleKey={String(game.day)}
          onSpend={(seconds) => setGame((g) => g && spendTime(g, seconds))}
          onResolved={(resolution) => {
            setGame((g) => g && resolveIncident(g, resolution))
            if (!resolution.escalated) setRecords(markSolved(incident.id))
            setInvestigating(false)
            setPaused(false)
          }}
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-5">
            {incident ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-red-400/50 bg-red-400/10 p-5"
              >
                <div className="flex min-w-0 max-w-xl gap-3">
                  <Siren size={20} className="mt-0.5 shrink-0 text-red-400" />
                  <div>
                    <div className="font-medium text-fg">{incident.title}</div>
                    <p className="mt-1 text-sm leading-relaxed text-fg-soft">{incident.alert}</p>
                  </div>
                </div>
                <button type="button" onClick={() => setInvestigating(true)} className={primaryButton}>
                  Разобраться
                </button>
              </div>
            ) : (
              <p className="px-1 text-sm text-fg-muted">
                {paused
                  ? 'Пауза. Можно спокойно осмотреться и что-нибудь купить.'
                  : metrics.healthy
                    ? 'Система работает нормально.'
                    : 'Система не справляется с нагрузкой: добавьте мощности самому красному узлу.'}
              </p>
            )}
            <div className="rounded-xl border border-line bg-surface p-3 sm:p-5">
              <SystemMap metrics={metrics} levels={game.levels} running={ticking} />
              {metrics.botRps >= 1 && (
                <p className="mt-2 text-center text-xs text-fg-muted">
                  Фиолетовые точки — боты: {Math.round(metrics.botRps)} rps без выручки
                </p>
              )}
            </div>
            <ol className="space-y-1.5 px-1 text-sm" aria-label="Журнал смены">
              {game.log.slice(0, 6).map((entry) => (
                <li
                  key={entry.id}
                  className={
                    entry.tone === 'bad' ? 'text-red-400' : entry.tone === 'good' ? 'text-green-400' : 'text-fg-muted'
                  }
                >
                  {entry.text}
                </li>
              ))}
            </ol>
          </div>
          <aside className="rounded-xl border border-line bg-surface px-5 py-3">
            <h2 className="pt-1 text-sm font-medium text-fg">Улучшения</h2>
            <Shop state={game} onBuy={(id) => setGame((g) => g && buy(g, id))} />
          </aside>
        </div>
      )}
    </div>,
  )
}

/** Система для заставки в меню: всё куплено, нагрузка умеренная */
const PREVIEW: GameState = {
  ...newGame(1),
  day: 4,
  time: 30,
  levels: {
    monitoring: 1, index: 1, celery: 1, nginx: 1, app: 2, redis: 1, limiter: 1, ci: 1, db: 0, replica: 1,
  },
}
