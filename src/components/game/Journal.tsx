import { Link } from 'react-router-dom'
import { CheckCircle2, Circle, Code2 } from 'lucide-react'
import { incidents } from '@/game/incidents'

/** Коллекция инцидентов: решённые отмечены, любой можно разобрать отдельно */
export default function Journal({ solved }: { solved: string[] }) {
  const count = incidents.filter((i) => solved.includes(i.id)).length
  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-display text-2xl font-medium text-fg">Журнал инцидентов</h2>
        <span className="text-sm tabular-nums text-fg-muted">
          Закрыто {count} из {incidents.length}
        </span>
      </div>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-fg-muted">
        Любой инцидент можно разобрать отдельно: без таймера и денег.
      </p>
      <ul className="mt-5 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
        {incidents.map((incident) => (
          <li key={incident.id} className="border-b border-line">
            <Link
              to={`/game/incidents/${incident.id}`}
              className="flex items-center gap-2.5 py-3 text-sm text-fg-soft transition-colors hover:text-brand"
            >
              {solved.includes(incident.id) ? (
                <CheckCircle2 size={16} className="shrink-0 text-green-400" aria-label="Закрыт" />
              ) : (
                <Circle size={16} className="shrink-0 text-fg-faint" aria-label="Ещё не закрыт" />
              )}
              <span className="min-w-0 flex-1">{incident.title}</span>
              {incident.hotfix && <Code2 size={15} className="shrink-0 text-fg-muted" aria-label="Нужен код" />}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
