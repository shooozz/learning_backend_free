import type { Level, TraceEvent } from './types.ts'
import { findCells } from './world.ts'
import { BASE, droneSetup } from './python-world.ts'

/**
 * Уровни приключения. После любых правок: npm run validate:adventure —
 * проверит, что уровень проходим, терминалы нельзя обойти, а решения верны.
 */

const spawn = (id: string, kind: string, [x, y]: [number, number]): TraceEvent => ['spawn', id, kind, x, y]

// ---------- Сектор 1 ----------

const map1 = [
  '                   ddddddd',
  '                   d     d',
  '   1              2d     d    .c.',
  '  .....      c......      .......',
  '  .S...aaaaaa.......bbbbbb...#...',
  '  .....      .....c.      .....E.',
  '',
  '    c           c',
]

const sector1: Level = {
  id: 'boot',
  title: 'Пробуждение',
  topic: 'Переменные и циклы',
  story:
    'Узел-7, крупнейший дата-центр планеты, молчит 212 дней. Программа по имени NULL стёрла его память. Вы — БИТ, ремонтный робот, который был выключен и потому уцелел. С вами говорит Пинг, последняя рабочая система связи.',
  color: '#3d8bff',
  map: map1,
  enemies: [{ id: 'g1', path: [[27, 3], [27, 5], [30, 5], [30, 3]], speed: 1.5 }],
  puzzles: [
    {
      id: 'bridge',
      title: 'Выдвижной мост',
      intro: 'Мост цел, но забыл свою длину. Датчик показывает ширину пропасти — дальше дело за арифметикой.',
      task: 'Выдвиньте мост ровно на ширину пропасти. Датчик отвечает **в метрах**, а одна секция моста — **2 метра**.',
      api: [
        ['sensor.distance()', 'ширина пропасти в метрах'],
        ['bridge.extend(n)', 'выдвинуть n секций, n — целое'],
      ],
      language: 'python',
      starter: `meters = sensor.distance()
print('Ширина пропасти:', meters)

bridge.extend(3)
`,
      solution: `meters = sensor.distance()
sections = meters // 2
bridge.extend(sections)
`,
      hints: [
        'Число секций — это метры, делённые на длину одной секции.',
        '`/` даёт дробное число (6.0), а мосту нужно целое. Целочисленное деление — `//`.',
      ],
      setup: `${BASE}
class _Sensor:
    def distance(self):
        return 12

class _Bridge:
    _length = 0

    def extend(self, n):
        if type(n) is not int:
            raise TypeError(f'extend() ждёт целое число, а получил {n!r}')
        for _ in range(n):
            if self._length >= 6:
                raise CrashError('Мост длиннее пропасти и упёрся в платформу')
            _emit('tile', 7 + self._length, 4)
            self._length += 1

sensor, bridge = _Sensor(), _Bridge()
`,
      check: `assert bridge._length > 0, 'Мост не сдвинулся: вызовите bridge.extend(...)'
assert bridge._length == 6, f'Мост короче пропасти: выдвинуто секций {bridge._length}'`,
      props: [],
      opens: ['a'],
      focus: [9, 4],
      lesson: 'python-basics/syntax-and-types',
      success: 'Держит! Первый мост за 212 дней.',
    },
    {
      id: 'drone-loop',
      title: 'Дрон-курьер',
      intro: 'Рычаг второго моста на том конце трассы. Мне не дотянуться, вам тоже. Зато есть дрон.',
      task: 'Проведите дрона по трассе до рычага: **2** шага вперёд, поворот направо, **6** вперёд, снова направо и ещё **2**. Дрон уже смотрит вверх. Используйте циклы — десять одинаковых строк писать скучно.',
      api: [
        ['drone.forward()', 'шаг вперёд'],
        ['drone.right()', 'поворот направо'],
        ['drone.left()', 'поворот налево'],
      ],
      language: 'python',
      starter: `for _ in range(2):
    drone.forward()

drone.right()
`,
      solution: `for _ in range(2):
    drone.forward()
drone.right()
for _ in range(6):
    drone.forward()
drone.right()
for _ in range(2):
    drone.forward()
`,
      hints: [
        '`for _ in range(6):` повторит блок с отступом шесть раз.',
        'После цикла вернитесь к левому краю: команда поворота не должна попасть внутрь цикла.',
      ],
      setup: droneSetup(findCells(map1, 'd'), [19, 2], 3, [25, 2]),
      check: `assert drone.at_goal(), 'Дрон остановился, не дойдя до рычага'
_emit('color', 'lever', '#4ade80')`,
      props: [spawn('drone', 'drone', [19, 2]), spawn('lever', 'button', [25, 2])],
      opens: ['b'],
      focus: [22, 2],
      lesson: 'python-basics/syntax-and-types',
      success: 'Рычаг нажат. Осторожно: дальше ходит глитч. Рывок проскочит сквозь него, импульс оглушит.',
    },
  ],
}

// ---------- Сектор 2 ----------

const map2 = [
  '                          fffffff',
  '                                f',
  '   Pddddddd                 fff f',
  '                            f   f',
  '   1             2          fffff',
  '  .....      .......',
  '  .S...aaaaaa...#...bbbbbb.......',
  '  ..c..      ..c....      ..#..E.',
  '                           .c....',
  '    c             c',
]

const sector2: Level = {
  id: 'sorting',
  title: 'Сортировочная',
  topic: 'Условия и while',
  story:
    'Через этот зал шёл весь трафик планеты. Теперь по нему ползут пакеты вперемешку с кусками NULL. Пропустите заражённый — и он сожрёт следующий сектор.',
  color: '#22d3ee',
  map: map2,
  enemies: [
    { id: 'g1', path: [[13, 5], [19, 5], [19, 7], [13, 7]], speed: 2 },
    { id: 'g2', path: [[27, 6], [32, 6]], speed: 2.2 },
  ],
  puzzles: [
    {
      id: 'filter',
      title: 'Фильтр пакетов',
      intro: 'Лазер на ленте слушается вашей функции: вернёте False — он сожжёт пакет.',
      task: 'Напишите `is_clean(packet)`. Пакет — словарь с ключами `size` и `signature`. Заражён тот, у кого подпись равна `\'NULL\'` **или** размер больше `900`. Для чистого верните `True`, для заражённого — `False`.',
      api: [
        ["packet['size']", 'размер, число'],
        ["packet['signature']", 'подпись, строка'],
      ],
      language: 'python',
      starter: `def is_clean(packet):
    if packet['signature'] == 'NULL':
        return False
    return True
`,
      solution: `def is_clean(packet):
    if packet['signature'] == 'NULL' or packet['size'] > 900:
        return False
    return True
`,
      hints: [
        'Нужно второе условие: размер. Соедините их словом `or`.',
        'Размер ровно 900 — ещё чистый: сравнение строгое, `>`.',
      ],
      setup: `${BASE}
_packets = [
    {'size': 120, 'signature': 'http'},
    {'size': 300, 'signature': 'NULL'},
    {'size': 900, 'signature': 'http'},
    {'size': 4096, 'signature': 'http'},
    {'size': 64, 'signature': 'dns'},
    {'size': 901, 'signature': 'dns'},
]
`,
      check: `assert 'is_clean' in globals(), 'Не найдена функция is_clean'
for _i, _p in enumerate(_packets):
    _bad = _p['signature'] == 'NULL' or _p['size'] > 900
    _id = f'packet{_i}'
    _emit('spawn', _id, 'packet', 3, 2)
    _emit('color', _id, '#f87171' if _bad else '#4ade80')
    _emit('move', _id, 7, 2)
    _verdict = is_clean(dict(_p))
    assert isinstance(_verdict, bool), f'is_clean должна вернуть True или False, а вернула {_verdict!r}'
    if _verdict:
        _emit('move', _id, 10, 2)
        assert not _bad, f"Заражённый пакет прошёл: size={_p['size']}, signature={_p['signature']!r}"
        _emit('remove', _id)
    else:
        _emit('beam', 3, 4, 7, 2, '#f87171')
        _emit('remove', _id)
        assert _bad, f"Сожжён чистый пакет: size={_p['size']}, signature={_p['signature']!r}"`,
      props: [],
      opens: ['a'],
      focus: [7, 3],
      lesson: 'python-basics/syntax-and-types',
      wrong: [`def is_clean(packet):\n    return packet['signature'] != 'NULL' and packet['size'] < 900\n`],
      success: 'Лента чистая. Трафик пошёл — впервые за семь месяцев.',
    },
    {
      id: 'spiral',
      title: 'Дрон в спирали',
      intro: 'Чертежей этой трассы нет, да и длина её каждый раз разная. Считать шаги бесполезно: пусть дрон смотрит сам.',
      task: 'Напишите `guide(drone)`: дрон должен дойти до цели по спирали **любого размера**. Все повороты в ней — направо. Пока цель не достигнута: впереди стена — повернуть, свободно — шагнуть.',
      api: [
        ['drone.at_goal()', 'True, если дрон на месте'],
        ['drone.scan()', "'free' или 'wall' — что впереди"],
        ['drone.forward(), drone.right()', 'движение'],
      ],
      language: 'python',
      starter: `def guide(drone):
    while drone.scan() == 'free':
        drone.forward()
`,
      solution: `def guide(drone):
    while not drone.at_goal():
        if drone.scan() == 'wall':
            drone.right()
        else:
            drone.forward()
`,
      hints: [
        'Условие цикла — не «впереди свободно», а «цель ещё не достигнута»: `while not drone.at_goal():`.',
        'Внутри цикла `if drone.scan() == \'wall\':` — поворот, `else:` — шаг.',
      ],
      setup: droneSetup(findCells(map2, 'f'), [26, 0], 0, [30, 2]),
      check: `assert 'guide' in globals(), 'Не найдена функция guide'
guide(drone)
assert drone.at_goal(), 'Дрон остановился раньше цели'
_cells = {(x, 0) for x in range(4)} | {(3, y) for y in range(4)} | {(x, 3) for x in range(1, 4)}
_other = _Drone(_cells, (0, 0), 0, (1, 3), visible=False)
guide(_other)
assert _other.at_goal(), 'Здесь сработало, но в спирали другого размера дрон заблудился. Не считайте шаги заранее'
_emit('color', 'goal', '#4ade80')`,
      props: [spawn('drone', 'drone', [26, 0]), spawn('goal', 'button', [30, 2])],
      opens: ['b'],
      focus: [27, 3],
      lesson: 'python-basics/syntax-and-types',
      success: 'Он справился без карты. Вы научили его смотреть, а не помнить.',
    },
  ],
}

// ---------- Сектор 3 ----------

const map3 = [
  '',
  '  1',
  ' ....',
  ' .S..aaa        2',
  ' ...c  a     .......',
  '       aaaa  .......',
  '    c     a  ...#...',
  '          aaa.......bbbbbb.....',
  '             .......      ..E.c',
  '             .c.....',
  '',
  '               c',
]

const FIELD: [number, number][] = []
for (let y = 2; y <= 8; y += 1) for (let x = 5; x <= 12; x += 1) FIELD.push([x, y])
const tileRows = FIELD.map(([x, y], i) => {
  const safe = map3[y]?.[x] === 'a'
  const stable = safe || i % 3 !== 0 ? 1 : 0
  const load = safe ? 5 + ((i * 7) % 36) : stable ? 55 + ((i * 11) % 40) : 8 + (i % 20)
  return `(${x}, ${y}, ${stable}, ${load})`
})

const sector3: Level = {
  id: 'archive',
  title: 'Архив',
  topic: 'SQL-запросы',
  story:
    'Здесь хранилось всё, что люди боялись забыть. Пол исчез, но база данных помнит каждую плитку. Строки, которые вернёт ваш запрос, станут настоящими — прямо под ногами.',
  color: '#a78bfa',
  map: map3,
  enemies: [
    { id: 'alpha', path: [[13, 5], [19, 5]], speed: 2.4 },
    { id: 'beta', path: [[14, 9], [18, 9]], speed: 2 },
    { id: 'gamma', path: [[13, 7], [19, 7]], speed: 2.8 },
    { id: 'delta', path: [[27, 7], [29, 8]], speed: 1.6 },
  ],
  puzzles: [
    {
      id: 'tiles',
      title: 'Пол из запроса',
      intro: 'Таблица tiles описывает каждую плитку над пропастью. Верните надёжные — я их материализую.',
      task: 'Верните `x` и `y` плиток, которые целы (`stable = 1`) **и** нагружены не больше чем на 40 (`load <= 40`).',
      api: [['tiles', 'x, y, stable (0 или 1), load (нагрузка в процентах)']],
      language: 'sql',
      starter: `SELECT x, y
FROM tiles
WHERE stable = 1;
`,
      solution: `SELECT x, y
FROM tiles
WHERE stable = 1 AND load <= 40;`,
      hints: ['Нужны оба условия сразу. Их соединяет `AND`.', '`WHERE stable = 1 AND load <= 40`'],
      fixture: `CREATE TABLE tiles (x INTEGER, y INTEGER, stable INTEGER, load INTEGER);
INSERT INTO tiles VALUES ${tileRows.join(', ')};`,
      rowsToTrace: (rows) => rows.map(([x, y]) => ['tile', Number(x), Number(y)]),
      props: [],
      opens: ['a'],
      focus: [8, 5],
      lesson: 'databases/sql-basics',
      success: 'Вы идёте по результату SELECT. Мало кто может этим похвастаться.',
    },
    {
      id: 'guards',
      title: 'Кто из стражей заражён',
      intro: 'Четыре стража патрулируют архив. NULL переписал не всех. Найдём виновных — остальные нас узнают.',
      task: 'Верните имена (`name`) стражей, у которых **три или больше** проверок с результатом `\'infected\'`.',
      api: [
        ['guards', 'id, name'],
        ['scans', 'guard_id → guards.id, result'],
      ],
      language: 'sql',
      starter: `SELECT g.name
FROM guards g
JOIN scans s ON s.guard_id = g.id
WHERE s.result = 'infected';
`,
      solution: `SELECT g.name
FROM guards g
JOIN scans s ON s.guard_id = g.id
WHERE s.result = 'infected'
GROUP BY g.id, g.name
HAVING COUNT(*) >= 3;`,
      hints: [
        'Сейчас на каждую проверку — отдельная строка. Сожмите их: `GROUP BY g.id, g.name`.',
        'Условие на количество строк в группе пишут в `HAVING COUNT(*) >= 3`.',
      ],
      fixture: `CREATE TABLE guards (id INTEGER PRIMARY KEY, name TEXT);
CREATE TABLE scans (guard_id INTEGER, result TEXT);
INSERT INTO guards VALUES (1, 'alpha'), (2, 'beta'), (3, 'gamma'), (4, 'delta');
INSERT INTO scans VALUES (1,'infected'),(1,'infected'),(1,'infected'),(1,'clean'),
 (2,'infected'),(2,'clean'),(2,'clean'),(3,'infected'),(3,'infected'),(3,'infected'),(3,'infected'),
 (4,'infected'),(4,'infected'),(4,'clean'),(4,'clean');`,
      rowsToTrace: (rows) => rows.map(([name]) => ['zap', String(name)]),
      props: [],
      opens: ['b'],
      kills: ['alpha', 'beta', 'gamma', 'delta'],
      focus: [16, 6],
      lesson: 'databases/sql-basics',
      success: 'Alpha и gamma обезврежены. Beta и delta вас узнали и ушли с дороги.',
    },
  ],
}

// ---------- Сектор 4 ----------

const map4 = [
  '         P',
  '   1',
  ' ......',
  ' .S.... c',
  ' ...#..',
  '   a',
  '   a',
  '   a',
  '   a              Q',
  '   a',
  '   a     2',
  ' ............',
  ' ...#....#...bbbbbb......',
  ' .c..........      ..#.E.',
  '  .......          ...c.',
  '',
  '    c',
]

const sector4: Level = {
  id: 'reactor',
  title: 'Реактор',
  topic: 'Списки и словари',
  story:
    'Реактор питает весь узел. Когда всё рухнуло, стержни перемешались, а журнал аварии распух до тысяч строк. Наведите порядок, и свет вернётся.',
  color: '#fb923c',
  map: map4,
  enemies: [
    { id: 'g1', path: [[1, 11], [12, 11]], speed: 2.8 },
    { id: 'g2', path: [[12, 13], [3, 13]], speed: 2.4 },
    { id: 'g3', path: [[20, 12], [24, 12]], speed: 1.8, hunter: true },
  ],
  puzzles: [
    {
      id: 'rods',
      title: 'Стержни реактора',
      intro: 'Стержни должны стоять лесенкой, от низкого к высокому. Сломанные датчики отвечают None — их выкиньте.',
      task: 'Напишите `arrange(rods)`: получает список высот, где встречается `None`. Верните **новый** список без `None`, по возрастанию.',
      api: [['rods', 'например, [3, None, 1, 2]']],
      language: 'python',
      starter: `def arrange(rods):
    return sorted(rods)
`,
      solution: `def arrange(rods):
    working = [rod for rod in rods if rod is not None]
    return sorted(working)
`,
      hints: [
        '`sorted` падает, сравнивая `None` с числом. Сначала отфильтруйте список.',
        'Генератор списка с условием: `[rod for rod in rods if rod is not None]`.',
        'Проверка `if rod` выбросит и ноль, а это настоящая высота. Нужно именно `is not None`.',
      ],
      setup: `${BASE}
_rods = [4, None, 1, 5, 0, None, 3]
for _i, _r in enumerate(_rods):
    _emit('spawn', f'rod{_i}', 'pillar', 7 + _i, 1)
    _emit('height', f'rod{_i}', 0.15 if _r is None else 0.3 + _r * 0.5)
`,
      check: `assert 'arrange' in globals(), 'Не найдена функция arrange'
_given = list(_rods)
_got = arrange(_given)
assert isinstance(_got, list), f'arrange должна вернуть список, а вернула {_got!r}'
for _i in range(7):
    if _i < len(_got) and isinstance(_got[_i], int):
        _emit('height', f'rod{_i}', 0.3 + _got[_i] * 0.5)
        _emit('color', f'rod{_i}', '#fb923c')
    else:
        _emit('remove', f'rod{_i}')
assert _got == [0, 1, 3, 4, 5], f'Ожидалось [0, 1, 3, 4, 5], получено {_got}'
assert _given == _rods, 'Исходный список менять нельзя: верните новый'
assert arrange([]) == [], 'Для пустого списка верните пустой список'`,
      props: [0, 1, 2, 3, 4, 5, 6].map((i): TraceEvent => ['spawn', `rod${i}`, 'pillar', 7 + i, 1]),
      opens: ['a'],
      focus: [8, 3],
      lesson: 'python-basics/syntax-and-types',
      wrong: [`def arrange(rods):\n    return sorted(r for r in rods if r)\n`],
      success: 'Слышите гул? Реактор узнаёт свои стержни.',
    },
    {
      id: 'errors',
      title: 'Журнал аварии',
      intro: 'Что именно сломалось? Журнал знает, но читать его глазами мы будем до следующей аварии.',
      task: 'Напишите `count_errors(log)`: верните словарь «код → сколько раз встретился», только для строк, начинающихся с `ERROR`. Код — **второе** слово строки, оставьте его строкой.',
      api: [["log", "список строк, например 'ERROR 500 /pay'"]],
      language: 'python',
      starter: `def count_errors(log):
    counts = {}
    for line in log:
        words = line.split()
        # words[0] — уровень, words[1] — код
    return counts
`,
      solution: `def count_errors(log):
    counts = {}
    for line in log:
        words = line.split()
        if words[0] == 'ERROR':
            code = words[1]
            counts[code] = counts.get(code, 0) + 1
    return counts
`,
      hints: [
        'Пропустите всё, где `words[0]` не равно `\'ERROR\'`.',
        '`counts.get(code, 0)` вернёт 0, если кода ещё нет в словаре.',
        '`counts[code] = counts.get(code, 0) + 1`',
      ],
      setup: `${BASE}
_log = ['INFO 200 /home', 'ERROR 500 /pay', 'ERROR 404 /cart', 'INFO 500 /fake', 'ERROR 500 /pay',
        'ERROR 503 /login', 'ERROR 500 /buy', 'ERROR 404 /old', 'WARN 503 /slow']
`,
      check: `assert 'count_errors' in globals(), 'Не найдена функция count_errors'
_got = count_errors(list(_log))
assert isinstance(_got, dict), f'Нужен словарь, а вернулось {_got!r}'
_want = {'500': 3, '404': 2, '503': 1}
for _i, _code in enumerate(_want):
    _n = _got.get(_code, 0)
    if isinstance(_n, int):
        _emit('height', f'bar{_i}', 0.3 + min(_n, 6) * 0.7)
        _emit('color', f'bar{_i}', '#4ade80' if _n == _want[_code] else '#f87171')
assert _got == _want, f'Ожидалось {_want}, получено {_got}'
assert count_errors([]) == {}, 'Для пустого журнала верните пустой словарь'`,
      props: [0, 1, 2].map((i): TraceEvent => ['spawn', `bar${i}`, 'pillar', 14 + i * 2, 9]),
      opens: ['b'],
      focus: [14, 10],
      lesson: 'python-basics/syntax-and-types',
      success: 'Код 500, три раза. NULL ударил по платежам — туда, где были ключи доступа.',
    },
  ],
}

// ---------- Сектор 5 ----------

const map5 = [
  '     P',
  '  1                   Q',
  ' ....',
  ' .S.. c             2',
  ' ....aaaaaa.......c...',
  ' ..#.      .#...#.....',
  '  ..       ...........',
  '              b',
  '  c           b',
  '              b',
  '              b',
  '              b',
  '              b',
  '       c ..........',
  '         ...#......',
  '         .E.....c..',
]

const sector5: Level = {
  id: 'relay',
  title: 'Узел связи',
  topic: 'Исключения и классы',
  story:
    'Связь здесь рвётся на полуслове, а турели стреляют во всё, что движется. Надёжность — это не когда ничего не ломается. Это когда вы готовы к поломке.',
  color: '#f472b6',
  map: map5,
  enemies: [
    { id: 'g1', path: [[12, 4], [17, 4]], speed: 2.6 },
    { id: 'g2', path: [[20, 6], [11, 6]], speed: 2.8 },
    { id: 'g3', path: [[17, 13], [17, 15], [13, 15], [13, 13]], speed: 2, hunter: true },
  ],
  puzzles: [
    {
      id: 'lift',
      title: 'Капризная платформа',
      intro: 'Платформа приедет, если дозвониться. Со связью беда: иногда вызов обрывается.',
      task: 'Напишите `call_lift(lift)`: вызывайте `lift.call()`, а при `ConnectionError` пробуйте снова — **не больше 5** вызовов. Удалось — верните результат вызова. Все пять оборвались — верните `None`.',
      api: [['lift.call()', "вернёт 'arrived' или бросит ConnectionError"]],
      language: 'python',
      starter: `def call_lift(lift):
    return lift.call()
`,
      solution: `def call_lift(lift):
    for _ in range(5):
        try:
            return lift.call()
        except ConnectionError:
            continue
    return None
`,
      hints: [
        'Поместите вызов в `try:`, а ниже — `except ConnectionError:`.',
        'Повторы — это цикл `for _ in range(5):` вокруг всего блока try.',
        '`return` внутри `try` сразу завершит функцию, когда вызов удался.',
      ],
      setup: `${BASE}
class _Lift:
    def __init__(self, fails, visible=False, error=ConnectionError):
        self._fails, self._visible, self._error, self._calls = fails, visible, error, 0

    def call(self):
        self._calls += 1
        if self._visible:
            _emit('beam', 2, 1, 5, 0, '#f472b6')
        if self._calls > 50:
            raise RuntimeError('Больше 50 вызовов: ограничьте число попыток')
        if self._calls <= self._fails:
            if self._visible:
                _emit('bump', 'lift')
            raise self._error('связь оборвалась')
        if self._visible:
            _emit('move', 'lift', 7, 2)
        return 'arrived'

lift = _Lift(3, visible=True)
`,
      check: `assert 'call_lift' in globals(), 'Не найдена функция call_lift'
assert call_lift(lift) == 'arrived', 'Платформа приехала, но функция не вернула результат lift.call()'
_dead = _Lift(99)
assert call_lift(_dead) is None, 'Если все попытки оборвались, верните None'
assert _dead._calls == 5, f'Нужно ровно 5 попыток, а было {_dead._calls}'
_burnt = _Lift(99, error=ValueError)
try:
    call_lift(_burnt)
except ValueError:
    pass
assert _burnt._calls == 1, 'ValueError — не обрыв связи, повторять его нельзя. Ловите только ConnectionError'`,
      props: [spawn('lift', 'lift', [5, 0])],
      opens: ['a'],
      focus: [6, 3],
      lesson: 'python-basics/exceptions',
      wrong: [`def call_lift(lift):\n    for _ in range(5):\n        try:\n            return lift.call()\n        except Exception:\n            pass\n`],
      success: 'Четвёртый звонок прошёл. Упорство в пять строк.',
    },
    {
      id: 'shield',
      title: 'Энергощит',
      intro: 'Впереди турель. Генератор щита исправен, но его прошивка стёрта. Напишем свою.',
      task: 'Опишите класс `Shield`. `Shield(energy)` запоминает заряд в атрибуте `energy`. Метод `hit(damage)`: если заряда **хватает** (`damage <= energy`), вычитает урон и возвращает `True`. Если нет — заряд становится `0`, а метод возвращает `False`.',
      api: [
        ['shield = Shield(100)', 'так щит создадут'],
        ['shield.hit(30)', 'так по нему выстрелят'],
      ],
      language: 'python',
      starter: `class Shield:
    def __init__(self, energy):
        self.energy = energy

    def hit(self, damage):
        return True
`,
      solution: `class Shield:
    def __init__(self, energy):
        self.energy = energy

    def hit(self, damage):
        if damage <= self.energy:
            self.energy -= damage
            return True
        self.energy = 0
        return False
`,
      hints: [
        'Заряд хранится в объекте: читайте и меняйте `self.energy`.',
        'Две ветки: хватает — `self.energy -= damage` и `return True`; иначе — `self.energy = 0` и `return False`.',
      ],
      setup: BASE,
      check: `assert 'Shield' in globals(), 'Не найден класс Shield'
_s, _left = Shield(100), 100
_other = Shield(7)
for _d in (30, 45, 25, 10):
    _emit('beam', 22, 1, 20, 4, '#f87171')
    _r = _s.hit(_d)
    _ok = _d <= _left
    _left = _left - _d if _ok else 0
    _emit('height', 'dome', 0.4 + _left / 100)
    assert _r is _ok, f'После удара {_d} метод hit должен вернуть {_ok}, а вернул {_r!r}'
    assert _s.energy == _left, f'После удара {_d} должно остаться {_left}, а осталось {_s.energy}'
assert _other.energy == 7, 'Щиты делят один заряд. Храните его в self, а не в классе'
_emit('height', 'dome', 1.6)
_emit('remove', 'turret')`,
      props: [spawn('turret', 'turret', [22, 1]), spawn('dome', 'dome', [20, 4])],
      opens: ['b'],
      focus: [19, 4],
      lesson: 'python-basics/oop-classes',
      success: 'Щит держит. Турель перегрелась, стреляя в вас. Поэтично.',
    },
  ],
}

// ---------- Сектор 6 ----------

const map6 = [
  '            ddddddddd',
  '            d   d d d',
  '            d d ddd d',
  '            d d   d d',
  '            ddddd d ddd',
  '   1             2',
  '  .....     ........       .c....',
  '  .S....AAA.........bbbbbb...#..E',
  '  ..c..     ..#..c..      .......',
  '                          ......',
  '    c           c             c',
]

const sector6: Level = {
  id: 'maze',
  title: 'Лабиринт',
  topic: 'Генераторы и поиск пути',
  story:
    'NULL знает, что вы идёте. Он перестроил коридоры и запустил лазеры. Но у машины есть слабость: она всегда следует алгоритму. У вас он будет лучше.',
  color: '#34d399',
  map: map6,
  enemies: [
    { id: 'g1', path: [[12, 6], [18, 6], [18, 8], [16, 8], [16, 7], [12, 7]], speed: 2.6 },
    { id: 'g2', path: [[27, 8], [31, 8], [31, 6], [27, 6]], speed: 2.4, hunter: true },
    { id: 'g3', path: [[27, 9], [31, 9]], speed: 3 },
  ],
  puzzles: [
    {
      id: 'laser',
      title: 'Ритм лазера',
      intro: 'Лазер спрашивает у программы цвет на каждый такт. Спрашивает вечно — список такой длины не создать.',
      task: 'Напишите **генератор** `signal()`: он бесконечно повторяет `\'red\'`, `\'red\'`, `\'green\'`. На зелёный дрон-разведчик проскочит и отключит барьер.',
      api: [['yield', 'отдать значение и замереть до следующего запроса']],
      language: 'python',
      starter: `def signal():
    yield 'red'
    yield 'red'
    yield 'green'
`,
      solution: `def signal():
    while True:
        yield 'red'
        yield 'red'
        yield 'green'
`,
      hints: [
        'Сейчас генератор кончается после трёх значений. Его тело нужно повторять.',
        '`while True:` в генераторе безопасен: на каждом `yield` он останавливается и ждёт.',
      ],
      setup: `${BASE}
_emit('spawn', 'gate', 'pillar', 9, 5)
_emit('spawn', 'scout', 'drone', 6, 5)
`,
      check: `assert 'signal' in globals(), 'Не найдена функция signal'
_g = signal()
assert hasattr(_g, '__next__'), 'signal() должна быть генератором: используйте yield, а не return'
_want = ['red', 'red', 'green']
for _i in range(9):
    try:
        _v = next(_g)
    except StopIteration:
        raise AssertionError(f'Генератор закончился после {_i} тактов, а лазер спрашивает вечно') from None
    _emit('color', 'gate', {'red': '#f87171', 'green': '#4ade80'}.get(_v, '#888888'))
    _emit('wait', 0.18)
    assert _v == _want[_i % 3], f'На такте {_i + 1} ожидалось {_want[_i % 3]!r}, получено {_v!r}'
_emit('move', 'scout', 9, 5)
_emit('move', 'scout', 12, 5)`,
      props: [spawn('gate', 'pillar', [9, 5]), spawn('scout', 'drone', [6, 5])],
      opens: ['A'],
      focus: [8, 6],
      lesson: 'python-basics/iterators-generators',
      success: 'Бесконечность в четырёх строках, и памяти она не съела.',
    },
    {
      id: 'path',
      title: 'Кратчайший путь',
      intro: 'Заряда у дрона ровно на кратчайший маршрут. Плутать нельзя.',
      task: 'Напишите `find_path(grid, start, goal)`: верните **кратчайший** список клеток `(x, y)` от `start` до `goal` включительно, либо `None`, если пути нет. `grid` — список строк: `\'.\'` — трасса, `\'#\'` — стена. Клетка: `grid[y][x]`. Ходить можно вверх, вниз, влево и вправо.',
      api: [
        ['deque', 'очередь: append() в конец, popleft() из начала'],
        ['came_from', 'откуда пришли в клетку — по нему собирают путь'],
      ],
      language: 'python',
      starter: `from collections import deque


def find_path(grid, start, goal):
    queue = deque([start])
    came_from = {start: None}

    while queue:
        x, y = queue.popleft()
        if (x, y) == goal:
            break
        for cell in [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)]:
            # 1. пропустите клетки за краем, стены и уже посещённые
            # 2. запомните came_from[cell] и добавьте cell в очередь
            pass

    # 3. если до goal не дошли — верните None
    # 4. пройдите по came_from от goal к start и разверните список
    return [start]
`,
      solution: `from collections import deque


def find_path(grid, start, goal):
    queue = deque([start])
    came_from = {start: None}

    while queue:
        x, y = queue.popleft()
        if (x, y) == goal:
            break
        for cell in [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)]:
            cx, cy = cell
            inside = 0 <= cy < len(grid) and 0 <= cx < len(grid[0])
            if not inside or grid[cy][cx] == '#' or cell in came_from:
                continue
            came_from[cell] = (x, y)
            queue.append(cell)

    if goal not in came_from:
        return None

    path = []
    cell = goal
    while cell is not None:
        path.append(cell)
        cell = came_from[cell]
    return path[::-1]
`,
      hints: [
        'Проверка соседа: `0 <= cy < len(grid)`, `0 <= cx < len(grid[0])`, `grid[cy][cx] != \'#\'` и `cell not in came_from`. Подошёл — `came_from[cell] = (x, y)` и `queue.append(cell)`.',
        'Если после цикла `goal not in came_from` — пути нет, верните `None`.',
        'Путь собирают с конца: `cell = goal`, затем в цикле `path.append(cell)` и `cell = came_from[cell]`, пока не `None`. В конце — `path[::-1]`.',
      ],
      setup: `${BASE}
_grid = ${JSON.stringify(map6.slice(0, 5).map((row) => row.slice(12).padEnd(11).replace(/ /g, '#').replace(/d/g, '.')))}
`,
      check: `assert 'find_path' in globals(), 'Не найдена функция find_path'
def _verify(grid, start, goal, length, show=False):
    path = find_path(list(grid), start, goal)
    if length is None:
        assert path is None, f'Пути нет, ожидалось None, а получено {path!r}'
        return
    assert isinstance(path, list) and path, f'Ожидался список клеток, получено {path!r}'
    path = [tuple(c) for c in path]
    assert path[0] == start, f'Путь должен начинаться со start {start}, а начинается с {path[0]}'
    for prev, cell in zip([start] + path, path):
        assert abs(prev[0] - cell[0]) + abs(prev[1] - cell[1]) <= 1, f'Прыжок из {prev} в {cell}: клетки не соседние'
        x, y = cell
        assert 0 <= y < len(grid) and 0 <= x < len(grid[0]) and grid[y][x] == '.', f'Клетка {cell} — стена или край'
        if show:
            _emit('move', 'drone', x + 12, y)
    assert path[-1] == goal, f'Путь обрывается в {path[-1]}, а цель — {goal}'
    assert len(path) == length, f'Путь верный, но не кратчайший: клеток {len(path)}, а можно {length}'

_verify(_grid, (0, 4), (10, 4), 19, show=True)
_verify(['...', '.#.', '...'], (0, 0), (2, 2), 5)
_verify(['.#.', '.#.'], (0, 0), (2, 0), None)
_verify(['.'], (0, 0), (0, 0), 1)
_emit('color', 'exit', '#4ade80')`,
      props: [spawn('drone', 'drone', [12, 4]), spawn('exit', 'button', [22, 4])],
      opens: ['b'],
      focus: [17, 3],
      lesson: 'career/interviews',
      success: 'Вы только что написали поиск в ширину. Его спрашивают на собеседованиях, а у вас по нему летает дрон.',
    },
  ],
}

// ---------- Сектор 7 ----------

const map7 = [
  '        P                      Q',
  '',
  '',
  '   1                    2',
  '  .....         ..............',
  '  .S...aaaaaaaa.......#.......bbbbbb....',
  '  ...c.         ...........c..      .E..',
  '                ..#......#....      ....',
  '    c           ..............',
  '',
  '                   c',
]

/** Турель и волна врагов: каждый такт — один выстрел, потом все сближаются */
const TURRET = `
import math as _math

def _battle(wave, tx, ty, show, full):
    foes = [dict(f) for f in wave]
    def place(i, f):
        angle = _math.pi * (0.12 + 0.76 * i / max(1, len(wave) - 1))
        radius = 0.8 + f['distance'] * 0.62
        return round(tx + radius * _math.cos(angle), 2), round(ty + radius * _math.sin(angle) * 0.75, 2)
    if show:
        for i, f in enumerate(foes):
            _emit('spawn', f['id'], 'foe', *place(i, f))
            if f.get('shield'):
                _emit('color', f['id'], '#60a5fa')
    index = {f['id']: i for i, f in enumerate(foes)}
    for tick in range(40):
        if not foes:
            return
        visible = [{k: (v > 0 if k == 'shield' else v) for k, v in f.items()} for f in foes]
        chosen = target(visible)
        if chosen is not None:
            hit = next((f for f in foes if f['id'] == chosen), None)
            assert hit is not None, f'target вернула {chosen!r}, а такого врага нет. Верните id одного из списка или None'
            if show:
                _emit('beam', tx, ty, *place(index[hit['id']], hit), '#4ade80')
            if not hit.get('shield'):
                foes.remove(hit)
                if show:
                    _emit('remove', hit['id'])
        for f in foes:
            f['distance'] -= f.get('speed', 1)
            if f.get('shield'):
                f['shield'] -= 1
                if show and not f['shield']:
                    _emit('color', f['id'], '#f87171')
            if show:
                _emit('move', f['id'], *place(index[f['id']], {'distance': max(0, f['distance'])}))
        reached = [f['id'] for f in foes if f['distance'] <= 0]
        if reached:
            if show:
                _emit('bump', 'turret')
            tail = '. Сравните, кто долетит РАНЬШЕ, и не стреляйте в щиты' if full else '. Сначала стреляйте в ближайшего'
            raise AssertionError(f'Враг {reached[0]} прорвался к турели на такте {tick + 1}{tail}')
    raise AssertionError('Бой не закончился за 40 тактов: турель никого не добивает')
`

const sector7: Level = {
  id: 'core',
  title: 'Ядро',
  topic: 'Алгоритм обороны',
  story:
    'Последняя дверь. За ней ядро Узла-7 и то, что его сожрало. NULL не злой: он просто возвращает пустоту на любой вопрос. Пора дать ему ответ, который он не сможет стереть.',
  color: '#f43f5e',
  map: map7,
  enemies: [
    { id: 'g1', path: [[17, 4], [28, 4]], speed: 3 },
    { id: 'g2', path: [[28, 8], [17, 8]], speed: 3 },
    { id: 'g3', path: [[19, 6], [21, 6]], speed: 2.4, hunter: true },
    { id: 'g4', path: [[24, 6], [24, 5]], speed: 2.4, hunter: true },
  ],
  puzzles: [
    {
      id: 'nearest',
      title: 'Первая волна',
      intro: 'Турель исправна, но не знает, в кого стрелять. Один выстрел за такт, потом враги делают шаг. Мозг — ваш.',
      task: 'Напишите `target(enemies)`: верните `id` **ближайшего** врага. Каждый враг — словарь с ключами `id` и `distance`. Список никогда не пуст.',
      api: [
        ["enemy['id'], enemy['distance']", 'имя и расстояние до турели'],
        ['min(items, key=...)', 'элемент с наименьшим значением key'],
      ],
      language: 'python',
      starter: `def target(enemies):
    return enemies[0]['id']
`,
      solution: `def target(enemies):
    nearest = min(enemies, key=lambda enemy: enemy['distance'])
    return nearest['id']
`,
      hints: [
        '`min` умеет сравнивать по правилу: `min(enemies, key=lambda enemy: enemy[\'distance\'])`.',
        '`min` вернёт весь словарь врага, а турели нужен только `[\'id\']`.',
      ],
      setup: `${BASE}${TURRET}
_wave = [{'id': 'bug', 'distance': 6}, {'id': 'worm', 'distance': 2}, {'id': 'leak', 'distance': 5},
         {'id': 'spike', 'distance': 1}, {'id': 'fork', 'distance': 3}, {'id': 'race', 'distance': 4}]
`,
      check: `assert 'target' in globals(), 'Не найдена функция target'
_battle(_wave, 8, 0, True, False)
_battle(list(reversed(_wave)), 8, 0, False, False)`,
      props: [spawn('turret', 'turret', [8, 0])],
      opens: ['a'],
      focus: [8, 3],
      lesson: 'python-basics/functions-and-modules',
      wrong: [`def target(enemies):\n    return max(enemies, key=lambda e: e['distance'])['id']\n`],
      success: 'Волна разбита! Но NULL учится. Следующая будет с щитами и на разной скорости.',
    },
    {
      id: 'boss',
      title: 'NULL',
      intro: 'Вот он. Теперь у врагов разная скорость, а у некоторых щит: выстрел в щит пропадёт зря. Ближайший — уже не самый опасный.',
      task: 'Напишите `target(enemies)`. У врага есть `id`, `distance`, `speed` и `shield` (`True` — щит активен). Верните `id` того, кто **без щита** и долетит **раньше всех** (время = расстояние / скорость). Если стрелять не в кого — верните `None`.',
      api: [
        ["enemy['speed']", 'на сколько приближается за такт'],
        ["enemy['shield']", 'True — выстрел бесполезен'],
      ],
      language: 'python',
      starter: `def target(enemies):
    nearest = min(enemies, key=lambda enemy: enemy['distance'])
    return nearest['id']
`,
      solution: `def target(enemies):
    open_targets = [enemy for enemy in enemies if not enemy['shield']]
    if not open_targets:
        return None
    first = min(open_targets, key=lambda enemy: enemy['distance'] / enemy['speed'])
    return first['id']
`,
      hints: [
        'Сначала отфильтруйте: `[enemy for enemy in enemies if not enemy[\'shield\']]`.',
        '`min` от пустого списка упадёт. Проверьте заранее: `if not open_targets: return None`.',
        'Правило сравнения — время до турели: `enemy[\'distance\'] / enemy[\'speed\']`.',
      ],
      setup: `${BASE}${TURRET}
_wave = [{'id': 'bug', 'distance': 3, 'speed': 1, 'shield': 0}, {'id': 'worm', 'distance': 4, 'speed': 1, 'shield': 0},
         {'id': 'flash', 'distance': 8, 'speed': 4, 'shield': 0}, {'id': 'tank', 'distance': 6, 'speed': 1, 'shield': 3},
         {'id': 'ghost', 'distance': 10, 'speed': 2, 'shield': 2}]
_shielded = [{'id': 'wall', 'distance': 5, 'speed': 1, 'shield': 2}]
`,
      check: `assert 'target' in globals(), 'Не найдена функция target'
_battle(_wave, 24, 1, True, True)
_battle(_shielded, 24, 1, False, True)
assert target([{'id': 'wall', 'distance': 5, 'speed': 1, 'shield': True}]) is None, 'Если у всех щиты, верните None'
for _ in range(3):
    _emit('beam', 24, 1, 31, 0, '#4ade80')
    _emit('bump', 'null')
_emit('remove', 'null')
_emit('wait', 0.8)`,
      props: [spawn('turret', 'turret', [24, 1]), spawn('null', 'boss', [31, 0])],
      opens: ['b'],
      kills: ['g1', 'g2', 'g3', 'g4'],
      focus: [26, 3],
      lesson: 'python-basics/functions-and-modules',
      wrong: [
        `def target(enemies):\n    free = [e for e in enemies if not e['shield']]\n    return min(free, key=lambda e: e['distance'])['id'] if free else None\n`,
        `def target(enemies):\n    return min(enemies, key=lambda e: e['distance'] / e['speed'])['id']\n`,
      ],
      success: 'NULL вернул управление. Тихо как. Идите к ядру, БИТ. Узел ждёт.',
    },
  ],
}

export const levels: Level[] = [sector1, sector2, sector3, sector4, sector5, sector6, sector7]

export const ENDING =
  'Ядро приняло резервную копию. По залам Узла-7 одна за другой загораются стойки, и планета снова помнит свои имена, письма и песни. В журнале появляется новая строка: «Восстановлено. Автор коммита — БИТ». Пинг впервые за 212 дней получает ответ на свой вызов.'

