import { useEffect, useRef } from 'react'
import type { Metrics } from '@/game/engine'
import type { UpgradeId } from '@/game/types'

type NodeId = 'users' | 'nginx' | 'app' | 'redis' | 'db' | 'replica' | 'celery'

interface Point {
  x: number
  y: number
}

interface Layout {
  width: number
  height: number
  node: { w: number; h: number }
  at: Record<NodeId, Point>
}

// Две раскладки вместо масштабирования одной: на телефоне широкая схема
// ужалась бы до нечитаемых подписей
const WIDE: Layout = {
  width: 760,
  height: 330,
  node: { w: 138, h: 68 },
  at: {
    users: { x: 80, y: 165 },
    nginx: { x: 260, y: 165 },
    app: { x: 455, y: 165 },
    redis: { x: 675, y: 52 },
    db: { x: 675, y: 165 },
    replica: { x: 675, y: 278 },
    celery: { x: 455, y: 278 },
  },
}

const NARROW: Layout = {
  width: 340,
  height: 430,
  node: { w: 104, h: 64 },
  at: {
    users: { x: 170, y: 40 },
    nginx: { x: 170, y: 140 },
    app: { x: 170, y: 245 },
    celery: { x: 58, y: 245 },
    redis: { x: 282, y: 245 },
    db: { x: 112, y: 375 },
    replica: { x: 228, y: 375 },
  },
}

const LABELS: Record<NodeId, string> = {
  users: 'Пользователи',
  nginx: 'Nginx',
  app: 'Приложение',
  redis: 'Redis',
  db: 'PostgreSQL',
  replica: 'Реплика',
  celery: 'Celery',
}

const COLORS = { ok: '#4d86ff', warn: '#f59e0b', bad: '#ef4444', bot: '#a78bfa' }

const loadColor = (load: number) => (load >= 0.95 ? COLORS.bad : load >= 0.75 ? COLORS.warn : COLORS.ok)
const loadWord = (load: number) => (load >= 0.95 ? 'перегрузка' : load >= 0.75 ? 'на пределе' : 'в норме')

interface Packet {
  path: Point[]
  leg: number
  t: number
  color: string
  /** Упавший запрос гаснет на узле, до которого дошёл */
  fails: boolean
}

interface SystemMapProps {
  metrics: Metrics
  levels: Record<UpgradeId, number>
  running: boolean
}

function Diagram({ metrics, levels, running, layout }: SystemMapProps & { layout: Layout }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const { at, node, width, height } = layout
  const compact = layout === NARROW

  // Анимация живёт в своём цикле и читает свежие данные через ref
  const live = useRef({ metrics, levels, running })
  useEffect(() => {
    live.current = { metrics, levels, running }
  })

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = width * ratio
    canvas.height = height * ratio

    let packets: Packet[] = []
    let debt = 0
    let last = performance.now()
    let frame = 0

    const spawn = (): Packet => {
      const { metrics: m, levels: lv } = live.current
      const entry = lv.nginx ? [at.users, at.nginx, at.app] : [at.users, at.app]
      const isBot = Math.random() < m.botRps / Math.max(1, m.rps + m.botRps)
      const kind = Math.random()
      let target: Point = at.db
      if (kind < 0.12 && lv.celery) target = at.celery
      else if (kind < 0.55 && lv.redis) target = at.redis
      else if (kind < 0.75 && lv.replica) target = at.replica
      return {
        path: [...entry, target],
        leg: 0,
        t: 0,
        color: isBot ? COLORS.bot : COLORS.ok,
        fails: Math.random() < m.errorRate,
      }
    }

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw)
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const { metrics: m, running: active } = live.current
      if (!active) return

      // Корень сглаживает разброс: и 20, и 500 rps остаются читаемыми
      debt += Math.min(45, Math.sqrt(m.rps + m.botRps) * 2.6) * dt
      while (debt >= 1) {
        debt -= 1
        packets.push(spawn())
      }

      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, width, height)
      // Чем выше задержка, тем медленнее ползут запросы
      const speed = 2.1 / (1 + m.latency / 700)
      packets = packets.filter((p) => {
        p.t += dt * speed
        if (p.t >= 1) {
          p.t -= 1
          p.leg += 1
        }
        const dying = p.fails && p.leg >= p.path.length - 2
        if (p.leg >= p.path.length - 1 || (dying && p.t > 0.55)) return false
        const a = p.path[p.leg]
        const b = p.path[p.leg + 1]
        ctx.globalAlpha = dying ? 1 - p.t : 0.9
        ctx.fillStyle = dying ? COLORS.bad : p.color
        ctx.beginPath()
        ctx.arc(a.x + (b.x - a.x) * p.t, a.y + (b.y - a.y) * p.t + (dying ? p.t * 34 : 0), 3.2, 0, 7)
        ctx.fill()
        return true
      })
      ctx.globalAlpha = 1
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [at, width, height])

  const has: Record<NodeId, boolean> = {
    users: true,
    app: true,
    db: true,
    nginx: levels.nginx > 0,
    redis: levels.redis > 0,
    replica: levels.replica > 0,
    celery: levels.celery > 0,
  }
  const links: [NodeId, NodeId][] = [
    ...(has.nginx ? ([['users', 'nginx'], ['nginx', 'app']] as [NodeId, NodeId][]) : ([['users', 'app']] as [NodeId, NodeId][])),
    ['app', 'db'],
    ['app', 'redis'],
    ['app', 'replica'],
    ['app', 'celery'],
  ]
  const loads: Partial<Record<NodeId, number>> = { app: metrics.appLoad, db: metrics.dbLoad }
  const precise = levels.monitoring > 0

  const subtitle = (id: NodeId): string => {
    if (id === 'users') return `${Math.round(metrics.rps)} rps`
    const load = loads[id]
    if (load !== undefined) return precise ? `${Math.round(load * 100)}%` : loadWord(load)
    if (id === 'nginx') return levels.limiter ? 'с лимитером' : 'балансирует'
    if (id === 'redis') return 'кэш чтений'
    if (id === 'replica') return 'только чтение'
    return 'фоновые задачи'
  }

  const title = (id: NodeId): string => {
    if (id === 'app' && levels.app > 0) return compact ? `App ×${levels.app + 1}` : `Приложение ×${levels.app + 1}`
    return LABELS[id]
  }

  return (
    <div className="relative mx-auto" style={{ maxWidth: compact ? 380 : undefined }}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block w-full"
        role="img"
        aria-label={`Схема системы: приложение ${loadWord(metrics.appLoad)}, база данных ${loadWord(metrics.dbLoad)}`}
      >
        {links
          .filter(([, to]) => has[to])
          .map(([from, to]) => (
            <line
              key={`${from}-${to}`}
              x1={at[from].x}
              y1={at[from].y}
              x2={at[to].x}
              y2={at[to].y}
              className="stroke-line-2"
              strokeWidth={1.5}
            />
          ))}
      </svg>
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />
      <svg viewBox={`0 0 ${width} ${height}`} className="absolute inset-0 block w-full" aria-hidden>
        {(Object.keys(at) as NodeId[])
          .filter((id) => has[id])
          .map((id) => {
            const { x, y } = at[id]
            const load = loads[id]
            const left = x - node.w / 2
            const top = y - node.h / 2
            const barWidth = node.w - 24
            return (
              <g key={id}>
                <rect
                  x={left}
                  y={top}
                  width={node.w}
                  height={node.h}
                  rx={10}
                  className="fill-surface-2"
                  stroke={load === undefined ? 'rgb(var(--t-line-2))' : loadColor(load)}
                  strokeWidth={load !== undefined && load >= 0.95 ? 2.5 : 1.25}
                />
                <text x={x} y={top + 25} textAnchor="middle" className="fill-fg text-[13px] font-medium">
                  {title(id)}
                </text>
                <text x={x} y={top + 42} textAnchor="middle" className="fill-fg-muted text-[11.5px]">
                  {subtitle(id)}
                </text>
                {load !== undefined && (
                  <>
                    <rect x={left + 12} y={top + node.h - 13} width={barWidth} height={4} rx={2} className="fill-line-2" />
                    <rect
                      x={left + 12}
                      y={top + node.h - 13}
                      width={barWidth * Math.min(1, load)}
                      height={4}
                      rx={2}
                      fill={loadColor(load)}
                    />
                  </>
                )}
              </g>
            )
          })}
      </svg>
    </div>
  )
}

export default function SystemMap(props: SystemMapProps) {
  return (
    <>
      <div className="hidden sm:block">
        <Diagram {...props} layout={WIDE} />
      </div>
      <div className="sm:hidden">
        <Diagram {...props} layout={NARROW} />
      </div>
    </>
  )
}
