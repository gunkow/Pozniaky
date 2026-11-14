# Межі першого робочого зрізу

```text
OSM + карта користувача ──► public/data/poz.json ──► world/city.js
Blender + референс ──────► public/assets/characters ──► characters/hero.js
Ввід ──► player/traversal.js ──► Rapier ──► персонаж + камера + звук + HUD
```

## Папки

`src/world/` — географія та геометрія; `src/player/` — фізичне пересування; `src/characters/` — зовнішність і анімація; `src/life/` — мешканці, птахи, транспорт; `src/ui/` — ігровий інтерфейс; `src/audio/` — звук. `assets-source/` зберігає Blender-джерела, `public/assets/` — ігрові експорти, `scripts/` — відтворювана підготовка, `tests/` — невеликі перевірки поведінки. `.local/` містить локальні логи/рендери/стан квоти й не входить у Git.

## Узгоджений JavaScript API

Одиниці — метри, вісь Y вгору, світові X на схід, Z на південь. Імпорти Three.js у модулях звичайні: `import * as THREE from 'three'`. Один `RAPIER.World`, один фізичний крок 1/60 с; координатор викликає `traversal.update(dt)`, `world.step()`, `traversal.afterStep(dt)`, потім візуальне оновлення та рендер.

### Район — `src/world/city.js`

`await createCity({ scene, world, RAPIER, quality = 'high' })` повертає:

- `group`: Three.Group; `buildings`: масив `{ id, center: Vector3, height, footprint: [[x,z]], mesh, address?, priority? }`; центр на рівні землі.
- `colliderBuildings`: Map від числового collider.handle до building; `anchorPoints`: Vector3[] на дахах/фасадах; `spawn`: Vector3 центра капсули, на доступному даху/майданчику.
- `roads`: масив `{ points: [[x,z]], width, name?, type? }`; `paths`: масив `{ points: [[x,z]] }`; `waterAreas`: масив `{ points: [[x,z]], name? }`.
- `bounds`: `{ minX, maxX, minZ, maxZ }`; `landmarks`: `{ label, position: Vector3 }[]`; `origin`: `{ lon, lat }`.
- `update(dt, playerPosition)` та `dispose()`.

Статичні колайдери будівель належать `world`; `colliderBuildings` потрібен для зачепів. Опора й колайдер мають відповідати видимій геометрії. Низький draw-call budget: спільні матеріали, batch/instancing, LOD. Якщо geometry імпортується з JSON, повторно не завантажувати мережу під час гри.

### Персонаж — `src/characters/hero.js`

`await createHero({ scene, character = 'hero' })` повертає `{ root, update(dt, state), getBraidOrigin(targetVector3), setVisible(value), dispose() }`. `character` — `'hero'` або `'boxer'`; обидві моделі завантажуються один раз, активною є одна.

`root` має локальні стопи на Y=0 і дивиться по +Z. `update` ставить root на `state.position.y - state.halfHeight` (центр капсули), повертає за `state.heading`. `state` містить `character`, `halfHeight`, `position`, `velocity` (Vector3), `heading`, `speed`, `mode` ('ground'/'air'/'swing'/'pull'/'wallrun'/'mantle'), `grounded`, `anchor` (Vector3|null), `ropeLength`, `landImpact` (number). Вінець і довга коса анімуються в цьому модулі; якщо є anchor, видно три переплетені пасма до опори. Боксер має одну пласку стрічку з правого передпліччя, захисну стійку вільної руки й повільніше відновлення після приземлення. Приховування моделі прибирає її трос і попередню опору. Для обох персонажів є процедурний fallback, якщо GLB не завантажився.

### Рух — `src/player/traversal.js`

`createTraversal({ world, RAPIER, camera, scene, city, input, character = 'hero' })` повертає `{ body, collider, state, update(dt), afterStep(dt), reset(position?), dispose() }`.

`input = { keys: Set<string>, pressed: Set<string>, buttons: Set<number>, pointerLocked: boolean, yaw: number, pitch: number }`. Клавіші — DOM `event.code`; `pressed` очищається координатором ПІСЛЯ всіх фіксованих кроків кадру. `buttons` — 0 ліва, 2 права. Перший старт гри обробляє координатор. Камера налаштовується окремо; для напряму зачепу можна читати camera. `state` використовує поля, описані вище, та може додати `candidateAnchor`, `message` для HUD. Активний персонаж має одну капсулу з CCD: 2,1 м / радіус 0,35 м для героїні; 2,45 м / 0,43 м для боксера. Перед кроком перевіряється шлях капсули, зберігаючи рух уздовж поверхонь; `landImpact` зберігає швидкість падіння до обмеження зіткненням. Перемикання в `main.js` зупиняє гру, прибирає попереднє фізичне тіло й створює нове на стартовому даху. Інваріанти — одна фізика, інерція на відпусканні, відсутність зачепів через стіни, стабільність кроку.

### Перехожі — `src/life/people.js`

`createLife` отримує `world` і `RAPIER`. На кожному фізичному кроці координатор викликає `life.beforeStep(dt, player)` перед рухом і `life.afterStep(dt, player)` після кроку Rapier; після телепорту або reset — `life.resetPlayer()`. Перевірка охоплює весь шлях обох капсул у 3D. Після удару тимчасове фізичне тіло взаємодіє з містом, а власна група зіткнень не блокує героя чи його зачеп. Після відновлення людина без стрибка повертається на маршрут; транспорт бачить її фактичну позицію. Рендер натовпу зібраний у спільні instanced meshes.

## Художній напрям та UI

Весь екран — гра. На старті видно героїню, впізнаваний горизонт і коротку кнопку «Полетіли». Невеликий HUD не закриває район: локація вгорі ліворуч, швидкість/стан коси внизу праворуч, мінікарта внизу ліворуч, керування компактним рядком. Пауза — легкий шар над світом. Інтерфейс українською.

Палітра: небо `#bddce4`, міський синій `#244e63`, волосся/акцент `#d7b66e`, листя `#52764e`, світлий комір `#eee8d8`, асфальт `#697279`. Шрифт — локальний Avenir Next / Segoe UI для чіткого HUD. Принцип — район і коса привертають увагу; декоративних dashboard-карток немає. Реальні фасадні ритми, дахи, балкони й каштани важливіші за кількість випадкових предметів.

## Паралельна робота першої ітерації

Район: `src/world/**`, `scripts/import-osm.py`, `public/data/**`, `tests/world.test.mjs`. Персонаж: `src/characters/**`, `scripts/build-hero.py`, `assets-source/hero/**`, `public/assets/characters/**`, `tests/hero.test.mjs`. Рух: `src/player/**`, `tests/traversal.test.mjs`. Координатор: app entry, UI, життя, звук, інтеграція, документація, перевірка й коміти.
