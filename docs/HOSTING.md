# Публікація гри й аналітика

[Гра](https://poznyaky-game.pages.dev/) працює на Cloudflare Pages. Після релізу цієї версії збірка надсилатиме ігрові події до `/api/events`, а Pages Function записуватиме їх у таблицю `events` бази D1 `poz-events`.

## Що записуємо

У релізній збірці гра починає надсилати події після натискання «Полетіли». Події мають випадковий ID сесії, який генерується заново для кожної сторінки. Якщо запит не дійшов, гра продовжується, а подія може загубитися.

| Подія | Коли спрацьовує | Поля |
| --- | --- | --- |
| `game_started` | Перший старт гри на відкритій сторінці | `character`, `country`, `device_type`, `ip_address` |
| `play_time` | Кожні 30 секунд активної гри та при паузі, приховуванні або закритті вкладки | `active_seconds` з попереднього звіту |
| `night_started` | Починається нічна хвиля, зокрема після клавіші N | `wave` |
| `night_completed` | Лунає відбій, зокрема якщо за хвилю збито нуль шахедів | `wave`, `shot_down` за цю хвилю |
| `day_started` | Після відбою почався наступний день | `wave` завершеної хвилі |
| `drone_destroyed` | Гра зарахувала збиття шахеда | `source` |
| `turret_entered` | Успішна посадка за турель | `wave`, `entry` |

Щоб порахувати, скільки сесій дійшли до ночі або відбою, рахуйте різні `session_id` за відповідною подією. Для загальної кількості збиттів рахуйте `drone_destroyed`. Поле `shot_down` у відбої містить підсумок хвилі, тож ці значення не додають одне до одного.

Країну й повний IP підключення визначає Cloudflare. Тип пристрою визначаємо за заголовками браузера як `desktop`, `mobile`, `tablet` або `unknown`. Це приблизна класифікація. Зберігаємо ці поля тільки в `game_started`. Повний `User-Agent` у D1 не пишемо. [Метадані Cloudflare](https://developers.cloudflare.com/workers/runtime-apis/request/#incomingrequestcfproperties) · [Заголовок IP](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip)

## Підготовка релізу

1. У проєкті Cloudflare Pages `poznyaky-game` додайте прив’язку D1 `POZ_DB` до `poz-events` для production. Для локальної перевірки використовуйте окрему локальну базу. [Прив’язки Pages Functions](https://developers.cloudflare.com/pages/functions/bindings/#d1-databases)
2. З кореня репозиторію застосуйте `wrangler d1 migrations apply poz-events --remote` з конфігурацією Wrangler, яка містить прив’язку D1. Міграції зберігають наявні записи. Нові поля для старих подій лишаються порожніми. [Міграції D1](https://developers.cloudflare.com/d1/reference/migrations/)
3. Виконайте `npm run build`, а потім `wrangler pages deploy dist --project-name poznyaky-game --branch main` із кореня репозиторію, щоб Wrangler включив також `functions/`.
4. На публічному сайті натисніть «Полетіли», пограйте й поставте гру на паузу. Перевірте `game_started` і `play_time` з одним `session_id` у D1.
