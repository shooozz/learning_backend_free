/** Хеш строки (FNV-1a) — превращает id упражнения в зерно генератора */
export function hashString(text: string): number {
  let hash = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

/** Один шаг mulberry32: возвращает случайное число [0, 1) и следующее зерно */
export function nextRandom(seed: number): [value: number, nextSeed: number] {
  const next = (seed + 0x6d2b79f5) >>> 0
  let t = next
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next]
}

/**
 * Перестановка индексов 0..length-1, одинаковая для одного и того же ключа.
 *
 * Нужна вариантам ответа: в исходных данных правильный ответ чаще всего стоит
 * вторым, и тест можно было пройти, не читая. Порядок именно стабильный, а не
 * случайный — варианты не прыгают при каждом рендере и повторном визите.
 */
export function stableOrder(length: number, key: string): number[] {
  const order = Array.from({ length }, (_, i) => i)
  let seed = hashString(key)
  for (let i = length - 1; i > 0; i -= 1) {
    const [value, next] = nextRandom(seed)
    seed = next
    const j = Math.floor(value * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  return order
}
