# Не пропусти

Напоминания на iPhone, которые не замолкают, пока вы не нажмёте **«Сделано»** или **«Отложить»**.

Приложение одно, для одного человека. Он сам создаёт напоминания и сам их получает. Экран крупный: большое время, большие кнопки, короткие фразы по-русски.

Установить можно только через Safari: **Поделиться → На экран «Домой»**. Магазин приложений не используется.

## Что умеет

- Название, заметка, дата и большое поле времени.
- Повтор задачи: не повторять, каждый день, каждую неделю, каждый месяц или выбранные дни недели.
- Три готовых режима. Любой можно изменить. Можно добавить свой и назвать его, например, «Свой режим».
- У режима три настройки: как часто повторять (от 1 до 60 минут), предупреждения заранее (нет / за 15 минут / за 1 час / за 1 день, можно несколько) и читать ли текст вслух, когда напоминание открыто из уведомления.
- Один режим можно сделать режимом по умолчанию. Новое напоминание берёт его, но у каждого напоминания режим выбирается отдельно.
- В момент события приходит уведомление. Если не нажать «Сделано» или «Отложить», новое уведомление приходит снова и снова. Ограничения по числу раз нет.
- Каждое повторение — отдельное Web Push уведомление со звуком iPhone по умолчанию. У каждого свой ярлык (`tag`) и включён `renotify`, чтобы телефон не подменял старое уведомление молча.
- Кнопка **«Сказать вслух»** читает текст по-русски через Web Speech API. Если у режима включён голос, приложение пробует прочитать само, когда его открывают из уведомления. Если браузер не разрешит авточтение, кнопка остаётся.
- Просроченные напоминания выделены красным.
- Запасной канал: файл `.ics` с будильниками для приложения «Календарь».

Готовые режимы при первом запуске:

| Режим | Как часто | Заранее | Голос |
| --- | --- | --- | --- |
| Спокойный | каждые 15 минут | нет | выключен |
| Обычный | каждые 5 минут | нет | включён |
| Настойчивый | каждую минуту | за 1 час и за 15 минут | включён |

«Обычный» выбран по умолчанию. Всё это меняется в настройках.

## Экраны

Установка только через Safari:

![Подсказка: На экран Домой](docs/screenshots/01-onboarding-install.png)

Просроченное напоминание, крупные «Сделано» и «Отложить»:

![Пора](docs/screenshots/02-overdue.png)

Ближайшие и кнопка «Сказать вслух»:

![Скоро](docs/screenshots/03-upcoming.png)

Новое напоминание, крупное время:

![Новое напоминание](docs/screenshots/05-create.png)

Свой режим: интервал, предупреждения и голос:

![Свой режим](docs/screenshots/07-mode-editor.png)

Тёмная тема:

![Тёмная тема](docs/screenshots/08-overdue-dark.png)

## Расписание уроков

- Кнопка «Расписание уроков» на главном экране. Там: следующий урок крупно (предмет, кабинет, учитель, время), список на сегодня, вся неделя, кнопка «Прочитать вслух».
- «Загрузить фото расписания»: фото распознаётся прямо в телефоне, бесплатно и без ключей (tesseract.js, русский + английский; словарь ~15 МБ скачивается с jsDelivr один раз). Потом всегда открывается таблица для проверки: № урока, начало, конец, предмет, кабинет, учитель — всё можно исправить, удалить, добавить вручную.
- Разбор понимает блоки по дням (Понедельник… / Пн, Вт…), номер урока, «08:30-09:15» или «8.30», «каб. 214»/«кабинет 3а»/просто число, «спортзал», учителя «Иванова М. П.» или «М. П. Иванова». Не понимает таблицы, где дни стоят столбцами рядом, и рукописное расписание — тогда проще ввести вручную.
- «Звонки»: стандартное время уроков. Подставляется туда, где на фото нет времени.
- За 5 минут до начала приходит «Через 5 минут: Алгебра, кабинет 214, ведёт Иванова М. П.». Повторяет по выбранному режиму, пока не нажмёте «Сделано» или «Отложить» (на 5 минут), и замолкает, когда урок кончился. Каждую неделю заново.
- Включить/выключить напоминания об уроках и «Каникулы» (пауза до даты включительно) — там же.
- Под капотом каждый урок — обычное еженедельное напоминание (`reminders.lesson_id`, `active_minutes`), его отправляет тот же `tick`. В общем списке такие напоминания не показываются.

## Сирена

- В режиме есть переключатель «Сирена» (по умолчанию включён только у «Настойчивого»).
- Когда напоминание с сиреной пришло, а приложение открыто — или вы открыли его, нажав на уведомление, — на весь экран красная тревога и громкий вой (Web Audio, без файлов) плюс вибрация на Android, пока не нажмёте «Сделано» или «Отложить».
- Браузер даёт включить звук только после касания: первое касание (например, ввод кода) включает звук; если нет — на тревоге будет кнопка «Нажмите, чтобы включить звук».
- В закрытом приложении сирены нет: веб-уведомления (особенно на iPhone) не умеют свой звук. Уведомление приходит с обычным звуком и значком 🚨.
- Проверка: Настройки → «Проверить сирену».

## Код

При первом запуске приложение просит придумать код из 4–6 цифр. Клавиатура крупная. Код хранится на сервере только как хеш (scrypt). После верного кода браузер получает cookie на 400 дней, поэтому на своём телефоне код почти не спрашивается снова.

Без этой cookie напоминания, режимы и подписка на push закрыты. Пять неверных попыток подряд блокируют ввод на 5 минут.

Сами уведомления от кода не зависят. Планировщик шлёт их, даже если приложение закрыто и код не введён. Кнопки «Сделано» и «Отложить» на уведомлении используют ту же долгую cookie.

Сменить код можно в настройках.

![Код](docs/screenshots/09-pin.png)

![Android](docs/screenshots/10-android-install.png)

## Как поставить на iPhone

Нужны iPhone с iOS 16.4 или новее и Safari. Уведомления на iPhone работают только у сайта, добавленного на экран «Домой», и только если разрешение дано из этого значка.

1. Откройте адрес сайта в Safari. Не в Chrome и не из почты «внутрь» другого приложения.
2. Нажмите кнопку «Поделиться» (квадрат со стрелкой вверх).
3. Пролистайте список и нажмите **«На экран Домой»**.
4. Нажмите **«Добавить»**.
5. Откройте значок **«Не пропусти»** уже с экрана «Домой».
6. Нажмите **«Разрешить уведомления»** и подтвердите запрос iPhone.

Дальше можно закрыть приложение. Напоминание всё равно придёт.

Если iPhone спросит разрешение только один раз и вы нажмёте «Не разрешать», включите его вручную: **Настройки → Уведомления → Не пропусти**.

## Как поставить на Android

Нужен Chrome. В приложении шаги выбираются сами: на Android показываются эти, на iPhone — Safari.

1. Откройте адрес сайта в Chrome.
2. Нажмите три точки справа вверху.
3. Нажмите **«Добавить на главный экран»** или **«Установить приложение»**.
4. Подтвердите.
5. Откройте значок **«Не пропусти»**.
6. Разрешите уведомления. В Chrome это можно сделать ещё до установки значка.

Повторы приходят отдельными уведомлениями со звуком по умолчанию и вибрацией, пока не нажмёте «Сделано» или «Отложить». Если звука нет, проверьте, что у Chrome не выключены уведомления и телефон не в беззвучном режиме.

## Запасной календарь

Откройте напоминание → **Дополнительно** → **В календарь iPhone**. Скачается файл `.ics`. Откройте его и добавьте в «Календарь». Внутри есть будильник на само время и на выбранные предупреждения режима. Это запасной канал: он не умеет долбить каждые несколько минут, пока не нажмёте «Сделано». Для этого нужны уведомления сайта.

## Голос

Кнопка **«Сказать вслух»** есть на каждой карточке. Язык — русский (`ru-RU`), если в телефоне есть русский голос.

Авточтение включается отдельно у каждого режима: **«Читать вслух из уведомления»**. Оно срабатывает, когда уведомление открывает приложение. Часть браузеров, включая iOS, разрешает голос только после нажатия. Тогда авточтение может не начаться, и нужно нажать кнопку.

## Локальный запуск

Нужен Node.js 22.

```bash
npm install
cp .env.example .env.local
npm run vapid
```

Вставьте ключи из `npm run vapid` в `.env.local`: `VAPID_PUBLIC_KEY` и `VAPID_PRIVATE_KEY`. `VAPID_SUBJECT` — это `mailto:ваш@адрес`. Придумайте `CRON_SECRET`.

Если ключи не задать, сервер создаст их сам и сохранит в базе. Для постоянной установки лучше задать их в окружении: иначе сброс базы инвалидирует уже выданные подписки.

```bash
npm run dev
```

Откройте [http://127.0.0.1:3457](http://127.0.0.1:3457).

Проверка логики без браузера:

```bash
npm test
```

Сборка:

```bash
npm run build
npm start
```

## Переменные окружения

| Переменная | Зачем |
| --- | --- |
| `VAPID_PUBLIC_KEY` | Публичный ключ Web Push |
| `VAPID_PRIVATE_KEY` | Секретный ключ Web Push |
| `VAPID_SUBJECT` | Контакт, обычно `mailto:...` |
| `CRON_SECRET` | Пароль для `POST /api/cron/tick` |
| `DATABASE_PATH` | Файл SQLite. По умолчанию `./data/app.db` |
| `SCHEDULER_ENABLED` | `true` — встроенный планировщик. `false` — только внешний cron |
| `SCHEDULER_INTERVAL_MS` | Как часто искать, что пора отправить. По умолчанию 15000, минимум 5000 |
| `DEFAULT_USER_ID` | Идентификатор единственного пользователя. По умолчанию `local` |

Ключи VAPID:

```bash
npx web-push generate-vapid-keys
```

## Как устроена доставка

Локально планировщик внутри процесса смотрит базу каждые 15 секунд. На Render его выключают, и ту же работу раз в минуту делает `POST /api/cron/tick`.

1. Заранее: если предупреждение ещё не отправлялось, а время события ещё впереди. Опоздавший тик всё равно отправит его и напишет, сколько реально осталось. Предупреждение, которое попало на предыдущий повтор, пропускается.
2. В точное время: одно уведомление «пора».
3. Дальше без остановки: новое уведомление каждые N минут режима, пока напоминание не отмечено или не отложено.
4. «Отложить» замолкает до выбранного времени, потом снова начинает цикл.
5. «Сделано» останавливает этот раз. Если задача повторяется, следующий раз ставится сам.

Повторяющееся каждый день предупреждение «за 1 день» попадает на предыдущий раз, поэтому оно пропускается. Для еженедельных и разовых задач оно работает.

Каждое уведомление уходит с `urgency: high`, `silent: false`, `renotify: true` и уникальным `tag`. На iPhone звук веб-уведомления — системный, свой звук сайту задать нельзя.

Кнопки на самом уведомлении: **Сделано** и **Отложить** (на 10 минут). iOS иногда их не показывает. Тогда уведомление открывает приложение, а там те же большие кнопки.

Подписка хранится в SQLite. Если браузер отвечает 404 или 410, подписка удаляется.

В таблицах есть `user_id`. Сейчас это один человек (`local` или `DEFAULT_USER_ID`). Отдельных аккаунтов нет. Если позже появится вход, достаточно подставлять id в одном месте.

## Куда выкладывать

Бесплатно и без карты: **Render** (сайт) + **Turso** (база) + **cron-job.org** (тикает раз в минуту и не даёт Render уснуть). Карта нигде не нужна. Вход в Render и Turso — через GitHub. В cron-job.org — почта.

Почему Turso, а не Neon или Supabase: приложение уже говорит на SQLite. Turso — это тот же SQL через libSQL. Локально остаётся файл SQLite (`DATABASE_PATH`). На Render файл некуда класть: у бесплатного сервиса нет диска, поэтому задаются `TURSO_DATABASE_URL` и `TURSO_AUTH_TOKEN`, и сервер пишет туда.

Код по-прежнему задаётся в браузере, не переменной. `POST /api/cron/tick` код не спрашивает: его защищает `Authorization: Bearer <CRON_SECRET>`. Остальные `/api` без cookie кода отвечают 401. Уведомления уходят и без открытого приложения.

Повторный тик ничего не шлёт второй раз: строка в журнале записывается до отправки. Если тик опоздал, он догоняет пропущенные предупреждения (пока время события ещё впереди) и пропущенные повторы. За один тик не больше 8 повторов, чтобы долгий простой не засыпал телефон; следующий тик продолжает с текущего времени.

### Доступ из России

Телефон ходит только на сайт Render (`*.onrender.com`). Базу Turso вызывает сервер Render, не телефон. Сайты `render.com`, `turso.io` и `onrender.com` у части российских провайдеров открываются медленно или не открываются. Если панель или сайт не грузится, один раз зайдите через VPN, создайте сервис и подписку на уведомления. Сами пуши после подписки идут через Apple или Google, не через Turso. Тик cron-job.org идёт из Европы на Render и от сети владельца не зависит.

Бесплатные часы Render — 750 в месяц. Тик раз в минуту держит сервис включённым почти круглые сутки (около 720–744 часов). В длинном месяце лимит может кончиться, и сайт замолчит до сброса квоты. Другого бесплатного способа будить сервис каждую минуту без карты нет.

### Чеклист

1. На компьютере, в папке проекта: `npm run vapid`. Сохраните обе строки. Придумайте `CRON_SECRET` (`openssl rand -hex 24`). `VAPID_SUBJECT` — `mailto:ваш@адрес`.
2. Аккаунт [turso.tech](https://turso.tech) через GitHub, без карты. В панели: Create database, план Starter, группа любая. Откройте базу и скопируйте:
   - **Database URL** вида `libsql://имя-организация.turso.io` → `TURSO_DATABASE_URL`
   - **Create token** (или CLI `turso db tokens create имя`) → `TURSO_AUTH_TOKEN`
3. Репозиторий на GitHub с этим кодом (Render деплоит из GitHub).
4. Аккаунт [render.com](https://render.com) через GitHub, без карты. **New → Blueprint**, укажите репозиторий. Render прочитает `render.yaml`: Docker, план Free, регион Frankfurt, проверка `GET /api/health`.
5. В мастере Blueprint впишите секреты (sync: false). Пустыми не оставляйте:

   | Переменная | Значение |
   | --- | --- |
   | `VAPID_PUBLIC_KEY` | из `npm run vapid` |
   | `VAPID_PRIVATE_KEY` | из `npm run vapid` |
   | `VAPID_SUBJECT` | `mailto:ваш@адрес` |
   | `CRON_SECRET` | длинная случайная строка |
   | `TURSO_DATABASE_URL` | `libsql://...turso.io` |
   | `TURSO_AUTH_TOKEN` | токен Turso |

   `SCHEDULER_ENABLED=false` уже стоит в `render.yaml`. Встроенный планировщик на Render не нужен: его заменяет cron. Диск и `DATABASE_PATH` не задавайте.
6. Дождитесь зелёного деплоя. Откройте `https://ne-propusti.onrender.com` (имя может отличаться: Dashboard → сервис → URL). `https://<имя>.onrender.com/api/health` должен ответить `{"ok":true,...}`.
7. Аккаунт [cron-job.org](https://cron-job.org) по почте, без карты. **Cronjobs → Create**:
   - Title: `Ne propusti tick`
   - URL: `https://<имя>.onrender.com/api/cron/tick`
   - Schedule: **Every minute** (выражение `* * * * *`)
   - Request method: **POST**
   - Request timeout: **30 seconds** (холодный старт Render бывает долгим; если запрос оборвался, следующий тик безопасен)
   - Headers: `Authorization` = `Bearer <тот же CRON_SECRET>` (со словом Bearer и пробелом)
   - Body: пусто
   - Enabled: да
8. Сохраните задание. Через минуту в истории cron-job.org статус 200, а в теле JSON с полем `sent`. 401 значит, что секрет или заголовок не совпали.
9. На телефоне откройте тот же URL, задайте код из 4–6 цифр, пройдите подсказки и разрешите уведомления. Код хранится в базе, в переменные его не кладут.

Локальный Docker по-прежнему использует файл SQLite и встроенный планировщик:

```bash
docker build -t ne-propusti .
docker run -p 3457:3457 -v ne-propusti-data:/data \
  -e VAPID_PUBLIC_KEY -e VAPID_PRIVATE_KEY \
  -e VAPID_SUBJECT=mailto:you@example.com \
  -e CRON_SECRET \
  ne-propusti
```

## Проверка Web Push на компьютере

Chrome или Edge на `localhost` могут подписаться без установки на экран «Домой». iPhone — нет.

1. Откройте сайт, пройдите подсказки, разрешите уведомления.
2. В настройках нажмите **«Проверить уведомление»**.
3. Создайте напоминание на ближайшую минуту с режимом «Настойчивый» и не нажимайте «Сделано». Новые уведомления должны приходить примерно раз в минуту.

## English

**Ne propusti** (“Don’t miss it”) is a single-user Russian PWA. The same person creates reminders and receives them on an iPhone. The screen uses large type and large **Done** / **Snooze** buttons («Сделано» / «Отложить»).

On iPhone, install only from Safari: Share → Add to Home Screen (iOS 16.4+). On Android, install from Chrome: menu → Add to Home screen or Install app. The onboarding screen detects the phone and shows one of those paths. Android notifications use the default sound and a vibration pattern. There is no app store build.

The first launch asks for a 4–6 digit PIN on a large keypad. The server stores only a scrypt hash. A correct PIN sets an httpOnly cookie for 400 days, so the phone rarely asks again. Five wrong attempts lock entry for 5 minutes. Reminder APIs reject requests without that cookie. The in-process scheduler still sends pushes with no PIN, and notification Done/Snooze buttons reuse the long-lived cookie.

Reminders have a title, optional note, date, time, and a repeat rule (none, daily, weekly, monthly, or custom weekdays). Each reminder picks a **mode**. Three presets ship on first launch (Calm / 15 min, Normal / 5 min, Persistent / 1 min plus 1 hour and 15 minute warnings). Any preset can be edited. Custom named modes can be added. A mode stores:

- nag interval, 1–60 minutes, with no cap
- advance warnings: none, 15 minutes, 1 hour, 1 day (multi-select)
- whether to speak the reminder aloud when it is opened from a notification

Nagging sends a **new** Web Push each time (`unique tag`, `renotify: true`, `silent: false`) so iOS plays the default notification sound instead of silently replacing the previous one. It continues until Done or Snooze. Snooze pauses, then starts again. A repeating task moves to the next occurrence after Done.

**Speak aloud** uses `speechSynthesis` with `ru-RU`. Auto-speak follows the mode and only runs when the app is opened from a notification, if the browser allows speech without an extra tap. The button always works.

A downloadable `.ics` file with display alarms is the backup channel into Calendar. It cannot nag every minute.

### Run locally

Node.js 22.

```bash
npm install
cp .env.example .env.local
npm run vapid   # paste the keys into .env.local
npm run dev     # http://127.0.0.1:3457
npm test
```

If VAPID keys are empty, the server generates a pair and stores it in SQLite. Set them in the environment for production so subscriptions survive a database reset.

Locally the in-process scheduler runs every 15 seconds. On Render set `SCHEDULER_ENABLED=false` and let cron-job.org call `POST /api/cron/tick` once a minute. A tick is idempotent: it claims a journal row before sending, so a retry does not double-notify. A late tick still sends an advance warning while the event is in the future, and it replays missed nag slots (at most 8 per tick, then it jumps to now).

### Deploy (no card)

Render free web service + Turso + cron-job.org. Render’s free instance has no disk, so production data is Turso/libSQL. Local dev stays on SQLite until `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` are both set. Turso is the smallest change: the SQL is still SQLite. Neon and Supabase would need a different dialect.

The phone only talks to `*.onrender.com`. Render talks to Turso. `render.com`, `onrender.com`, and `turso.io` are slow or blocked on some Russian networks. Use a VPN once if a dashboard or the site will not load, then install and allow notifications. Pushes after that go through Apple or Google. The cron request comes from cron-job.org in Europe, so the tick does not depend on the owner’s network.

Render’s free quota is 750 hours a month. A one-minute cron keeps the service awake all month (about 720–744 hours) and can exhaust the quota in a 31-day month. The site then stays down until the quota resets.

1. `npm run vapid`. Keep both keys. Generate `CRON_SECRET` with `openssl rand -hex 24`. Set `VAPID_SUBJECT` to `mailto:you@example.com`.
2. Sign in at [turso.tech](https://turso.tech) with GitHub. No card. Create a Starter database. Copy the `libsql://...turso.io` URL (`TURSO_DATABASE_URL`) and a database token (`TURSO_AUTH_TOKEN`).
3. Push this repo to GitHub.
4. Sign in at [render.com](https://render.com) with GitHub. No card. **New → Blueprint**, pick the repo. `render.yaml` selects Docker, the Free plan, Frankfurt, and `GET /api/health`.
5. Fill the secrets the blueprint asks for. Do not leave them blank:

   | Variable | Value |
   | --- | --- |
   | `VAPID_PUBLIC_KEY` | from `npm run vapid` |
   | `VAPID_PRIVATE_KEY` | from `npm run vapid` |
   | `VAPID_SUBJECT` | `mailto:you@example.com` |
   | `CRON_SECRET` | long random string |
   | `TURSO_DATABASE_URL` | `libsql://...turso.io` |
   | `TURSO_AUTH_TOKEN` | Turso token |

   `SCHEDULER_ENABLED=false` is already in `render.yaml`. Do not set a disk or `DATABASE_PATH`.
6. Wait until the deploy is live. Open `https://<name>.onrender.com/api/health` and expect `{"ok":true,...}`.
7. Sign up at [cron-job.org](https://cron-job.org) with email. No card. **Create cronjob**:
   - Title: `Ne propusti tick`
   - URL: `https://<name>.onrender.com/api/cron/tick`
   - Schedule: every minute (`* * * * *`)
   - Request method: **POST**
   - Timeout: **30 seconds** (a cold Render start can be slow; a timed-out retry is safe)
   - Header: `Authorization` = `Bearer <the same CRON_SECRET>`
   - Body: empty
   - Enabled: yes
8. After a minute the job history should show HTTP 200 and a JSON body with `sent`. HTTP 401 means the secret or the header does not match.
9. On the phone, open the same URL, choose a 4–6 digit PIN, finish onboarding, and allow notifications. The PIN is stored in Turso. It is not an environment variable.

Rows include `user_id` (default `local`) so a later login can scope data without a schema change. There is still exactly one user.
