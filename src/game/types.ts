export type UpgradeId =
  | 'monitoring'
  | 'index'
  | 'celery'
  | 'nginx'
  | 'app'
  | 'redis'
  | 'limiter'
  | 'ci'
  | 'db'
  | 'replica'

export interface Upgrade {
  id: UpgradeId
  title: string
  /** Что даёт — языком игрока */
  description: string
  /** Чему учит: почему это работает в настоящих системах */
  why: string
  /** Цена каждого следующего уровня */
  costs: number[]
  /** Расход за смену на один купленный уровень */
  upkeep: number
  requires?: UpgradeId
  /** Урок курса, где тема разобрана подробно: courseSlug/lessonSlug */
  lesson: string
}

/** Как открытый инцидент портит систему, пока его не починили */
export interface IncidentEffect {
  /** Мусорный трафик (боты), запросов в секунду — долей от пользовательского */
  botShare?: number
  appCostMul?: number
  appCapMul?: number
  dbCostMul?: number
  dbCapMul?: number
  cacheOff?: boolean
  /** Доля запросов, падающих независимо от нагрузки */
  errorRate?: number
  moneyPerSec?: number
  reputationPerSec?: number
}

export interface Clue {
  /** Подпись кнопки: куда смотрим */
  label: string
  /** Вывод «инструмента» — показывается моноширинным шрифтом */
  output: string
}

export interface IncidentOption {
  text: string
  correct?: boolean
  /** Что случилось после выбора — объяснение, а не просто «неверно» */
  feedback: string
}

/** Инцидент-хотфикс: чинится настоящим кодом, который исполняется в браузере */
export interface Hotfix {
  language: 'python' | 'sql'
  task: string
  starterCode: string
  solution: string
  hints: string[]
  /** Для Python: assert'ы, как в код-заданиях уроков */
  tests?: string
  /** Для SQL: схема и данные */
  fixture?: string
}

export interface Incident {
  id: string
  title: string
  /** Сообщение, которое приходит дежурному */
  alert: string
  lesson: string
  /** Раньше этой смены инцидент не появляется */
  minDay: number
  /** Нужна купленная инфраструктура: без Redis не бывает cache stampede */
  needs?: UpgradeId
  /** Приехал с релизом — CI снижает вероятность таких */
  fromDeploy?: boolean
  effect: IncidentEffect
  clues: Clue[]
  options?: IncidentOption[]
  hotfix?: Hotfix
  /** Вывод, который стоит унести с собой */
  principle: string
}
