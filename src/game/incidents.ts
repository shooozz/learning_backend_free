import type { Incident } from './types.ts'

/**
 * Инциденты симулятора. Правильный вариант помечен `correct`; порядок
 * вариантов перемешивает интерфейс. После правок: npm run validate:game —
 * скрипт проверит ссылки на уроки, хотфиксы и баланс кампании.
 */
export const incidents: Incident[] = [
  // ---------- Базы данных ----------
  {
    id: 'missing-index',
    title: 'Поиск заказов тормозит',
    alert: 'Поддержка: «История заказов открывается по 6 секунд. Вчера было нормально».',
    lesson: 'databases/indexes-optimization',
    minDay: 1,
    effect: { dbCostMul: 1.9 },
    clues: [
      {
        label: 'EXPLAIN ANALYZE',
        output: `EXPLAIN ANALYZE SELECT * FROM orders WHERE user_id = 4812;

Seq Scan on orders  (actual time=0.03..5870.12 rows=14 loops=1)
  Filter: (user_id = 4812)
  Rows Removed by Filter: 9120386
Execution Time: 5870.31 ms`,
      },
      {
        label: 'Схема таблицы',
        output: `\\d orders
 id          bigint       PK
 user_id     bigint
 status      text
 created_at  timestamptz
Indexes:
    "orders_pkey" PRIMARY KEY, btree (id)`,
      },
    ],
    options: [
      {
        text: 'Создать индекс по user_id через CREATE INDEX CONCURRENTLY',
        correct: true,
        feedback: 'План сменился на Index Scan: 14 строк за 0,1 мс. CONCURRENTLY не заблокировал запись, пока индекс строился.',
      },
      {
        text: 'Добавить LIMIT 20, чтобы база возвращала меньше строк',
        feedback: 'Запрос и так возвращает 14 строк. Дорого не вернуть их, а найти: база всё равно просматривает 9 миллионов.',
      },
      {
        text: 'Создать индекс по status — по нему тоже часто фильтруют',
        feedback: 'В этом запросе нет условия по status, поэтому планировщик такой индекс не использует. План остался Seq Scan.',
      },
      {
        text: 'Выполнить VACUUM FULL, чтобы таблица стала компактнее',
        feedback: 'VACUUM FULL взял эксклюзивную блокировку: заказы вообще перестали открываться. А полный перебор остался полным перебором.',
      },
    ],
    principle: 'Rows Removed by Filter в миллионах при десятке строк в ответе — верный знак, что не хватает индекса по условию WHERE.',
  },
  {
    id: 'n-plus-one',
    title: 'После релиза база задыхается',
    alert: 'Алерт: число запросов к БД выросло в 40 раз. Трафик прежний. 10 минут назад был релиз ленты статей.',
    lesson: 'databases/orm',
    minDay: 1,
    fromDeploy: true,
    effect: { dbCostMul: 2 },
    clues: [
      {
        label: 'Лог SQL одного запроса',
        output: `GET /articles  (всего SQL-запросов: 51)
SELECT * FROM articles ORDER BY created_at DESC LIMIT 50;   -- 3 мс
SELECT * FROM users WHERE id = 7;                           -- 1 мс
SELECT * FROM users WHERE id = 12;                          -- 1 мс
SELECT * FROM users WHERE id = 7;                           -- 1 мс
... ещё 47 похожих`,
      },
      {
        label: 'Diff релиза',
        output: `  articles = Article.objects.order_by('-created_at')[:50]
  return [
-     {'title': a.title}
+     {'title': a.title, 'author': a.author.name}
      for a in articles
  ]`,
      },
    ],
    options: [
      {
        text: "Добавить select_related('author'), чтобы авторы пришли одним JOIN",
        correct: true,
        feedback: '51 запрос превратился в один. Нагрузка на базу вернулась к норме.',
      },
      {
        text: 'Создать индекс на users.id, чтобы ускорить поиск авторов',
        feedback: 'users.id — первичный ключ, индекс у него уже есть. Каждый запрос и так занимает 1 мс, проблема в их количестве.',
      },
      {
        text: 'Увеличить пул соединений, чтобы все 50 запросов прошли сразу',
        feedback: 'Запросы внутри цикла идут по очереди, в одном соединении. Больший пул лишь позволил большему числу клиентов давить на базу.',
      },
      {
        text: 'Заменить order_by на сортировку списка в Python',
        feedback: 'Сортировка — это один запрос на 3 мс. Зато без LIMIT в базе приложение вытащило в память всю таблицу.',
      },
    ],
    principle: 'N+1: обращение к связанному объекту в цикле рождает запрос на каждую строку. В Django лечится select_related (FK) и prefetch_related (коллекции).',
  },
  {
    id: 'pool-exhausted',
    title: 'Базе не хватает соединений',
    alert: 'Приложение отвечает 500: «FATAL: sorry, too many clients already».',
    lesson: 'databases/postgresql',
    minDay: 3,
    effect: { errorRate: 0.2, dbCapMul: 0.8 },
    clues: [
      {
        label: 'pg_stat_activity',
        output: `SELECT state, count(*) FROM pg_stat_activity GROUP BY state;

 state                | count
----------------------+-------
 idle                 |    78
 active               |     6
 idle in transaction  |    14

max_connections = 100`,
      },
      {
        label: 'Конфигурация',
        output: `gunicorn: 4 сервера × 9 воркеров × 3 потока = 108 потоков
DATABASES.CONN_MAX_AGE = None   # держать соединение вечно
pgbouncer: не установлен`,
      },
    ],
    options: [
      {
        text: 'Поставить PgBouncer: много клиентских соединений поверх небольшого пула',
        correct: true,
        feedback: '108 потоков делят 20 настоящих соединений. Активных запросов одновременно всего 6 — этого хватает с запасом.',
      },
      {
        text: 'Поднять max_connections до 2000 с запасом на будущее',
        feedback: 'Каждое соединение PostgreSQL — отдельный процесс с собственной памятью. Сервер БД начал уходить в swap.',
      },
      {
        text: 'Добавить воркеров gunicorn, чтобы быстрее разгребать очередь',
        feedback: 'Каждый новый воркер открывает ещё соединения. Ошибок стало больше.',
      },
      {
        text: 'Перезапускать PostgreSQL по cron раз в час',
        feedback: 'Через пару минут после рестарта соединений снова 100. Плюс ежечасный простой.',
      },
    ],
    principle: 'Соединения с PostgreSQL дорогие, и большинство из них простаивает. Размер пула подбирают под активные запросы, а не под число потоков приложения.',
  },
  {
    id: 'migration-lock',
    title: 'Миграция повесила сайт',
    alert: 'Деплой застрял на шаге migrate. Все страницы с заказами висят до таймаута.',
    lesson: 'databases/migrations',
    minDay: 2,
    fromDeploy: true,
    effect: { errorRate: 0.3, dbCapMul: 0.7 },
    clues: [
      {
        label: 'Текст миграции',
        output: `-- orders: 9 млн строк
CREATE INDEX idx_orders_status ON orders (status);`,
      },
      {
        label: 'Кто кого ждёт',
        output: `pid  | запрос                              | ждёт
-----+-------------------------------------+-----------------
 912 | CREATE INDEX idx_orders_status ...  | —  (идёт 4 мин)
 934 | INSERT INTO orders ...              | блокировку 912
 935 | UPDATE orders SET status = ...      | блокировку 912
 ... | ещё 63 запроса                      | блокировку 912`,
      },
    ],
    options: [
      {
        text: 'Отменить миграцию и строить индекс через CREATE INDEX CONCURRENTLY',
        correct: true,
        feedback: 'Запись пошла сразу после отмены. CONCURRENTLY строит индекс дольше, но вставки и обновления при этом работают.',
      },
      {
        text: 'Подождать: миграция идёт, прерывать её опасно',
        feedback: 'DDL в PostgreSQL транзакционный, отмена просто откатит построение. А каждая минута ожидания — это непринятые заказы.',
      },
      {
        text: 'Увеличить таймаут запросов, чтобы клиенты дождались',
        feedback: 'Теперь зависшие запросы держат воркеры ещё дольше, и перестали открываться даже страницы без заказов.',
      },
      {
        text: 'Обернуть миграцию в явную транзакцию BEGIN … COMMIT',
        feedback: 'Блокировка от этого не исчезла: она держится до конца транзакции. К тому же CONCURRENTLY внутри транзакции запрещён.',
      },
    ],
    principle: 'Обычный CREATE INDEX блокирует запись в таблицу до конца построения. На живой большой таблице индекс создают с CONCURRENTLY, вне транзакции.',
  },
  {
    id: 'replica-lag',
    title: '«Я изменил имя, а оно не изменилось»',
    alert: 'Десятки жалоб: после сохранения профиля показываются старые данные. Через несколько секунд всё верно.',
    lesson: 'career/system-design',
    minDay: 3,
    needs: 'replica',
    effect: { reputationPerSec: -0.5 },
    clues: [
      {
        label: 'Путь запросов',
        output: `POST /profile  → primary  (UPDATE users ...)      200
302 → GET /profile
GET  /profile  → replica  (SELECT * FROM users ...) 200`,
      },
      {
        label: 'Состояние репликации',
        output: `SELECT client_addr, state, replay_lag FROM pg_stat_replication;

 client_addr | state     | replay_lag
-------------+-----------+------------
 10.0.0.12   | streaming | 00:00:02.8`,
      },
    ],
    options: [
      {
        text: 'После записи несколько секунд читать данные этого пользователя с primary',
        correct: true,
        feedback: 'Автор изменения сразу видит своё, остальные по-прежнему читают с реплики. Это гарантия read-your-writes.',
      },
      {
        text: 'Убрать реплику и вернуть всё чтение на primary',
        feedback: 'Жалобы ушли, но база тут же упёрлась в потолок. Проблема касалась только тех, кто секунду назад что-то записал.',
      },
      {
        text: 'Добавить на страницу time.sleep(3) перед чтением',
        feedback: 'Каждый просмотр профиля стал занимать воркер на 3 секунды. А в пик лаг был больше трёх секунд.',
      },
      {
        text: 'Добавить вторую реплику, чтобы лаг разделился пополам',
        feedback: 'Лаг не делится: каждая реплика отдельно догоняет primary. Теперь два источника устаревших данных.',
      },
    ],
    principle: 'Асинхронная репликация — это eventual consistency. Там, где человек читает собственную запись, чтение направляют на primary.',
  },

  // ---------- Python ----------
  {
    id: 'mutable-default',
    title: 'Чужие товары в корзине',
    alert: 'Срочно: пользователи видят в новой корзине товары незнакомых людей!',
    lesson: 'python-basics/functions-and-modules',
    minDay: 1,
    fromDeploy: true,
    effect: { reputationPerSec: -0.7 },
    clues: [
      {
        label: 'Код корзины',
        output: `def create_cart(user_id, items=[]):
    if user_id in PROMO_USERS:
        items.append('promo-gift')
    return {'user': user_id, 'items': items}`,
      },
      {
        label: 'Проверка в консоли',
        output: `>>> create_cart(1)
{'user': 1, 'items': ['promo-gift']}
>>> create_cart(2)          # пользователь 2 не в промо
{'user': 2, 'items': ['promo-gift']}`,
      },
    ],
    options: [
      {
        text: 'Сделать параметр items=None и создавать новый список внутри функции',
        correct: true,
        feedback: 'Теперь у каждого вызова свой список. Корзины больше не пересекаются.',
      },
      {
        text: 'Почистить кэш: корзины перемешались в Redis',
        feedback: 'Кэш здесь ни при чём: ошибка воспроизводится в обычной консоли Python. После очистки всё повторилось.',
      },
      {
        text: 'Добавить блокировку: два запроса пишут в корзину одновременно',
        feedback: 'В консоли вызовы шли строго по очереди, а данные всё равно смешались. Это не гонка.',
      },
      {
        text: 'Возвращать items.copy() вместо items',
        feedback: 'Копия возвращается, но общий список внутри функции продолжает расти: подарок по-прежнему достаётся всем.',
      },
    ],
    principle: 'Значение по умолчанию создаётся один раз — при определении функции. Изменяемый default становится общим для всех вызовов.',
  },
  {
    id: 'swallowed-exception',
    title: 'Заказы оплачены, но не созданы',
    alert: 'Бухгалтерия: за час 37 оплат без заказов. В логах ни одной ошибки.',
    lesson: 'python-basics/exceptions',
    minDay: 1,
    effect: { moneyPerSec: -2, reputationPerSec: -0.3 },
    clues: [
      {
        label: 'Код обработчика',
        output: `def on_payment(event):
    try:
        order = create_order(event['cart_id'])
        send_receipt(order)
    except Exception:
        pass
    return {'status': 'ok'}`,
      },
      {
        label: 'Ручной запуск create_order',
        output: `>>> create_order('c-1881')
KeyError: 'delivery_zone'`,
      },
    ],
    options: [
      {
        text: 'Логировать ошибку с traceback и отвечать 500, чтобы платёжка повторила вызов',
        correct: true,
        feedback: 'Ошибка стала видна, delivery_zone поправили за пять минут, а платёжная система сама повторила все 37 событий.',
      },
      {
        text: 'Заменить except Exception на голый except:, чтобы поймать всё',
        feedback: 'Стало хуже: голый except глотает ещё и KeyboardInterrupt с SystemExit. Ошибку по-прежнему никто не видит.',
      },
      {
        text: "Заменить pass на print('error')",
        feedback: 'В логах теперь тысяча строк «error»: без типа, traceback и номера заказа. А платёжка по-прежнему получает «ok».',
      },
      {
        text: 'Создать 37 заказов вручную и закрыть вопрос',
        feedback: 'Пока вы создавали, потерялись ещё 12. Последствия устранены, причина осталась.',
      },
    ],
    principle: 'except: pass не исправляет ошибку, а прячет её. Ловите то, что умеете обработать; остальное логируйте и отдавайте наверх.',
  },
  {
    id: 'file-into-memory',
    title: 'Сервис перезапускается по кругу',
    alert: 'Приложение падает каждые несколько минут. В dmesg: «Out of memory: Killed process (python)».',
    lesson: 'python-basics/iterators-generators',
    minDay: 2,
    effect: { appCapMul: 0.55, errorRate: 0.06 },
    clues: [
      {
        label: 'График памяти',
        output: `12:00  310 МБ
12:01  2.9 ГБ   ← POST /import (файл 1.4 ГБ)
12:02  4.0 ГБ   ← лимит контейнера, OOMKilled
12:03  300 МБ   ← рестарт
12:04  3.1 ГБ   ← клиент повторил импорт`,
      },
      {
        label: 'Код импорта',
        output: `def import_products(path):
    with open(path, encoding='utf-8') as f:
        rows = [parse(line) for line in f.readlines()]
    for row in rows:
        save(row)`,
      },
    ],
    options: [
      {
        text: 'Обрабатывать файл построчно: for line in f — без readlines() и списка',
        correct: true,
        feedback: 'Память держится на 320 МБ при любом размере файла: одновременно в ней только одна строка.',
      },
      {
        text: 'Поднять лимит памяти контейнера до 8 ГБ',
        feedback: 'Помогло ровно до файла на 3 ГБ, который прислали через полчаса.',
      },
      {
        text: 'Вызвать gc.collect() после чтения файла',
        feedback: 'Сборщик освобождает только недостижимые объекты, а список rows используется до конца функции.',
      },
      {
        text: 'Заменить список на кортеж: он занимает меньше памяти',
        feedback: 'Выигрыш — доли процента. Миллионы разобранных строк всё равно лежат в памяти одновременно.',
      },
    ],
    principle: 'Файл — итератор по строкам. Потоковая обработка требует памяти под одну строку, а не под весь файл.',
  },

  // ---------- Веб ----------
  {
    id: 'double-charge',
    title: 'Деньги списали дважды',
    alert: 'Клиенты присылают скриншоты: два одинаковых списания с разницей в 10 секунд.',
    lesson: 'web-frameworks/http-rest',
    minDay: 2,
    effect: { moneyPerSec: -2.5, reputationPerSec: -0.4 },
    clues: [
      {
        label: 'Логи запросов',
        output: `12:40:01 POST /payments  order=551  → 201  (10.4 с)
12:40:11 POST /payments  order=551  → 201  (0.6 с)
User-Agent: mobile-app/3.2  (timeout=10s, retry=1)`,
      },
      {
        label: 'Код эндпоинта',
        output: `@app.post('/payments', status_code=201)
def pay(body: PaymentIn):
    charge = bank.charge(body.card, body.amount)
    return save_payment(body.order_id, charge.id)`,
      },
    ],
    options: [
      {
        text: 'Требовать Idempotency-Key и на повтор отдавать сохранённый результат',
        correct: true,
        feedback: 'Повтор с тем же ключом вернул первый платёж. Клиент может безопасно повторять запрос сколько угодно раз.',
      },
      {
        text: 'Сменить метод на PUT: он идемпотентен по стандарту',
        feedback: 'Стандарт описывает обещание, а не магию. Код внутри по-прежнему списывает деньги на каждый вызов.',
      },
      {
        text: 'Запретить мобильному приложению повторять запросы',
        feedback: 'Обновятся не все и не сразу, а при таймауте человек сам нажмёт «Оплатить» ещё раз.',
      },
      {
        text: 'Перед списанием проверять в БД, нет ли уже платежа по заказу',
        feedback: 'Первый платёж сохраняется через 10 секунд, а повтор приходит раньше. Проверка ничего не нашла — классическая гонка.',
      },
    ],
    principle: 'Таймаут не означает, что запрос не выполнился. Операции с деньгами делают идемпотентными: ключ сохраняют до похода в банк, под UNIQUE.',
  },
  {
    id: 'brute-force',
    title: 'Шквал попыток входа',
    alert: 'Алерт: 401 на /login выросли в 200 раз. Несколько пользователей сообщают о взломе.',
    lesson: 'web-frameworks/auth',
    minDay: 2,
    effect: { botShare: 0.9, reputationPerSec: -0.2 },
    clues: [
      {
        label: 'Логи /login',
        output: `POST /login  user=anna@…   ip=185.10.2.4    401
POST /login  user=boris@…  ip=91.200.13.7   401
POST /login  user=vera@…   ip=185.10.2.9    200  ←
POST /login  user=gleb@…   ip=45.8.77.120   401
(1 попытка на аккаунт, 3 400 разных IP)`,
      },
      {
        label: 'Разбор паролей',
        output: `Пароли во всех удачных входах есть в публичной утечке
другого сайта. Хеши в нашей базе: argon2id, утечки не было.`,
      },
    ],
    options: [
      {
        text: 'Лимит попыток по IP и аккаунту, проверка на утёкшие пароли, 2FA для подозрительных входов',
        correct: true,
        feedback: 'Перебор захлебнулся, а совпавшие пароли без второго фактора больше не открывают дверь.',
      },
      {
        text: 'Блокировать аккаунт после пяти неудачных попыток',
        feedback: 'Здесь одна попытка на аккаунт — порог не сработает ни разу. Зато любой сможет заблокировать чужой аккаунт нарочно.',
      },
      {
        text: 'Забанить адрес 185.10.2.4, с которого идёт атака',
        feedback: 'Осталось ещё 3 399 адресов. Атака распределённая.',
      },
      {
        text: 'Срочно перехешировать все пароли более стойким алгоритмом',
        feedback: 'argon2id и так стойкий, а хеши никто не крал. Подставляют готовые пароли с других сайтов.',
      },
    ],
    principle: 'Credential stuffing использует пароли из чужих утечек. Против него работают лимиты по нескольким признакам и второй фактор, а не сила хеша.',
  },
  {
    id: 'idor',
    title: 'Чужие счета по прямой ссылке',
    alert: 'Письмо от исследователя: «Меняю цифру в адресе и вижу чужие счета. Даю вам сутки».',
    lesson: 'web-frameworks/api-security',
    minDay: 2,
    effect: { reputationPerSec: -0.7 },
    clues: [
      {
        label: 'Воспроизведение',
        output: `$ curl -H "Authorization: Bearer <токен user 17>" \\
       https://api.shop.dev/invoices/90210

200 OK
{"id": 90210, "owner_id": 88, "total": 14990, ...}`,
      },
      {
        label: 'Код эндпоинта',
        output: `@app.get('/invoices/{invoice_id}')
def get_invoice(invoice_id: int, user: User = Depends(current_user)):
    return db.get(Invoice, invoice_id) or raise_404()`,
      },
    ],
    options: [
      {
        text: 'Искать счёт сразу по id и owner_id текущего пользователя, иначе 404',
        correct: true,
        feedback: 'Чужой счёт теперь неотличим от несуществующего. Проверка стоит в самом запросе, забыть её сложнее.',
      },
      {
        text: 'Заменить числовые id на UUID, чтобы их нельзя было перебрать',
        feedback: 'Перебирать стало труднее, но UUID утекают через ссылки, логи и письма. Кто знает адрес — по-прежнему видит чужое.',
      },
      {
        text: 'Проверять, что пользователь вошёл в систему',
        feedback: 'Это уже проверяется: запрос шёл с настоящим токеном. Известно, кто это, но не проверено, можно ли ему.',
      },
      {
        text: 'Скрыть ссылки на чужие счета в интерфейсе',
        feedback: 'Их там и не было. Исследователь обращается к API через curl и интерфейса не видит.',
      },
    ],
    principle: 'Аутентификация отвечает «кто ты», авторизация — «можно ли тебе этот объект». Вторую проверяют на сервере для каждого объекта.',
  },
  {
    id: 'cors-wildcard',
    title: 'Новый домен не видит API',
    alert: 'Фронтенд переехал на app.shop.dev, и вход сломался: «blocked by CORS policy». В curl всё работает.',
    lesson: 'web-frameworks/middleware',
    minDay: 1,
    fromDeploy: true,
    effect: { errorRate: 0.18 },
    clues: [
      {
        label: 'Консоль браузера',
        output: `Access to fetch at 'https://api.shop.dev/me' from origin
'https://app.shop.dev' has been blocked by CORS policy:
The value of the 'Access-Control-Allow-Origin' header must not be
the wildcard '*' when the request's credentials mode is 'include'.`,
      },
      {
        label: 'Настройки API',
        output: `app.add_middleware(
    CORSMiddleware,
    allow_origins=['*'],
    allow_credentials=False,
)`,
      },
    ],
    options: [
      {
        text: "Указать allow_origins=['https://app.shop.dev'] и allow_credentials=True",
        correct: true,
        feedback: 'Сервер называет конкретный origin и разрешает cookie только ему. Вход заработал.',
      },
      {
        text: 'Возвращать в заголовке любой Origin, который пришёл в запросе',
        feedback: 'Ошибка исчезла, но теперь любой сайт может читать ответы API от имени вошедшего пользователя. Это уязвимость.',
      },
      {
        text: "Отправлять fetch с режимом mode: 'no-cors'",
        feedback: 'Ошибка из консоли пропала вместе с ответом: в режиме no-cors JavaScript не может прочитать ни тело, ни статус.',
      },
      {
        text: 'Проверить запрос через curl и передать задачу фронтенду',
        feedback: 'curl не проверяет CORS — это политика браузера. Настраивать её всё равно нужно на сервере.',
      },
    ],
    principle: 'CORS настраивается на сервере, а проверяется в браузере. Запросы с cookie требуют точного origin: звёздочка с ними не работает.',
  },
  {
    id: 'blocking-async',
    title: 'Сервер замирает целиком',
    alert: 'Раз в минуту все эндпоинты разом перестают отвечать на 4–5 секунд, даже /health.',
    lesson: 'web-frameworks/fastapi',
    minDay: 2,
    fromDeploy: true,
    effect: { appCapMul: 0.5 },
    clues: [
      {
        label: 'Тайминги',
        output: `GET /health          2 мс
GET /report/77    4800 мс
GET /health       4790 мс   ← ждал отчёт
GET /products     4760 мс   ← ждал отчёт
CPU: 4%`,
      },
      {
        label: 'Код отчёта',
        output: `@app.get('/report/{id}')
async def report(id: int):
    data = requests.get(f'{BI_URL}/reports/{id}')
    return data.json()`,
      },
    ],
    options: [
      {
        text: 'Перейти на await httpx.AsyncClient().get(...) с таймаутом',
        correct: true,
        feedback: 'Пока отчёт ждёт сеть, event loop обслуживает остальных. /health снова отвечает за 2 мс.',
      },
      {
        text: 'Добавить async/await ко всем остальным эндпоинтам',
        feedback: 'Дело не в них: синхронный requests.get по-прежнему держит поток, в котором крутится event loop.',
      },
      {
        text: 'Перенести сервис на машину с более быстрым процессором',
        feedback: 'CPU загружен на 4%. Сервер не считает, а ждёт — и ждёт так, что не даёт работать другим.',
      },
      {
        text: 'Обернуть вызов в asyncio.sleep(0), чтобы отдать управление',
        feedback: 'Управление отдаётся на мгновение до вызова, а потом requests.get всё равно блокирует цикл на 4,8 секунды.',
      },
    ],
    principle: 'Один блокирующий вызов внутри async def останавливает весь event loop. Берите асинхронный клиент или объявляйте обработчик обычным def — FastAPI уведёт его в пул потоков.',
  },

  // ---------- Инфраструктура ----------
  {
    id: 'leaked-secret',
    title: 'Ключ от облака в публичном репозитории',
    alert: 'Письмо от GitHub: «Обнаружен секрет в коммите 4f2a91c». Счёт за облако растёт на глазах.',
    lesson: 'infrastructure/git',
    minDay: 1,
    effect: { moneyPerSec: -4 },
    clues: [
      {
        label: 'История файла',
        output: `$ git log --oneline -- .env
9be0c17 remove .env, oops
4f2a91c add config
$ git show 4f2a91c:.env
CLOUD_SECRET_KEY=sk_live_••••••••••••`,
      },
      {
        label: 'Журнал облака',
        output: `03:12  RunInstances  × 40  gpu.xlarge   key=…4F2A  ip=неизвестен
03:15  RunInstances  × 40  gpu.xlarge   key=…4F2A  ip=неизвестен`,
      },
    ],
    options: [
      {
        text: 'Немедленно отозвать ключ и выпустить новый, потом чистить историю',
        correct: true,
        feedback: 'Украденный ключ превратился в набор букв. Чужие машины остановлены, .env добавлен в .gitignore.',
      },
      {
        text: 'Удалить .env новым коммитом и запушить',
        feedback: 'Это уже сделали в 9be0c17. Файл исчез из последней версии, но остался в истории — и у того, кто его скачал.',
      },
      {
        text: 'Переписать историю через git filter-repo и сделать force push',
        feedback: 'История чистая, но ключ давно скопирован и действует. Счёт продолжает расти.',
      },
      {
        text: 'Сделать репозиторий приватным',
        feedback: 'Боты находят ключи за считаные минуты. Закрывать дверь поздно: ключ уже унесли.',
      },
    ],
    principle: 'Секрет, попавший в публичный репозиторий, считается украденным. Сначала отзыв и замена, уборка истории — потом.',
  },
  {
    id: 'container-localhost',
    title: '502 сразу после деплоя',
    alert: 'Новый контейнер запущен, но Nginx отдаёт 502 Bad Gateway на часть запросов.',
    lesson: 'infrastructure/docker',
    minDay: 1,
    needs: 'nginx',
    fromDeploy: true,
    effect: { errorRate: 0.35 },
    clues: [
      {
        label: 'Лог Nginx',
        output: `connect() failed (111: Connection refused) while connecting
to upstream, upstream: "http://app-v2:8000/"`,
      },
      {
        label: 'Лог контейнера',
        output: `$ docker logs app-v2
INFO:  Uvicorn running on http://127.0.0.1:8000
$ docker exec app-v2 curl -s localhost:8000/health
{"status":"ok"}`,
      },
    ],
    options: [
      {
        text: 'Запустить сервер с --host 0.0.0.0',
        correct: true,
        feedback: 'Приложение слушает все интерфейсы контейнера, и Nginx до него дотягивается. 502 исчезли.',
      },
      {
        text: 'Добавить EXPOSE 8000 в Dockerfile',
        feedback: 'EXPOSE — это документация для людей. Сетевую доступность между контейнерами он не меняет.',
      },
      {
        text: 'Увеличить proxy_read_timeout в Nginx',
        feedback: 'В логе «connection refused», а не таймаут: соединение отвергается мгновенно, ждать нечего.',
      },
      {
        text: 'Прописать в upstream адрес 127.0.0.1:8000',
        feedback: 'Для Nginx 127.0.0.1 — это его собственный контейнер. Там приложения нет совсем.',
      },
    ],
    principle: 'У каждого контейнера свой localhost. Сервис, к которому обращаются снаружи контейнера, должен слушать 0.0.0.0.',
  },
  {
    id: 'disk-full',
    title: 'На сервере кончился диск',
    alert: 'Приложение не может записать файл: «OSError: [Errno 28] No space left on device».',
    lesson: 'infrastructure/logging',
    minDay: 1,
    effect: { errorRate: 0.22 },
    clues: [
      {
        label: 'Место на диске',
        output: `$ df -h /
Size  Used  Avail  Use%
 50G   50G      0  100%
$ du -sh /var/log/* | sort -h | tail -2
120M  /var/log/nginx
 46G  /var/log/app.log`,
      },
      {
        label: 'Хвост app.log',
        output: `DEBUG serializer: field=price value=100
DEBUG serializer: field=title value=...
DEBUG serializer: field=price value=250
(≈ 9 000 строк в секунду, один файл с марта)`,
      },
    ],
    options: [
      {
        text: 'Очистить файл через truncate, поднять уровень до INFO и включить ротацию',
        correct: true,
        feedback: 'Место освободилось сразу, а ротация и уровень INFO не дадут файлу вырасти снова.',
      },
      {
        text: 'Удалить app.log командой rm',
        feedback: 'Процесс держит файл открытым, и место не вернулось: df по-прежнему показывает 100%. Оно освободится лишь после перезапуска.',
      },
      {
        text: 'Отключить логирование совсем',
        feedback: 'Диск свободен, но следующий инцидент придётся расследовать вслепую.',
      },
      {
        text: 'Докупить диск вдвое большего размера',
        feedback: 'При 9 000 строк в секунду он тоже заполнится — просто позже и дороже.',
      },
    ],
    principle: 'Логи растут бесконечно, если их не ограничить. Ротация, срок хранения и уровень INFO в проде — обязательный минимум.',
  },
  {
    id: 'bad-release',
    title: 'Ошибки пошли сразу после релиза',
    alert: 'Доля 500 выросла с 0,1% до 25%. Релиз v2.8 выкатили две минуты назад. В нём 40 коммитов.',
    lesson: 'infrastructure/ci-cd',
    minDay: 2,
    fromDeploy: true,
    effect: { errorRate: 0.25 },
    clues: [
      {
        label: 'График ошибок',
        output: `14:00  0.1%
14:02  0.1%   ← deploy v2.8
14:03  18%
14:04  25%`,
      },
      {
        label: 'Состав релиза',
        output: `v2.7 → v2.8: 40 коммитов, 7 авторов
миграций БД: нет
образ v2.7: есть в registry`,
      },
    ],
    options: [
      {
        text: 'Откатиться на образ v2.7, причину искать уже спокойно',
        correct: true,
        feedback: 'Через минуту ошибки вернулись к 0,1%. Баг нашли на стейджинге к вечеру, никто не пострадал.',
      },
      {
        text: 'Найти проблемный коммит и выкатить исправление',
        feedback: 'В 40 коммитах от семи авторов поиск занял час. Всё это время каждый четвёртый запрос падал.',
      },
      {
        text: 'Перезапустить серверы: вдруг это временный сбой',
        feedback: 'Перезапустилась та же версия с тем же багом. Ошибки начались ровно в момент релиза, совпадением это быть не может.',
      },
      {
        text: 'Добавить серверов, чтобы компенсировать ошибки',
        feedback: 'Теперь тот же баг падает на большем числе машин. Доля ошибок не изменилась.',
      },
    ],
    principle: 'Сначала восстановить сервис, потом искать причину. Если сломал релиз и миграций нет — откат почти всегда быстрее исправления.',
  },
  {
    id: 'alert-average',
    title: 'Графики зелёные, клиенты злые',
    alert: 'Клиенты пишут, что оплата «висит». На дашборде среднее время ответа 140 мс, алертов нет.',
    lesson: 'infrastructure/monitoring',
    minDay: 3,
    effect: { reputationPerSec: -0.55 },
    clues: [
      {
        label: 'Распределение ответов',
        output: `все эндпоинты:  avg 140 мс   p50 45 мс   p95 180 мс   p99 7 200 мс
/checkout:      avg 2 900 мс             p95 7 900 мс
доля /checkout в трафике: 1.5%`,
      },
      {
        label: 'Правила алертов',
        output: `- alert: SlowResponses
  expr: avg(http_request_duration_seconds) > 1`,
      },
    ],
    options: [
      {
        text: 'Настроить алерт на p95/p99 отдельно по каждому важному эндпоинту',
        correct: true,
        feedback: 'Алерт сработал сразу и указал на /checkout. Медленный запрос к платёжке нашли за пару минут.',
      },
      {
        text: 'Снизить порог по среднему с 1 секунды до 130 мс',
        feedback: 'Алерт стал срабатывать от любого колебания. Через день его заглушат, а оплата так и останется невидимой.',
      },
      {
        text: 'Ответить клиентам, что по метрикам всё в порядке',
        feedback: 'Скриншот переписки разошёлся по соцсетям. Если метрики спорят с пользователями, ошибаются обычно метрики.',
      },
      {
        text: 'Следить за CPU: если он в норме, проблем нет',
        feedback: 'CPU в норме, потому что сервер ждёт чужой ответ. Загрузка процессора не показывает, что видит человек.',
      },
    ],
    principle: 'Среднее прячет хвост. Смотрите на перцентили и по отдельным операциям: 1,5% запросов могут быть 100% вашей выручки.',
  },

  // ---------- Продвинутое ----------
  {
    id: 'cache-stampede',
    title: 'Каждые 5 минут база падает на колени',
    alert: 'Ровно раз в 5 минут — всплеск нагрузки на базу и волна таймаутов.',
    lesson: 'advanced/redis-caching',
    minDay: 3,
    needs: 'redis',
    effect: { cacheOff: true, dbCostMul: 1.3 },
    clues: [
      {
        label: 'Логи кэша',
        output: `15:05:00.001  MISS homepage
15:05:00.002  MISS homepage
15:05:00.002  MISS homepage
... 412 промахов за 40 мс, у каждого — свой запрос в БД`,
      },
      {
        label: 'Код',
        output: `data = redis.get('homepage')
if data is None:
    data = build_homepage()          # 3 секунды, 8 запросов
    redis.set('homepage', data, ex=300)`,
      },
    ],
    options: [
      {
        text: 'Пересчитывать под блокировкой (SET NX EX), остальным отдавать старое значение',
        correct: true,
        feedback: 'Теперь страницу пересобирает один запрос, а 411 получают чуть устаревшую копию. Всплески исчезли.',
      },
      {
        text: 'Уменьшить TTL до 30 секунд, чтобы данные были свежее',
        feedback: 'Теперь база падает на колени раз в 30 секунд.',
      },
      {
        text: 'Убрать TTL совсем, пусть значение живёт вечно',
        feedback: 'Всплески прошли, но главная навсегда застыла: вчерашние цены и распроданные товары.',
      },
      {
        text: 'Поставить Redis побольше: ему не хватает памяти',
        feedback: 'Ключ исчезает по TTL, а не вытесняется из-за памяти. Расписание «ровно 5 минут» совпадает с ex=300.',
      },
    ],
    principle: 'Cache stampede: истёк популярный ключ — и все разом идут в базу. Помогают блокировка на пересчёт, случайная добавка к TTL и отдача устаревшего.',
  },
  {
    id: 'cascade-timeout',
    title: 'Чужой сервис уронил наш',
    alert: 'Сервис рекомендаций партнёра завис. Вместе с ним лёг весь наш сайт, включая корзину.',
    lesson: 'advanced/microservices',
    minDay: 3,
    effect: { appCapMul: 0.35 },
    clues: [
      {
        label: 'Чем заняты воркеры',
        output: `$ py-spy dump --pid 812
Thread 1: ожидает ответ recs.partner.io  (идёт 118 с)
Thread 2: ожидает ответ recs.partner.io  (идёт 117 с)
... 36 из 36 потоков`,
      },
      {
        label: 'Код вызова',
        output: `def product_page(product_id):
    product = get_product(product_id)
    recs = requests.get(f'{RECS_URL}/{product_id}').json()
    return render(product, recs)`,
      },
    ],
    options: [
      {
        text: 'Поставить таймаут 300 мс и circuit breaker, а без ответа показывать страницу без рекомендаций',
        correct: true,
        feedback: 'Блок рекомендаций пропал, зато корзина и оплата работают. Мало кто заметил сбой.',
      },
      {
        text: 'Повторять запрос пять раз: вдруг партнёр ответит',
        feedback: 'Воркеры теперь заняты впятеро дольше, а лежачий сервис партнёра получил впятеро больше нагрузки.',
      },
      {
        text: 'Запустить вдвое больше воркеров',
        feedback: 'Новые воркеры зависли на том же вызове через 20 секунд.',
      },
      {
        text: 'Подождать, пока партнёр починится: сломались не мы',
        feedback: 'Рекомендации — украшение страницы, а стоит из-за них касса. Пользователь винит того, чей адрес в строке браузера.',
      },
    ],
    principle: 'У requests по умолчанию нет таймаута. Каждому внешнему вызову нужны таймаут и запасной вариант, иначе чужая авария становится вашей.',
  },
  {
    id: 'poison-task',
    title: 'Очередь задач не разгребается',
    alert: 'В Celery 48 000 задач, письма не уходят второй час. Воркеры при этом загружены полностью.',
    lesson: 'advanced/celery',
    minDay: 3,
    needs: 'celery',
    effect: { reputationPerSec: -0.45, appCapMul: 0.85 },
    clues: [
      {
        label: 'Лог воркера',
        output: `Task resize_image[a81f] retry: UnidentifiedImageError('cat.exe')
Task resize_image[a81f] retry: UnidentifiedImageError('cat.exe')
Task resize_image[a81f] retry: UnidentifiedImageError('cat.exe')
(попытка 9 312)`,
      },
      {
        label: 'Код задачи',
        output: `@app.task(bind=True, max_retries=None)
def resize_image(self, path):
    try:
        resize(path)
    except Exception as exc:
        raise self.retry(exc=exc, countdown=0)`,
      },
    ],
    options: [
      {
        text: 'Ограничить max_retries, добавить растущую паузу и не повторять ошибки в данных',
        correct: true,
        feedback: 'Битый файл отбракован с первой попытки, временные сбои повторяются с паузой. Очередь опустела за десять минут.',
      },
      {
        text: 'Очистить очередь командой celery purge',
        feedback: 'Очередь пуста — вместе с 48 тысячами писем клиентам. А следующий битый файл зациклит её снова.',
      },
      {
        text: 'Добавить ещё десять воркеров',
        feedback: 'Полегчало на пару минут, потом «вечные» задачи заняли и новых воркеров.',
      },
      {
        text: 'Увеличить time_limit задачи до часа',
        feedback: 'Задача падает мгновенно, лимит времени ей не мешает. Она вечно возвращается в очередь.',
      },
    ],
    principle: 'Повторять имеет смысл только временные сбои. Ошибку в данных ретрай не лечит — такие задачи отбраковывают или складывают в dead-letter очередь.',
  },

  // ---------- Карьера ----------
  {
    id: 'status-update',
    title: 'Чат рвётся от вопросов',
    alert: 'Сервис лежит 20 минут. Директор, поддержка и продажи пишут вам в личку: «Ну что там?»',
    lesson: 'career/soft-skills',
    minDay: 2,
    effect: { reputationPerSec: -0.6, errorRate: 0.05 },
    clues: [
      {
        label: 'Личные сообщения',
        output: `Поддержка:  что отвечать клиентам? 60 обращений
Продажи:    у меня демо через полчаса, отменять?
Директор:   когда починим?
Коллега:    я тоже смотрю логи, ты что проверяешь?`,
      },
      {
        label: 'Что уже известно',
        output: `— не работает только оплата картой, остальное доступно
— причина ещё не найдена, проверяем платёжный шлюз
— точного срока пока нет`,
      },
    ],
    options: [
      {
        text: 'Написать в общий канал: что не работает, что делаем и когда следующее обновление',
        correct: true,
        feedback: 'Одно сообщение ответило всем. Поддержка успокоила клиентов, коллега взял вторую версию, личка затихла.',
      },
      {
        text: 'Не отвечать, пока не найдёте причину: сейчас важнее чинить',
        feedback: 'Вопросов стало вдвое больше, а поддержка от незнания пообещала клиентам «пять минут».',
      },
      {
        text: 'Ответить всем: «Починим через 10 минут»',
        feedback: 'Срок взят с потолка. Через 10 минут вам перестали верить, и следующую оценку уже никто не слушал.',
      },
      {
        text: 'Подробно ответить каждому в личку',
        feedback: 'На четыре подробных ответа ушло 15 минут, в которые никто не чинил оплату.',
      },
    ],
    principle: 'Во время аварии людям нужны факты и время следующего обновления. «Причину ищем, напишу в 15:30» — хороший статус.',
  },

  // ---------- Хотфиксы: настоящий код ----------
  {
    id: 'hotfix-duplicates',
    title: 'Найти двойные списания',
    alert: 'Бухгалтерии срочно нужен список заказов, которые оплачены больше одного раза, — вернуть людям деньги.',
    lesson: 'databases/sql-basics',
    minDay: 1,
    effect: { moneyPerSec: -1, reputationPerSec: -0.2 },
    clues: [
      {
        label: 'Схема таблицы',
        output: `payments
 id        integer  PK
 order_id  integer
 amount    integer
 status    text     -- 'paid' или 'failed'`,
      },
    ],
    hotfix: {
      language: 'sql',
      task: 'Выведите `order_id` и число успешных оплат (`status = \'paid\'`) для заказов, у которых таких оплат **больше одной**. Сортировка по `order_id`.',
      starterCode: `SELECT order_id
FROM payments
`,
      solution: `SELECT order_id, COUNT(*) AS paid_count
FROM payments
WHERE status = 'paid'
GROUP BY order_id
HAVING COUNT(*) > 1
ORDER BY order_id;`,
      hints: [
        'Сначала оставьте только успешные оплаты: `WHERE status = \'paid\'`.',
        'Сгруппируйте по `order_id` и посчитайте `COUNT(*)`.',
        'Условие на результат агрегата пишется в `HAVING`, а не в `WHERE`.',
      ],
      fixture: `CREATE TABLE payments (id INTEGER PRIMARY KEY, order_id INTEGER, amount INTEGER, status TEXT);
INSERT INTO payments (order_id, amount, status) VALUES
 (551, 1200, 'paid'), (551, 1200, 'paid'), (552, 900, 'failed'), (552, 900, 'paid'),
 (553, 300, 'paid'), (560, 4500, 'paid'), (560, 4500, 'paid'), (560, 4500, 'paid'),
 (561, 700, 'failed'), (561, 700, 'failed'), (540, 150, 'paid'), (540, 150, 'paid');`,
    },
    principle: 'WHERE отбирает строки до группировки, HAVING — группы после неё.',
  },
  {
    id: 'hotfix-left-join',
    title: 'Из отчёта пропали клиенты',
    alert: 'Маркетинг: «В отчёте нет клиентов без заказов, а рассылка нужна именно им!»',
    lesson: 'databases/data-modeling',
    minDay: 2,
    effect: { reputationPerSec: -0.35 },
    clues: [
      {
        label: 'Схема таблиц',
        output: `users(id, name)
orders(id, user_id → users.id, total)`,
      },
      {
        label: 'Что выдаёт отчёт',
        output: `name   | orders_count
Анна   | 2
Борис  | 1
-- Веры и Глеба нет, хотя они зарегистрированы`,
      },
    ],
    hotfix: {
      language: 'sql',
      task: 'Исправьте запрос: нужны **все** пользователи — `name` и число заказов, у клиентов без заказов должен стоять `0`. Сортировка по `name`.',
      starterCode: `SELECT u.name, COUNT(*) AS orders_count
FROM users u
JOIN orders o ON o.user_id = u.id
GROUP BY u.id, u.name
ORDER BY u.name;`,
      solution: `SELECT u.name, COUNT(o.id) AS orders_count
FROM users u
LEFT JOIN orders o ON o.user_id = u.id
GROUP BY u.id, u.name
ORDER BY u.name;`,
      hints: [
        'Обычный `JOIN` выбрасывает пользователей без пары. Какой JOIN сохраняет все строки слева?',
        'После `LEFT JOIN` у клиентов без заказов остаётся одна строка с NULL — и `COUNT(*)` посчитает её как 1.',
        '`COUNT(o.id)` не считает NULL, поэтому даст 0.',
      ],
      fixture: `CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT);
CREATE TABLE orders (id INTEGER PRIMARY KEY, user_id INTEGER, total INTEGER);
INSERT INTO users (id, name) VALUES (1, 'Анна'), (2, 'Борис'), (3, 'Вера'), (4, 'Глеб');
INSERT INTO orders (user_id, total) VALUES (1, 500), (1, 900), (2, 100);`,
    },
    principle: 'LEFT JOIN сохраняет строки без пары, а COUNT(колонка), в отличие от COUNT(*), не считает NULL.',
  },
  {
    id: 'hotfix-top-ip',
    title: 'Кто нас заваливает запросами?',
    alert: 'Трафик вырос на глазах. Нужны самые активные адреса из лога, чтобы заблокировать их на входе.',
    lesson: 'python-basics/files',
    minDay: 2,
    effect: { botShare: 0.8 },
    clues: [
      {
        label: 'Формат лога',
        output: `10.0.0.7 GET /login 401
10.0.0.9 GET / 200

10.0.0.7 GET /login 401
(встречаются пустые строки)`,
      },
    ],
    hotfix: {
      language: 'python',
      task: 'Напишите `top_ips(lines, n)`: верните список из `n` самых частых IP — пары `(ip, количество)` по убыванию количества, при равенстве — по IP как по строке. Пустые строки пропускайте.',
      starterCode: `def top_ips(lines, n):
    ...
`,
      solution: `from collections import Counter


def top_ips(lines, n):
    counts = Counter(line.split()[0] for line in lines if line.strip())
    return sorted(counts.items(), key=lambda pair: (-pair[1], pair[0]))[:n]
`,
      hints: [
        'IP — первое слово строки: `line.split()[0]`. Для пустой строки это упадёт, отсейте её через `if line.strip()`.',
        'Посчитать повторы удобно через `collections.Counter`.',
        'Сортировка по двум ключам: `key=lambda pair: (-pair[1], pair[0])`.',
      ],
      tests: `_log = ['10.0.0.7 GET /login 401', '10.0.0.9 GET / 200', '', '10.0.0.7 GET /login 401', '10.0.0.1 GET / 200', '   ', '10.0.0.7 GET / 200']
_got = top_ips(_log, 2)
assert _got is not None, 'Функция ничего не вернула'
assert [tuple(p) for p in _got] == [('10.0.0.7', 3), ('10.0.0.1', 1)], f'Ожидалось 10.0.0.7 (3) и 10.0.0.1 (1), получено {_got}'
assert list(top_ips([], 5)) == [], 'Для пустого лога нужен пустой список'
assert list(top_ips(iter(_log), 1)) == [('10.0.0.7', 3)], 'Функция должна работать и с итератором: лог читают построчно'`,
    },
    principle: 'Counter и построчное чтение разбирают лог любого размера: в памяти только счётчики, а не весь файл.',
  },
  {
    id: 'hotfix-retry',
    title: 'Платёжный шлюз моргает',
    alert: 'Каждый десятый платёж падает с ConnectionError, хотя повторная попытка обычно проходит.',
    lesson: 'python-basics/exceptions',
    minDay: 3,
    effect: { errorRate: 0.1 },
    clues: [
      {
        label: 'Лог платежей',
        output: `ConnectionError: gateway reset      (следующая попытка: OK)
ConnectionError: gateway reset      (следующая попытка: OK)
ValueError: card number is invalid  (повтор не поможет)`,
      },
    ],
    hotfix: {
      language: 'python',
      task: 'Напишите `retry(func, attempts, sleep)`: вызывает `func()` и возвращает результат. При `ConnectionError` повторяет, всего не более `attempts` вызовов, а между ними делает `sleep(1)`, `sleep(2)`, `sleep(4)`… Если попытки кончились — пробросьте последнюю ошибку. Остальные исключения **не** повторяйте.',
      starterCode: `def retry(func, attempts, sleep):
    return func()
`,
      solution: `def retry(func, attempts, sleep):
    for attempt in range(attempts):
        try:
            return func()
        except ConnectionError:
            if attempt == attempts - 1:
                raise
            sleep(2 ** attempt)
`,
      hints: [
        'Цикл `for attempt in range(attempts)`, внутри `try: return func()`.',
        'Ловите именно `ConnectionError`: остальные ошибки пролетят наверх сами.',
        'На последней попытке — голый `raise`, иначе — `sleep(2 ** attempt)`.',
      ],
      tests: `def _flaky(fails, error=ConnectionError):
    state = {'calls': 0}
    def call():
        state['calls'] += 1
        if state['calls'] <= fails:
            raise error('сбой дошёл до пользователя: вызов не повторили')
        return 'ok'
    return call, state

_pauses = []
_f, _s = _flaky(3)
assert retry(_f, 5, _pauses.append) == 'ok', 'После трёх сбоев четвёртая попытка должна вернуть результат'
assert _pauses == [1, 2, 4], f'Паузы должны расти вдвое: [1, 2, 4], получено {_pauses}'

_pauses = []
_f, _s = _flaky(10)
try:
    retry(_f, 3, _pauses.append)
except ConnectionError:
    pass
else:
    raise AssertionError('Когда попытки кончились, ConnectionError нужно пробросить')
assert _s['calls'] == 3, f"При attempts=3 должно быть ровно 3 вызова, а было {_s['calls']}"
assert _pauses == [1, 2], 'После последней попытки ждать уже незачем'

_f, _s = _flaky(1, ValueError)
try:
    retry(_f, 3, _pauses.append)
except ValueError:
    pass
else:
    raise AssertionError('ValueError нужно пробросить, а не проглотить')
assert _s['calls'] == 1, 'ValueError повторять нельзя: неверный номер карты не исправится сам'`,
    },
    principle: 'Повторяют только временные сбои, с растущей паузой и ограниченным числом попыток. В проде к паузе добавляют случайный разброс (jitter).',
  },
  {
    id: 'hotfix-rate-limit',
    title: 'Скрейпер выкачивает каталог',
    alert: 'Один клиент делает сотни запросов в секунду. Нужен лимитер, и прямо сейчас.',
    lesson: 'web-frameworks/middleware',
    minDay: 4,
    effect: { botShare: 1 },
    clues: [
      {
        label: 'Требования',
        output: `Скользящее окно: не более limit запросов за последние window секунд.
Отклонённый запрос в счёт не идёт.
Лимит у каждого клиента свой.`,
      },
    ],
    hotfix: {
      language: 'python',
      task: 'Допишите `RateLimiter.allow(client, now)`: `True`, если за последние `window` секунд у клиента меньше `limit` принятых запросов, иначе `False`. Запрос, сделанный ровно `window` секунд назад, в окно уже **не** входит.',
      starterCode: `from collections import defaultdict, deque


class RateLimiter:
    def __init__(self, limit, window):
        self.limit = limit
        self.window = window
        self.hits = defaultdict(deque)

    def allow(self, client, now):
        return True
`,
      solution: `from collections import defaultdict, deque


class RateLimiter:
    def __init__(self, limit, window):
        self.limit = limit
        self.window = window
        self.hits = defaultdict(deque)

    def allow(self, client, now):
        hits = self.hits[client]
        while hits and now - hits[0] >= self.window:
            hits.popleft()
        if len(hits) >= self.limit:
            return False
        hits.append(now)
        return True
`,
      hints: [
        'В `self.hits[client]` храните время принятых запросов: самые старые — слева.',
        'Сначала выкиньте устаревшие: `while hits and now - hits[0] >= self.window: hits.popleft()`.',
        'Если осталось `limit` или больше — `False`. Иначе запишите `now` и верните `True`.',
      ],
      tests: `_l = RateLimiter(limit=2, window=10)
assert _l.allow('a', 0) is True, 'Первый запрос должен пройти'
assert _l.allow('a', 1) is True, 'Второй запрос при limit=2 должен пройти'
assert _l.allow('a', 2) is False, 'Третий запрос в том же окне нужно отклонить'
assert _l.allow('b', 2) is True, 'Лимит у каждого клиента свой'
assert _l.allow('a', 10) is True, 'Запрос из момента 0 к моменту 10 уже вышел из окна'
assert _l.allow('a', 10.5) is False, 'В окне остались запросы из моментов 1 и 10'
assert _l.allow('a', 11) is True, 'Отклонённые запросы не должны занимать место в окне'`,
    },
    principle: 'Скользящее окно хранит время принятых запросов. Когда серверов несколько, счётчики выносят в Redis, иначе у каждого будет свой лимит.',
  },
  {
    id: 'hotfix-ttl-cache',
    title: 'Кэш отдаёт вчерашние цены',
    alert: 'Покупатели видят старые цены: самодельный кэш в памяти никогда не забывает значения.',
    lesson: 'advanced/redis-caching',
    minDay: 4,
    effect: { moneyPerSec: -1.5, reputationPerSec: -0.25 },
    clues: [
      {
        label: 'Требования',
        output: `Запись живёт ttl секунд: в момент записи + ttl она уже устарела.
load(key) дорогой — вызывать только при промахе.
None — допустимое значение, его тоже нужно кэшировать.`,
      },
    ],
    hotfix: {
      language: 'python',
      task: 'Исправьте `get(key, now)`: устаревшая запись должна загружаться заново через `self.load(key)`, а свежая — возвращаться из кэша, **даже если значение — `None`**.',
      starterCode: `class TTLCache:
    def __init__(self, load, ttl):
        self.load = load
        self.ttl = ttl
        self.data = {}

    def get(self, key, now):
        value = self.data.get(key)
        if value is None:
            value = self.load(key)
            self.data[key] = value
        return value
`,
      solution: `class TTLCache:
    def __init__(self, load, ttl):
        self.load = load
        self.ttl = ttl
        self.data = {}

    def get(self, key, now):
        if key in self.data:
            value, expires_at = self.data[key]
            if now < expires_at:
                return value
        value = self.load(key)
        self.data[key] = (value, now + self.ttl)
        return value
`,
      hints: [
        'Храните вместе со значением срок годности: `self.data[key] = (value, now + self.ttl)`.',
        'Попадание определяйте через `key in self.data`, а не по `value is None`.',
        'Запись свежая, пока `now < expires_at`.',
      ],
      tests: `_calls = []
def _load(key):
    _calls.append(key)
    return None if key == 'gone' else f'{key}-{len(_calls)}'

_c = TTLCache(_load, ttl=10)
assert _c.get('p', 0) == 'p-1', 'При первом обращении значение нужно загрузить'
assert _c.get('p', 9) == 'p-1', 'Свежее значение должно вернуться из кэша'
assert len(_calls) == 1, 'Свежую запись нельзя загружать повторно'
assert _c.get('p', 10) == 'p-2', 'В момент запись + ttl значение уже устарело'
assert _c.get('p', 19) == 'p-2', 'После обновления срок отсчитывается заново'
_c.get('gone', 20)
_before = len(_calls)
assert _c.get('gone', 21) is None and len(_calls) == _before, 'None — тоже значение: второй раз загружать его не нужно'`,
    },
    principle: 'Кэш без срока жизни — это склад устаревших данных. И отличайте «в кэше лежит None» от «в кэше ничего нет».',
  },
]

const byId = new Map(incidents.map((incident) => [incident.id, incident]))

export function getIncident(id: string | null | undefined): Incident | undefined {
  return id ? byId.get(id) : undefined
}

/** Инциденты на тему урока: ключ — courseSlug/lessonSlug */
export function incidentsForLesson(lesson: string): Incident[] {
  return incidents.filter((incident) => incident.lesson === lesson)
}
