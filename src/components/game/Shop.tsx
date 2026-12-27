import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronDown } from 'lucide-react'
import { buyBlock, nextCost, upgrades } from '@/game/engine'
import type { GameState } from '@/game/engine'
import type { UpgradeId } from '@/game/types'

interface ShopProps {
  state: GameState
  onBuy: (id: UpgradeId) => void
  /** На брифинге карточки в несколько колонок, во время смены — узкий столбец */
  wide?: boolean
}

export default function Shop({ state, onBuy, wide = false }: ShopProps) {
  const [expanded, setExpanded] = useState<UpgradeId | null>(null)

  return (
    <div className={wide ? 'grid gap-x-8 md:grid-cols-2' : ''}>
      {upgrades.map((upgrade) => {
        const level = state.levels[upgrade.id]
        const cost = nextCost(state, upgrade.id)
        const block = buyBlock(state, upgrade.id)
        const open = expanded === upgrade.id
        const requires = upgrades.find((u) => u.id === upgrade.requires)?.title
        return (
          <div key={upgrade.id} className="border-b border-line py-3">
            <div className="flex items-start justify-between gap-3">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setExpanded(open ? null : upgrade.id)}
                className="min-w-0 text-left"
              >
                <span className="flex items-center gap-1.5 text-sm font-medium text-fg">
                  {upgrade.title}
                  {upgrade.costs.length > 1 && level > 0 && <span className="text-fg-muted">+{level}</span>}
                  <ChevronDown
                    size={14}
                    className={`shrink-0 text-fg-muted transition-transform ${open ? 'rotate-180' : ''}`}
                  />
                </span>
                <span className="mt-0.5 block text-[13px] leading-snug text-fg-muted">
                  {block === 'requires' ? `Сначала нужен ${requires}` : upgrade.description}
                </span>
              </button>
              {cost === null ? (
                <span className="flex shrink-0 items-center gap-1 py-1.5 text-sm text-green-400">
                  <Check size={15} />
                  Есть
                </span>
              ) : (
                <button
                  type="button"
                  disabled={block !== null}
                  onClick={() => onBuy(upgrade.id)}
                  aria-label={`Купить: ${upgrade.title} за $${cost}`}
                  className="shrink-0 rounded border border-brand px-3 py-1.5 text-sm font-medium tabular-nums text-brand transition-colors hover:bg-brand hover:text-brand-contrast disabled:border-line-2 disabled:text-fg-faint disabled:hover:bg-transparent"
                >
                  ${cost}
                </button>
              )}
            </div>
            {open && (
              <div className="mt-2 text-[13px] leading-relaxed text-fg-soft">
                {upgrade.why}
                {upgrade.upkeep > 0 && ` Содержание — $${upgrade.upkeep} за смену.`}{' '}
                <Link to={`/courses/${upgrade.lesson}`} target="_blank" className="text-brand hover:underline">
                  Открыть урок
                </Link>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
