/** Python-объекты, с которыми говорит код игрока. Всё лишнее спрятано за «_» */
export const BASE = `
__events__ = []

def _emit(*event):
    if len(__events__) < 1500:
        __events__.append(list(event))

class CrashError(Exception):
    pass
`

const pyCells = (cells: [number, number][]): string => `{${cells.map(([x, y]) => `(${x}, ${y})`).join(', ')}}`

export const DRONE = `
class _Drone:
    _DIRS = [(1, 0), (0, 1), (-1, 0), (0, -1)]

    def __init__(self, cells, start, facing, goal, visible=True):
        self._cells, self._goal, self._visible = set(cells), goal, visible
        self._x, self._y = start
        self._d = facing
        self._left_moves = 200

    def _show(self, *event):
        if self._visible:
            _emit(*event)

    def _ahead(self):
        dx, dy = self._DIRS[self._d]
        return self._x + dx, self._y + dy

    def _spend(self):
        self._left_moves -= 1
        if self._left_moves < 0:
            raise CrashError('Батарея дрона села: 200 команд. Похоже, цикл не заканчивается')

    def forward(self):
        self._spend()
        cell = self._ahead()
        if cell not in self._cells:
            self._show('bump', 'drone')
            raise CrashError('Дрон врезался: впереди нет трассы')
        self._x, self._y = cell
        self._show('move', 'drone', *cell)

    def left(self):
        self._spend()
        self._d = (self._d - 1) % 4
        self._show('turn', 'drone', self._d)

    def right(self):
        self._spend()
        self._d = (self._d + 1) % 4
        self._show('turn', 'drone', self._d)

    def scan(self):
        self._spend()
        return 'free' if self._ahead() in self._cells else 'wall'

    def at_goal(self):
        self._spend()
        return (self._x, self._y) == self._goal
`

/** Дрон на трассе карты: 0 — восток, 1 — юг, 2 — запад, 3 — север */
export const droneSetup = (
  cells: [number, number][],
  start: [number, number],
  facing: number,
  goal: [number, number],
): string => `${BASE}${DRONE}
drone = _Drone(${pyCells(cells)}, (${start.join(', ')}), ${facing}, (${goal.join(', ')}))
_emit('spawn', 'drone', 'drone', ${start.join(', ')})
_emit('turn', 'drone', ${facing})
`
