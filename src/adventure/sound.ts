/** Короткие звуки на Web Audio: без файлов и загрузок */
let context: AudioContext | null = null
let muted = false
try {
  muted = window.localStorage.getItem('roadmap-hero:adventure-muted') === '1'
} catch {
  // хранилище недоступно — звук просто включён
}

export const isMuted = (): boolean => muted

export function setMuted(value: boolean): void {
  muted = value
  try {
    window.localStorage.setItem('roadmap-hero:adventure-muted', value ? '1' : '0')
  } catch {
    // не сохранится — не страшно
  }
}

const SOUNDS: Record<string, [freq: number, to: number, seconds: number, type: OscillatorType, delay?: number][]> = {
  crystal: [[880, 1320, 0.12, 'sine'], [1320, 1760, 0.14, 'sine', 0.07]],
  hurt: [[220, 70, 0.28, 'sawtooth']],
  fall: [[420, 60, 0.6, 'triangle']],
  dash: [[180, 520, 0.14, 'triangle']],
  pulse: [[90, 700, 0.3, 'sine']],
  move: [[440, 470, 0.05, 'square']],
  beam: [[1400, 300, 0.12, 'sawtooth']],
  bump: [[130, 60, 0.18, 'square']],
  success: [[523, 523, 0.12, 'triangle'], [659, 659, 0.12, 'triangle', 0.11], [784, 784, 0.26, 'triangle', 0.22]],
  fail: [[240, 160, 0.3, 'triangle']],
}

export function playSound(name: string): void {
  const notes = SOUNDS[name]
  if (muted || !notes) return
  try {
    context ??= new AudioContext()
    for (const [freq, to, seconds, type, delay = 0] of notes) {
      const start = context.currentTime + delay
      const osc = context.createOscillator()
      const gain = context.createGain()
      osc.type = type
      osc.frequency.setValueAtTime(freq, start)
      osc.frequency.exponentialRampToValueAtTime(to, start + seconds)
      gain.gain.setValueAtTime(0.05, start)
      gain.gain.exponentialRampToValueAtTime(0.0005, start + seconds)
      osc.connect(gain).connect(context.destination)
      osc.start(start)
      osc.stop(start + seconds)
    }
  } catch {
    // звук — украшение: без него игра работает
  }
}
