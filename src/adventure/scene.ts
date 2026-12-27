import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { playSound } from './sound.ts'
import type { Level, TraceEvent } from './types.ts'
import { findCells, PULSE_RADIUS } from './world.ts'
import type { World, WorldEvent } from './world.ts'

const RED = '#f87171'
const FLOOR_TOP = 0

interface Tween {
  time: number
  duration: number
  update: (t: number) => void
  done: () => void
}

interface Particle {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  life: number
}

const PARTICLES = 260
const ease = (t: number) => 1 - (1 - t) ** 3

/** Плитка с подсвеченной кромкой: рисуем текстуру сами, без загрузки файлов */
function tileTexture(edge: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const c = canvas.getContext('2d')!
  c.fillStyle = '#2b3a5c'
  c.fillRect(0, 0, 128, 128)
  c.fillStyle = '#3b4d76'
  c.fillRect(14, 14, 100, 100)
  c.strokeStyle = edge
  c.globalAlpha = 0.75
  c.lineWidth = 4
  c.strokeRect(3, 3, 122, 122)
  c.globalAlpha = 0.25
  c.lineWidth = 2
  c.beginPath()
  c.moveTo(14, 90)
  c.lineTo(50, 90)
  c.lineTo(64, 76)
  c.lineTo(114, 76)
  c.stroke()
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

const glow = (color: THREE.ColorRepresentation, intensity = 1.1) =>
  new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.4 })
const metal = (color: THREE.ColorRepresentation) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.35 })

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, y = 0, x = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material)
  m.position.set(x, y, z)
  return m
}

/**
 * 3D-представление мира. Правил игры не знает: читает World каждый кадр
 * и проигрывает события, которые породил код игрока.
 */
export class Scene {
  private renderer: THREE.WebGLRenderer
  private composer: EffectComposer | null = null
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(42, 1, 0.1, 160)
  private hero = new THREE.Group()
  private heroBody = new THREE.Group()
  private enemies = new Map<string, THREE.Group>()
  private crystals = new Map<string, THREE.Mesh>()
  private groups = new Map<string, THREE.Mesh[]>()
  private terminals = new Map<number, { screen: THREE.Mesh; light: THREE.PointLight }>()
  private props = new Map<string, THREE.Group>()
  private temporary: THREE.Object3D[] = []
  private portal = new THREE.Group()
  private ring: THREE.Mesh
  private tweens: Tween[] = []
  private particles: Particle[] = []
  private points: THREE.Points
  private pointColor: THREE.PointsMaterial
  private tileMaterial: THREE.MeshStandardMaterial
  private target = new THREE.Vector3()
  private shake = 0
  private clock = 0
  private run = 0
  private slowFrames = 0
  private quality = 0
  private calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  private host: HTMLElement
  private level: Level
  private observer: ResizeObserver
  focus: [number, number] | null = null

  constructor(host: HTMLElement, level: Level, world: World) {
    this.host = host
    this.level = level
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
    this.renderer.domElement.className = 'block h-full w-full'
    host.appendChild(this.renderer.domElement)

    const accent = new THREE.Color(level.color)
    const sky = accent.clone().multiplyScalar(0.07).add(new THREE.Color('#070b14'))
    this.scene.background = sky
    this.scene.fog = new THREE.Fog(sky, 17, 46)
    this.scene.add(new THREE.HemisphereLight('#cfe0ff', accent, 1.5))
    const sun = new THREE.DirectionalLight('#ffffff', 2)
    sun.position.set(-6, 14, 6)
    this.scene.add(sun)

    this.tileMaterial = new THREE.MeshStandardMaterial({ map: tileTexture(level.color), roughness: 0.6 })
    this.buildMap(world)
    this.buildBackdrop(accent)
    this.buildHero(accent)

    this.ring = mesh(
      new THREE.RingGeometry(0.92, 1, 48),
      new THREE.MeshBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0, side: THREE.DoubleSide }),
      0.12,
    )
    this.ring.rotation.x = -Math.PI / 2
    this.scene.add(this.ring)

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PARTICLES * 3).fill(-999), 3))
    this.pointColor = new THREE.PointsMaterial({ color: '#bfe3ff', size: 0.13, transparent: true, opacity: 0.9 })
    this.points = new THREE.Points(geometry, this.pointColor)
    this.points.frustumCulled = false
    this.scene.add(this.points)

    // Свечение дорогое: на телефонах и слабых экранах обходимся без него
    if (window.innerWidth >= 900) {
      this.composer = new EffectComposer(this.renderer)
      this.composer.addPass(new RenderPass(this.scene, this.camera))
      this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(512, 512), 0.42, 0.5, 0.82))
      this.composer.addPass(new OutputPass())
    }

    this.target.set(world.player.x, 0, world.player.y)
    this.resize()
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(host)
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.host
    if (!w || !h) return
    this.renderer.setSize(w, h, false)
    this.composer?.setPixelRatio(this.renderer.getPixelRatio())
    this.composer?.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  // ---------- Построение ----------

  private buildMap(world: World): void {
    const { map } = this.level
    const box = new THREE.BoxGeometry(0.96, 0.34, 0.96)
    const floor = ['.', 'S', 'E', 'c', '#', '1', '2', 'A', 'B'].flatMap((c) => findCells(map, c))
    const tiles = new THREE.InstancedMesh(box, this.tileMaterial, floor.length)
    const matrix = new THREE.Matrix4()
    floor.forEach(([x, y], i) => tiles.setMatrixAt(i, matrix.makeTranslation(x, -0.17, y)))
    tiles.computeBoundingSphere()
    this.scene.add(tiles)

    const track = ['d', 'f'].flatMap((c) => findCells(map, c))
    if (track.length > 0) {
      const rails = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.8, 0.07, 0.8),
        new THREE.MeshStandardMaterial({ color: '#31415f', emissive: this.level.color, emissiveIntensity: 0.12 }),
        track.length,
      )
      track.forEach(([x, y], i) => rails.setMatrixAt(i, matrix.makeTranslation(x, 0.1, y)))
      rails.computeBoundingSphere()
      this.scene.add(rails)
    }

    // Плитки мостов и барьеры: до решения виден лишь контур будущего моста
    for (const char of ['a', 'b', 'A', 'B']) {
      const barrier = char === 'A' || char === 'B'
      const open = world.opened.has(char)
      const list = findCells(map, char).map(([x, y]) => {
        const outline = new THREE.LineSegments(
          new THREE.EdgesGeometry(barrier ? new THREE.BoxGeometry(0.2, 1.6, 0.98) : new THREE.PlaneGeometry(0.8, 0.8)),
          new THREE.LineBasicMaterial({ color: barrier ? RED : this.level.color, transparent: true, opacity: 0.4 }),
        )
        const tile = barrier
          ? mesh(
              new THREE.BoxGeometry(0.12, 1.6, 0.96),
              new THREE.MeshStandardMaterial({ color: RED, emissive: RED, emissiveIntensity: 0.9, transparent: true, opacity: 0.5 }),
              0.8, x, y,
            )
          : mesh(box, this.tileMaterial, -0.17, x, y)
        tile.visible = barrier ? !open : open
        if (!barrier) {
          outline.position.set(x, -0.05, y)
          outline.rotation.x = -Math.PI / 2
          this.scene.add(outline)
        }
        this.scene.add(tile)
        return tile
      })
      this.groups.set(char, list)
    }

    for (const [x, y] of findCells(map, '#')) {
      const h = 1.1 + ((x * 7 + y * 3) % 4) * 0.22
      this.scene.add(mesh(new THREE.BoxGeometry(0.8, h, 0.8), metal('#2c3a57'), h / 2, x, y))
      this.scene.add(mesh(new THREE.BoxGeometry(0.84, 0.05, 0.84), glow(this.level.color, 0.9), h * 0.7, x, y))
    }

    for (const n of [1, 2]) {
      const [x, y] = findCells(map, String(n))[0]
      const group = new THREE.Group()
      group.position.set(x, 0, y)
      group.add(mesh(new THREE.BoxGeometry(0.8, 0.75, 0.5), metal('#3a4a6b'), 0.37))
      const screen = mesh(new THREE.BoxGeometry(0.86, 0.56, 0.06), glow('#fbbf24', 0.45), 1.08)
      screen.rotation.x = -0.25
      group.add(screen)
      const light = new THREE.PointLight('#fbbf24', 2.2, 4)
      light.position.set(0, 1.3, 0.8)
      group.add(light)
      this.scene.add(group)
      this.terminals.set(n, { screen, light })
    }

    for (const key of world.crystals) {
      const [x, y] = key.split(',').map(Number)
      const crystal = mesh(new THREE.OctahedronGeometry(0.24), glow('#67e8f9', 0.8), 0.55, x, y)
      crystal.scale.y = 1.4
      this.crystals.set(key, crystal)
      this.scene.add(crystal)
    }

    for (const enemy of world.enemies) {
      const group = new THREE.Group()
      const body = mesh(
        new THREE.IcosahedronGeometry(0.3),
        new THREE.MeshStandardMaterial({ color: '#7f1d1d', emissive: '#ef4444', emissiveIntensity: 0.6, flatShading: true }),
        0.5,
      )
      group.add(body)
      for (let i = 0; i < 6; i += 1) {
        const spike = mesh(new THREE.ConeGeometry(0.07, 0.3, 5), glow(RED, 0.8))
        spike.position.setFromSphericalCoords(0.38, Math.PI / 2, (i * Math.PI) / 3)
        spike.lookAt(spike.position.clone().multiplyScalar(2))
        spike.rotateX(Math.PI / 2)
        body.add(spike)
      }
      this.enemies.set(enemy.id, group)
      this.scene.add(group)
    }

    const [ex, ey] = findCells(map, 'E')[0]
    this.portal.position.set(ex, 1, ey)
    this.portal.add(mesh(new THREE.TorusGeometry(0.72, 0.07, 10, 40), glow(this.level.color, 1.3)))
    this.portal.add(
      mesh(
        new THREE.CircleGeometry(0.68, 40),
        new THREE.MeshBasicMaterial({ color: this.level.color, transparent: true, opacity: 0.28, side: THREE.DoubleSide }),
      ),
    )
    this.scene.add(this.portal)
  }

  /** Стойки мёртвого дата-центра в глубине: дают высоту и параллакс */
  private buildBackdrop(accent: THREE.Color): void {
    const count = 150
    const racks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), metal('#1a2438'), count)
    const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: accent }), count)
    const matrix = new THREE.Matrix4()
    const width = Math.max(...this.level.map.map((r) => r.length))
    let s = 7
    const random = () => (s = (s * 16807) % 2147483647) / 2147483647
    for (let i = 0; i < count; i += 1) {
      const x = random() * (width + 40) - 20
      const z = random() * (this.level.map.length + 30) - 18
      const h = 4 + random() * 9
      const top = -5 - random() * 7
      matrix.makeScale(1.6 + random(), h, 1.6 + random()).setPosition(x, top - h / 2, z)
      racks.setMatrixAt(i, matrix)
      matrix.makeScale(0.5, 0.06, 0.5).setPosition(x, top + 0.04, z)
      lamps.setMatrixAt(i, matrix)
    }
    this.scene.add(racks, lamps)
  }

  private buildHero(accent: THREE.Color): void {
    const white = metal('#e8eefc')
    this.heroBody.add(mesh(new THREE.CapsuleGeometry(0.24, 0.2, 6, 16), white, 0.42))
    const head = mesh(new THREE.SphereGeometry(0.25, 20, 16), white, 0.86)
    head.scale.set(1.1, 0.85, 1)
    this.heroBody.add(head)
    const visor = mesh(new THREE.BoxGeometry(0.36, 0.15, 0.12), glow('#0ea5e9', 1.2), 0.87, 0, 0.19)
    this.heroBody.add(visor)
    this.heroBody.add(mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.22), white, 1.15))
    this.heroBody.add(mesh(new THREE.SphereGeometry(0.05), glow(accent, 1.6), 1.28))
    this.heroBody.add(mesh(new THREE.BoxGeometry(0.3, 0.3, 0.14), metal('#5b6b8f'), 0.5, 0, -0.26))
    this.hero.add(this.heroBody)
    const shadow = mesh(
      new THREE.CircleGeometry(0.3, 24),
      new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.4 }),
      0.015,
    )
    shadow.rotation.x = -Math.PI / 2
    this.hero.add(shadow)
    this.scene.add(this.hero)
  }

  private makeProp(kind: string): THREE.Group {
    const g = new THREE.Group()
    switch (kind) {
      case 'drone':
        g.add(mesh(new THREE.BoxGeometry(0.42, 0.16, 0.34), metal('#f1f5f9'), 0.5))
        g.add(mesh(new THREE.BoxGeometry(0.1, 0.1, 0.22), glow('#fbbf24', 1.4), 0.5, 0.24))
        for (const [x, z] of [[0.24, 0.24], [0.24, -0.24], [-0.24, 0.24], [-0.24, -0.24]]) {
          g.add(mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.03, 14), glow(this.level.color, 0.7), 0.6, x, z))
        }
        break
      case 'packet':
        g.add(mesh(new THREE.BoxGeometry(0.46, 0.46, 0.46), glow('#94a3b8', 0.6), 0.42))
        break
      case 'button':
        g.add(mesh(new THREE.CylinderGeometry(0.36, 0.4, 0.12, 24), metal('#475569'), 0.18))
        g.add(mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.12, 24), glow('#fbbf24', 1), 0.28))
        break
      case 'pillar':
        g.add(mesh(new THREE.BoxGeometry(0.56, 1, 0.56), glow('#64748b', 0.4), 0.5))
        break
      case 'lift':
        g.add(mesh(new THREE.BoxGeometry(1.6, 0.2, 1.2), metal('#64748b'), 0.1))
        g.add(mesh(new THREE.BoxGeometry(1.64, 0.05, 1.24), glow(this.level.color, 1), 0.12))
        break
      case 'turret': {
        g.add(mesh(new THREE.CylinderGeometry(0.4, 0.5, 0.4, 8), metal('#475569'), 0.2))
        g.add(mesh(new THREE.SphereGeometry(0.3, 16, 12), metal('#94a3b8'), 0.6))
        const barrel = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.7, 10), glow('#4ade80', 0.8), 0.65, 0, 0.35)
        barrel.rotation.x = Math.PI / 2
        g.add(barrel)
        break
      }
      case 'dome':
        g.add(
          mesh(
            new THREE.SphereGeometry(0.9, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
            new THREE.MeshStandardMaterial({
              color: '#38bdf8', emissive: '#38bdf8', emissiveIntensity: 0.5,
              transparent: true, opacity: 0.35, side: THREE.DoubleSide,
            }),
          ),
        )
        break
      case 'foe':
        g.add(
          mesh(
            new THREE.OctahedronGeometry(0.34),
            new THREE.MeshStandardMaterial({ color: RED, emissive: RED, emissiveIntensity: 0.8, flatShading: true }),
            0.6,
          ),
        )
        break
      case 'boss':
        g.add(
          mesh(
            new THREE.IcosahedronGeometry(1.5),
            new THREE.MeshStandardMaterial({ color: '#111', emissive: '#7f1d1d', emissiveIntensity: 0.5, flatShading: true }),
            1.8,
          ),
        )
        g.add(mesh(new THREE.TorusGeometry(2.1, 0.06, 8, 48), glow('#ef4444', 1.5), 1.8))
        g.add(mesh(new THREE.SphereGeometry(0.45, 20, 16), glow('#ef4444', 1.8), 1.8, 0, 1.2))
        break
    }
    g.userData.kind = kind
    return g
  }

  // ---------- События мира ----------

  private tween(duration: number, update: (t: number) => void): Promise<void> {
    return new Promise((done) => this.tweens.push({ time: 0, duration, update, done }))
  }

  private burst(x: number, y: number, z: number, count: number, power = 2.6): void {
    if (this.calm) return
    for (let i = 0; i < count; i += 1) {
      const a = Math.random() * Math.PI * 2
      const v = power * (0.4 + Math.random())
      this.particles.push({ x, y, z, vx: Math.cos(a) * v, vy: 1 + Math.random() * 3, vz: Math.sin(a) * v, life: 0.7 })
    }
    this.particles.splice(0, Math.max(0, this.particles.length - PARTICLES))
  }

  private paint(object: THREE.Object3D, color: string): void {
    object.traverse((o) => {
      const material = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined
      if (material?.emissive && material.emissiveIntensity > 0 && material.emissive.getHex() !== 0) {
        material.color.set(color)
        material.emissive.set(color)
      }
    })
  }

  private async beam(x1: number, z1: number, x2: number, z2: number, color: string): Promise<void> {
    playSound('beam')
    const from = new THREE.Vector3(x1, 0.7, z1)
    const to = new THREE.Vector3(x2, 0.6, z2)
    const line = mesh(
      new THREE.CylinderGeometry(0.045, 0.045, from.distanceTo(to), 8),
      new THREE.MeshBasicMaterial({ color, transparent: true }),
    )
    line.position.copy(from).lerp(to, 0.5)
    line.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize())
    this.scene.add(line)
    this.burst(x2, 0.6, z2, 8, 1.6)
    await this.tween(0.22, (t) => { (line.material as THREE.MeshBasicMaterial).opacity = 1 - t })
    this.discard(line)
  }

  private async apply(event: TraceEvent, instant: boolean): Promise<void> {
    const [kind, ...args] = event
    const id = String(args[0])
    const prop = this.props.get(id)
    const n = (i: number) => Number(args[i])
    const time = instant ? 0 : 1

    switch (kind) {
      case 'spawn': {
        if (prop) this.discard(prop)
        const next = this.makeProp(String(args[1]))
        next.position.set(n(2), FLOOR_TOP, n(3))
        this.props.set(id, next)
        this.scene.add(next)
        return
      }
      case 'move': {
        if (!prop) return
        const from = prop.position.clone()
        const to = new THREE.Vector3(n(1), 0, n(2))
        if (prop.userData.kind === 'drone') playSound('move')
        const seconds = Math.min(0.6, 0.1 + from.distanceTo(to) * 0.09)
        await this.tween(seconds * time, (t) => prop.position.lerpVectors(from, to, t))
        return
      }
      case 'turn': {
        if (!prop) return
        const from = prop.rotation.y
        const delta = Math.atan2(Math.sin(-n(1) * (Math.PI / 2) - from), Math.cos(-n(1) * (Math.PI / 2) - from))
        await this.tween(0.12 * time, (t) => { prop.rotation.y = from + delta * t })
        return
      }
      case 'height': {
        if (!prop) return
        const from = prop.scale.y
        const to = Math.max(0.05, n(1))
        await this.tween(0.2 * time, (t) => { prop.scale.y = from + (to - from) * ease(t) })
        return
      }
      case 'color':
        if (prop) this.paint(prop, String(args[1]))
        return
      case 'remove':
        if (!prop) return
        this.burst(prop.position.x, 0.6, prop.position.z, prop.userData.kind === 'boss' ? 120 : 14, prop.userData.kind === 'boss' ? 7 : 2.6)
        if (prop.userData.kind === 'boss') this.shake = 0.6
        this.discard(prop)
        this.props.delete(id)
        await this.tween(0.08 * time, () => {})
        return
      case 'beam':
        await this.beam(n(0), n(1), n(2), n(3), String(args[4]))
        return
      case 'zap': {
        const enemy = this.enemies.get(id)
        if (enemy) await this.beam(this.level.puzzles[1].focus[0], -1, enemy.position.x, enemy.position.z, '#a78bfa')
        return
      }
      case 'tile': {
        const tile = mesh(new THREE.BoxGeometry(0.96, 0.34, 0.96), this.tileMaterial, -3, n(0), n(1))
        this.scene.add(tile)
        this.temporary.push(tile)
        playSound('move')
        await this.tween(0.1 * time, (t) => { tile.position.y = -3 + 2.83 * ease(t) })
        return
      }
      case 'bump': {
        playSound('bump')
        this.shake = 0.18
        if (!prop) return
        const x = prop.position.x
        await this.tween(0.25 * time, (t) => { prop.position.x = x + Math.sin(t * 30) * 0.12 * (1 - t) })
        return
      }
      case 'wait':
        await this.tween(n(0) * time, () => {})
    }
  }

  /** Возвращает декорации к исходному виду — перед каждым запуском кода */
  resetProps(events: TraceEvent[]): void {
    this.run += 1
    this.tweens.forEach((t) => t.done())
    this.tweens = []
    for (const prop of this.props.values()) this.discard(prop)
    this.props.clear()
    this.clearTemporary()
    for (const event of events) void this.apply(event, true)
  }

  private clearTemporary(): void {
    for (const object of this.temporary) this.discard(object, false)
    this.temporary = []
  }

  /** Проигрывает события по порядку; новый запуск обрывает предыдущий */
  async play(events: TraceEvent[]): Promise<void> {
    this.run += 1
    const run = this.run
    for (const event of events) {
      if (run !== this.run) return
      await this.apply(event, false)
    }
  }

  /** Решение принято: мост встаёт на место, барьер гаснет */
  async open(chars: string[], puzzle: number, instant = false): Promise<void> {
    const terminal = this.terminals.get(puzzle)
    if (terminal) {
      this.paint(terminal.screen, '#4ade80')
      terminal.light.color.set('#4ade80')
    }
    this.clearTemporary()
    for (const char of chars) {
      const barrier = char === 'A' || char === 'B'
      const tiles = this.groups.get(char) ?? []
      if (instant || !barrier) tiles.forEach((tile) => { tile.visible = !barrier })
      if (instant) continue
      if (barrier) {
        await this.tween(0.5, (t) => tiles.forEach((tile) => { tile.scale.y = Math.max(0.01, 1 - t) }))
        tiles.forEach((tile) => { tile.visible = false })
      } else {
        await this.tween(0.9, (t) =>
          tiles.forEach((tile, i) => {
            const k = Math.min(1, Math.max(0, t * 2 - i / tiles.length))
            tile.position.y = -4 + 3.83 * ease(k)
          }),
        )
      }
    }
  }

  react(event: WorldEvent, world: World): void {
    const { x, y } = world.player
    playSound(event)
    if (event === 'crystal') this.burst(x, 0.6, y, 16)
    if (event === 'hurt') {
      this.shake = 0.35
      this.burst(x, 0.6, y, 14)
    }
    if (event === 'dash') this.burst(x, 0.3, y, 8, 1.2)
    if (event === 'pulse') {
      this.ring.position.set(x, 0.12, y)
      const material = this.ring.material as THREE.MeshBasicMaterial
      void this.tween(0.45, (t) => {
        this.ring.scale.setScalar(0.3 + PULSE_RADIUS * ease(t))
        material.opacity = 0.9 * (1 - t)
      })
    }
  }

  // ---------- Кадр ----------

  /**
   * Слабая видеокарта: ступенчато жертвуем красотой ради плавности.
   * Реагируем на устойчивое торможение, а не на одиночный рывок.
   * Кадры реже 5 в секунду — это браузер придержал неактивное окно, а не
   * слабая видеокарта: их не считаем
   */
  private adapt(dt: number): void {
    if (dt > 0.2) return
    this.slowFrames = dt > 0.036 ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 2)
    if (this.slowFrames < 12 || this.quality >= 3) return
    this.slowFrames = 0
    this.quality += 1
    if (this.quality === 1 && this.composer) {
      this.composer.dispose()
      this.composer = null
    } else {
      this.renderer.setPixelRatio(this.quality === 3 ? 0.5 : Math.min(1, this.renderer.getPixelRatio() * 0.7))
    }
    this.resize()
  }

  frame(world: World, dt: number): void {
    this.adapt(dt)
    this.clock += dt
    const p = world.player
    this.tweens = this.tweens.filter((t) => {
      t.time += dt
      const k = t.duration <= 0 ? 1 : Math.min(1, t.time / t.duration)
      t.update(k)
      if (k >= 1) t.done()
      return k < 1
    })

    const bob = p.moving ? Math.abs(Math.sin(this.clock * 11)) * 0.09 : Math.sin(this.clock * 2.4) * 0.03
    this.hero.position.set(p.x, p.falling > 0 ? -((0.7 - p.falling) ** 2) * 14 : 0, p.y)
    this.heroBody.position.y = 0.05 + bob
    const turn = Math.atan2(Math.sin(p.angle - this.hero.rotation.y), Math.cos(p.angle - this.hero.rotation.y))
    this.hero.rotation.y += turn * Math.min(1, dt * 14)
    this.heroBody.rotation.x = p.dash > 0 ? 0.5 : p.moving ? 0.14 : 0
    this.hero.visible = p.safe <= 0 || Math.floor(this.clock * 12) % 2 === 0 || this.calm

    for (const enemy of world.enemies) {
      const g = this.enemies.get(enemy.id)
      if (!g) continue
      if (!enemy.alive && g.visible) this.burst(g.position.x, 0.5, g.position.z, 20)
      g.visible = enemy.alive
      g.position.set(enemy.x, Math.sin(this.clock * 3 + enemy.x) * 0.08, enemy.y)
      g.children[0].rotation.y += dt * (enemy.stunned > 0 ? 0.3 : 3)
      const material = (g.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial
      material.emissive.set(enemy.stunned > 0 ? '#334155' : '#ef4444')
    }

    for (const [key, crystal] of this.crystals) {
      crystal.visible = world.crystals.has(key)
      crystal.rotation.y += dt * 1.8
      crystal.position.y = 0.55 + Math.sin(this.clock * 2.2 + crystal.position.x) * 0.08
    }
    this.portal.rotation.y = Math.sin(this.clock * 0.6) * 0.35
    for (const prop of this.props.values()) {
      if (prop.userData.kind === 'boss') {
        prop.children[0].rotation.y += dt * 0.5
        prop.children[1].rotation.x += dt * 0.8
      }
    }

    const position = this.points.geometry.getAttribute('position') as THREE.BufferAttribute
    this.particles = this.particles.filter((q) => {
      q.life -= dt
      q.vy -= 9 * dt
      q.x += q.vx * dt
      q.y += q.vy * dt
      q.z += q.vz * dt
      return q.life > 0
    })
    for (let i = 0; i < PARTICLES; i += 1) {
      const q = this.particles[i]
      if (q) position.setXYZ(i, q.x, q.y, q.z)
      else position.setY(i, -999)
    }
    position.needsUpdate = true

    // Камера: за героем либо над местом, которым управляет код. На узком
    // экране отъезжаем, чтобы по ширине помещалось столько же
    const goal = this.focus ? { x: this.focus[0], z: this.focus[1] } : { x: p.x + Math.sin(p.angle) * 0.8, z: p.y }
    const k = 1 - Math.exp(-dt * 4)
    this.target.x += (goal.x - this.target.x) * k
    this.target.z += (goal.z - this.target.z) * k
    this.shake = Math.max(0, this.shake - dt)
    const jitter = this.calm ? 0 : this.shake * 0.5
    const zoom = (this.focus ? 1.2 : 1) * Math.min(1.8, Math.max(1, 1.25 / this.camera.aspect))
    this.camera.position.set(
      this.target.x + (Math.random() - 0.5) * jitter,
      10.2 * zoom + (Math.random() - 0.5) * jitter,
      this.target.z + 8.8 * zoom,
    )
    this.camera.lookAt(this.target.x, 0, this.target.z)
    if (this.composer) this.composer.render()
    else this.renderer.render(this.scene, this.camera)
  }

  private discard(object: THREE.Object3D, materials = true): void {
    this.scene.remove(object)
    object.traverse((o) => {
      const m = o as THREE.Mesh
      m.geometry?.dispose()
      if (materials) ([] as THREE.Material[]).concat(m.material ?? []).forEach((x) => x.dispose())
    })
  }

  dispose(): void {
    this.run += 1
    this.observer.disconnect()
    this.tweens.forEach((t) => t.done())
    this.tweens = []
    this.tileMaterial.map?.dispose()
    this.discard(this.scene)
    this.composer?.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
  }
}
