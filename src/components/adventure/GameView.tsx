import { useCallback, useEffect, useRef, useState } from 'react'
import { DoorOpen, Gem, Heart, Volume2, VolumeX, Zap } from 'lucide-react'
import type { Save } from '@/adventure/save'
import { Scene } from '@/adventure/scene'
import { isMuted, playSound, setMuted } from '@/adventure/sound'
import type { Level, TraceEvent } from '@/adventure/types'
import { createWorld, DASH_COOLDOWN, MAX_HEARTS, nearTerminal, PULSE_COOLDOWN, stepWorld, unlock } from '@/adventure/world'
import type { World } from '@/adventure/world'
import Terminal from './Terminal'

interface GameViewProps {
  level: Level
  number: number
  save: Save
  onSave: (update: (save: Save) => Save) => void
  onExit: () => void
  onClear: () => void
}

interface Hud {
  hearts: number
  near: number | null
  dash: number
  pulse: number
}

// Клавиши по физическому положению (event.code): работают и в русской раскладке
const MOVES: Record<string, [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
}
const DASH_KEYS = ['Space', 'ShiftLeft', 'ShiftRight']

export default function GameView({ level, number, save, onSave, onExit, onClear }: GameViewProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<Scene | null>(null)
  const worldRef = useRef<World | null>(null)
  const keys = useRef(new Set<string>())
  const stick = useRef({ x: 0, y: 0 })
  const actions = useRef({ dash: false, pulse: false })
  const [hud, setHud] = useState<Hud>({ hearts: MAX_HEARTS, near: null, dash: 0, pulse: 0 })
  const [terminal, setTerminal] = useState<number | null>(null)
  const [message, setMessage] = useState<string | null>(level.story)
  const [broken, setBroken] = useState(false)
  const [muted, setMutedState] = useState(isMuted)
  const [knob, setKnob] = useState({ x: 0, y: 0 })

  const balance = save.crystals.length - save.spent

  // Цикл кадров живёт дольше рендеров, поэтому свежие значения берёт отсюда
  const live = useRef({ terminal, onSave, onClear, save })
  useEffect(() => {
    live.current = { terminal, onSave, onClear, save }
  })

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const { save: start } = live.current
    const solved = level.puzzles.filter((p) => start.solved.includes(p.id))
    const taken = new Set(
      start.crystals.filter((c) => c.startsWith(`${level.id}:`)).map((c) => c.slice(level.id.length + 1)),
    )
    const world = createWorld(level, solved.flatMap((p) => p.opens), taken, new Set(solved.flatMap((p) => p.kills ?? [])))
    let scene: Scene
    try {
      scene = new Scene(host, level, world)
    } catch {
      // Нет WebGL: сообщаем вместо пустого экрана
      queueMicrotask(() => setBroken(true))
      return
    }
    worldRef.current = world
    sceneRef.current = scene
    level.puzzles.forEach((p, i) => {
      if (solved.includes(p)) void scene.open(p.opens, i + 1, true)
    })
    scene.resetProps(level.puzzles.flatMap((p) => p.props))

    let frame = 0
    let last = performance.now()
    let finished = false
    let shown = ''
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop)
      // Предел нужен после сна вкладки; до него мир идёт в реальном времени
      const dt = Math.min(0.25, Math.max(0, (now - last) / 1000))
      last = now
      if (live.current.terminal === null && !finished) {
        let { x, y } = stick.current
        for (const code of keys.current) {
          x += MOVES[code]?.[0] ?? 0
          y += MOVES[code]?.[1] ?? 0
        }
        // Мелкие шаги: рывок не должен проскакивать сквозь стены при просадке кадров
        const slices = Math.ceil(dt / 0.017)
        for (let i = 0; i < slices; i += 1) {
          const input = { x, y, dash: i === 0 && actions.current.dash, pulse: i === 0 && actions.current.pulse }
          for (const event of stepWorld(world, input, dt / slices)) {
            if (event === 'exit') {
              if (finished) continue
              finished = true
              playSound('success')
              live.current.onClear()
              continue
            }
            scene.react(event, world)
            if (event === 'crystal') {
              const key = `${level.id}:${Math.round(world.player.x)},${Math.round(world.player.y)}`
              live.current.onSave((s) => ({ ...s, crystals: [...new Set([...s.crystals, key])] }))
            }
          }
        }
        actions.current = { dash: false, pulse: false }
      }
      scene.frame(world, dt)

      const p = world.player
      const next: Hud = {
        hearts: p.hearts,
        near: nearTerminal(world),
        dash: Math.ceil((p.dashCooldown / DASH_COOLDOWN) * 10) / 10,
        pulse: Math.ceil((p.pulseCooldown / PULSE_COOLDOWN) * 20) / 20,
      }
      const signature = Object.values(next).join()
      if (signature !== shown) {
        shown = signature
        setHud(next)
      }
    }
    frame = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(frame)
      scene.dispose()
      sceneRef.current = null
      worldRef.current = null
    }
  }, [level])

  const openTerminal = useCallback(() => {
    const world = worldRef.current
    const near = world && nearTerminal(world)
    if (!near) return
    keys.current.clear()
    stick.current = { x: 0, y: 0 }
    setKnob({ x: 0, y: 0 })
    setMessage(null)
    setTerminal(near)
    if (sceneRef.current) sceneRef.current.focus = level.puzzles[near - 1].focus
  }, [level])

  const closeTerminal = useCallback(() => {
    setTerminal(null)
    if (sceneRef.current) sceneRef.current.focus = null
  }, [])

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (live.current.terminal !== null) {
        if (e.code === 'Escape') closeTerminal()
        return
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.code in MOVES) keys.current.add(e.code)
      else if (DASH_KEYS.includes(e.code)) {
        if (!e.repeat) actions.current.dash = true
      } else if (e.code === 'KeyQ') {
        if (!e.repeat) actions.current.pulse = true
      } else if (e.code === 'KeyE') openTerminal()
      else return
      e.preventDefault() // стрелки и пробел не должны прокручивать страницу
    }
    const up = (e: KeyboardEvent) => keys.current.delete(e.code)
    const release = () => keys.current.clear()
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', release)
    }
  }, [openTerminal, closeTerminal])

  const puzzle = terminal === null ? null : level.puzzles[terminal - 1]
  const goal = level.puzzles.find((p) => !save.solved.includes(p.id))

  const play = async (trace: TraceEvent[]) => {
    const scene = sceneRef.current
    if (!scene || !puzzle) return
    scene.resetProps(level.puzzles.flatMap((p) => p.props))
    await scene.play(trace)
  }

  const solve = () => {
    const world = worldRef.current
    if (!puzzle || !world || terminal === null) return
    playSound('success')
    unlock(world, puzzle.opens, puzzle.kills)
    void sceneRef.current?.open(puzzle.opens, terminal)
    onSave((s) => ({ ...s, solved: [...new Set([...s.solved, puzzle.id])] }))
  }

  const steer = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const half = box.width / 2
    let x = (e.clientX - box.left - half) / half
    let y = (e.clientY - box.top - half) / half
    const length = Math.max(1, Math.hypot(x, y))
    x /= length
    y /= length
    stick.current = { x, y }
    setKnob({ x, y })
  }
  const drop = () => {
    stick.current = { x: 0, y: 0 }
    setKnob({ x: 0, y: 0 })
  }

  if (broken) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center text-white">
        <div>
          <p>Браузер не смог запустить 3D (WebGL выключен или не поддерживается).</p>
          <button type="button" onClick={onExit} className="mt-4 underline">Вернуться</button>
        </div>
      </div>
    )
  }

  const pill = 'pointer-events-auto flex items-center gap-2 rounded bg-black/45 px-3 py-2 text-sm text-white'
  const action = 'relative flex h-16 w-16 select-none items-center justify-center rounded-full border border-white/30 bg-black/45 text-xs text-white active:bg-white/25'

  return (
    <div className={`grid h-full bg-[#070b14] ${puzzle ? 'grid-rows-[34%_minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(420px,44%)] lg:grid-rows-1' : ''}`}>
      <div className="relative min-h-0 min-w-0 overflow-hidden">
        <div ref={hostRef} className="absolute inset-0" />

        <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-2 p-3 sm:p-4">
          <div className="flex flex-wrap gap-2">
            <div className={pill} aria-label={`Жизни: ${hud.hearts} из ${MAX_HEARTS}`}>
              {Array.from({ length: MAX_HEARTS }, (_, i) => (
                <Heart key={i} size={18} className={i < hud.hearts ? 'fill-[#f87171] text-[#f87171]' : 'text-white/30'} />
              ))}
            </div>
            <div className={`${pill} tabular-nums`} aria-label={`Кристаллы: ${balance}`}>
              <Gem size={16} className="text-[#67e8f9]" /> {balance}
            </div>
            {!puzzle && (
              <div className={`${pill} hidden sm:flex`}>
                {goal ? `Цель: терминал «${goal.title}»` : 'Цель: портал'}
              </div>
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className={pill}
              aria-label={muted ? 'Включить звук' : 'Выключить звук'}
              onClick={() => {
                setMuted(!muted)
                setMutedState(!muted)
              }}
            >
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            <button type="button" className={pill} onClick={onExit}>
              <DoorOpen size={16} /> <span className="hidden sm:inline">К секторам</span>
            </button>
          </div>
        </div>

        {!puzzle && message && (
          <div className="absolute inset-x-3 bottom-40 mx-auto max-w-xl rounded-lg bg-black/75 p-5 text-white sm:bottom-24">
            <h2 className="font-display text-lg font-medium">Сектор {number}. {level.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-white/85">{message}</p>
            <button
              type="button"
              onClick={() => setMessage(null)}
              className="mt-4 rounded bg-white px-4 py-2 text-sm font-medium text-black hover:bg-white/85"
            >
              Поехали
            </button>
          </div>
        )}

        {!puzzle && !message && hud.near && (
          <button
            type="button"
            onClick={openTerminal}
            className="absolute bottom-40 left-1/2 -translate-x-1/2 rounded bg-[#fbbf24] px-5 py-3 text-sm font-medium text-black hover:bg-[#fcd34d] sm:bottom-24"
          >
            <kbd className="mr-2 hidden rounded bg-black/15 px-1.5 py-0.5 font-mono sm:inline">E</kbd>
            Открыть терминал
          </button>
        )}

        {!puzzle && (
          <>
            <p className="pointer-events-none absolute bottom-4 left-4 hidden rounded bg-black/45 px-3 py-2 text-[13px] text-white/80 md:block">
              WASD или стрелки — идти, пробел — рывок, Q — импульс, E — терминал
            </p>
            <div className="absolute bottom-4 right-4 flex gap-3">
              <button type="button" className={action} onClick={() => { actions.current.pulse = true }} aria-label="Импульс: оглушить врагов рядом">
                <span className="absolute inset-0 origin-bottom rounded-full bg-white/15" style={{ transform: `scaleY(${hud.pulse})` }} />
                <Zap size={22} />
              </button>
              <button type="button" className={action} onClick={() => { actions.current.dash = true }}>
                <span className="absolute inset-0 origin-bottom rounded-full bg-white/15" style={{ transform: `scaleY(${hud.dash})` }} />
                Рывок
              </button>
            </div>
            <div
              className="absolute bottom-4 left-4 h-32 w-32 touch-none rounded-full border border-white/25 bg-black/35 md:hidden"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                steer(e)
              }}
              onPointerMove={(e) => { if (e.buttons) steer(e) }}
              onPointerUp={drop}
              onPointerCancel={drop}
              aria-hidden
            >
              <div
                className="absolute left-1/2 top-1/2 -ml-6 -mt-6 h-12 w-12 rounded-full bg-white/60"
                style={{ transform: `translate(${knob.x * 40}px, ${knob.y * 40}px)` }}
              />
            </div>
          </>
        )}
      </div>

      {puzzle && (
        <Terminal
          key={puzzle.id}
          puzzle={puzzle}
          draft={save.drafts[puzzle.id]}
          hintsOpen={save.hints[puzzle.id] ?? 0}
          crystals={balance}
          solved={save.solved.includes(puzzle.id)}
          onDraft={(code) => onSave((s) => ({ ...s, drafts: { ...s.drafts, [puzzle.id]: code } }))}
          onHint={(cost) =>
            onSave((s) => ({
              ...s,
              spent: s.spent + cost,
              hints: { ...s.hints, [puzzle.id]: (s.hints[puzzle.id] ?? 0) + 1 },
            }))
          }
          onPlay={play}
          onSolved={solve}
          onFail={() => playSound('fail')}
          onClose={closeTerminal}
        />
      )}
    </div>
  )
}
