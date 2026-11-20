# POZ

POZ is a browser game set in Pozniaky, Kyiv, built with Vite, Three.js and Rapier. Player-facing text is Ukrainian.

## Start here

- Check `git status --short`. Parallel tasks may share the checkout. Stage only changes for this task. Commit completed substantial work.
- Run `npm run dev` and use Vite's printed `Local:` URL. For browser repros, `window.__POZ__` in `src/main.js` exposes `snapshot()`, `setCharacter()`, `teleport()`, `look()`, `triggerNight()` and `step()`.
- For a clear edit request, make the change and verify it. For an ideas or design request, describe what the player would do and see, and wait for a choice when it changes the interaction.

## Game concepts and names

The game pairs a recognizable Pozniaky street-level world with playful aerial movement and neighborhood absurdity. Judge movement by what the player can aim at, how motion carries through an action and what the camera makes readable.

These are the terms used in requests and in the game. Use the matching code below to confirm the current behavior and tuning.

| Terms in requests | Meaning in POZ |
| --- | --- |
| Юля, Юлія, коса · Віталій, Кличко, бинти · Лера, вудочка, ліска, лєска | Three playable characters: `hero` uses her braid, `boxer` uses wrist wraps, `lera` uses a rod and line. The tool affects the visible pose and tether origin. |
| Зачіп, розгойдування, підтягування, рогатка, катапульта | Attach, gain speed swinging, reel in and carry momentum when released. “Рогатка” refers to a tether launch. Use context for “катапульта”, which can also refer to the turret exit or a locker launch. |
| Біг по стіні, залізти на дах | Running along a wall, climbing it and pulling over a ledge are adjacent traversal modes. Check which transition the request describes. |
| Олень, молоко, ріст, третій розмір, риба | Completed milking grows the player. Catching lake fish shrinks the player. “Третій розмір” counts the starting size as the first stage: two completed milkings unlock knocking down trees on foot via `milkedCount`. Size and milking count can diverge. |
| Ловити шахеда, леска по шахеду | An airborne tether using `droneLine`. Its aim and pull interact with the player's other tethers, player size and the drone's state. Lake fishing has its own cast, bite and catch flow. |
| ТЦК, патруль, схопив за ногу | Daytime patrol pursuit, grasp and escape. An undersized player can be pursued without being caught. Forced night duty uses a turret lock in defense. |
| Ніч, сутінки, тривога, відбій, Мегашахед | The defense cycle, its lighting/audio signals and the final large enemy. “Зроби світліше вночі” can refer to scene lighting, while wave timing lives in defense. |
| Турель, башта, Шершень, Мавік, Перун, банка, пачки | The roof turret is a player station. “Шершень” is the compact combat seeker drone (starts at 1, +1 per 3 bundles or 3 regular Shaheds, +2 per red MegaShahed; called “Мавік” and “Перун” in older code/tests). The donation jar collects hryvnia bundles for drone stock. |
| Трамвай-Змій, літаючий трамвай, електрохлист, короп | Trams follow a route at staggered stages, can be boarded and piloted, and have an electric whip. The older flying carp was their predecessor. When a request mentions both, keep the requested entities explicit. |
| Вікна говорять, Паноптикон, «бігуща строка» | Contextual messages drawn by glowing facade windows. Check which building is visible and whether the text reads from the player's camera. |
| Поштомат, Комірка №12, пневмопошта | A neighborhood prop with an interaction that launches the player from a destination locker at Урлівська, 4. Check both prop placement and the exit. |
| Жандарка, Григоренка 12/14, P1/P2, карта | Жандарка is the lake and waterfront area. Григоренка 12 is the spawn area. P1/P2 refer to district coverage. For “карта”, use context to resolve HUD size, minimap zoom and geographic extent. |

## Where to start

Pick the relevant row. Search the named symbols, read the relevant ranges and follow the affected callers and tests.

| Task | Code | Tests in `tests/<name>.test.mjs` |
| --- | --- | --- |
| Movement, parkour, grapple, fishing | `src/player/traversal.js` (`update`, `afterStep`), `src/input.js`, poses in `src/characters/hero.js` | `traversal`, `parkour`, `fishing`, `drone-fishing` |
| Night cycle, turrets, drones | `src/defense/index.js` (`beforeStep`, `startNightWave`, `getState`), events in `src/main.js` | `defense`, `drone-fishing` |
| Sky tram | `createSkyTram()` in `src/world/sky-tram.js`, `interactTram()` in `traversal.js`, hits in `defense/index.js`, hints in `hud.js` | `sky-tram`, `defense`, `hud` |
| Deer, growth, cars, patrol | `src/life/{deer,parked-cars,patrol}.js`, player scale in `traversal.js`, breakables in `src/physics/destructibles.js` | `deer`, `car-hits`, `patrol`, `destructibles` |
| Map, landmarks, facades, talking windows | `public/data/poz.json`, `src/world/{city,places,facades,window-lighting}.js` | `world`, `places`, `facades`, `window-lighting` |
| Character models, rigs and poses | Sources in `assets-source/` and `scripts/build-{hero,boxer,lera}.py`. `src/characters/hero.js` loads `public/assets/characters/*.glb` and animates the rig. | `hero`, `sculpted-hero`, `boxer-model`, `lera` |
| HUD, hints, camera, quality, audio | `src/ui/{hud,hints}.js` (`SPOT_CALLOUTS`, `actionHints`, `crosshairHint`), `src/style.css`, `src/camera.js`, `setQuality()` in `src/main.js`, `src/audio/sound.js` | `hud`, `camera` |

## Hint types

HUD hints are split by purpose and lifetime (`HINT_TYPES` and `SPOT_CALLOUTS` in `src/ui/hints.js`, rendered by `src/ui/hud.js` and `src/style.css`):

| Hint type | Element / helper | Trigger and purpose |
| --- | --- | --- |
| Event spot callout (`spotCallout`, «підсвітка івенту») | `#deer-spot-marker`, `#tram-spot-marker`, `#patrol-spot-marker` via `SPOT_CALLOUTS` and `hud.signal()` | One-time 3-blink floating card projected in 3D above the target or hero on first encounter (`deerSpot` first deer sight, `tramSpot` first Sky Tram sight, `patrolSpot` first ТЦК grab flashing above the hero). |
| Contextual action stack (`actionList`) | `#actions` via `actionHints()` | Live key + label stack under the top-right dashboard for currently available parkour, tether, fishing, hand-drone, tram or turret actions. |
| Crosshair pill (`crosshair`) | `#crosshair-hint` via `crosshairHint()` | Compact immediate prompt below the center reticle for aim-dependent actions (wall attach/climb/mantle, lake or Shahed line state, tram boost, friendly-fire `tramWarn`). |
| Nearby interaction (`interaction`) | `#interaction` | Bottom-center `E — ...` prompt for world stations and NPCs (turret, Sky Tram board/call, car, deer milking, parcel locker, pigeon feeder). |
| Patrol status & struggle meter (`patrolMeter`) | `#patrol-panel`, `#patrol-grip` via `hud.updatePatrol()` | Bottom panel showing ТЦК pursuit/van distance and live tether/struggle break progress while grabbed. |
| Transient banners (`banner`) | `#toast` (`hud.toast()`), `#mega-alert` (`hud.signal('megaShahed')`) | Short outcome/status messages at the bottom and full-width boss alert at night. |

## Runtime and checks

- `src/main.js` owns the single Rapier world and interaction priority. `src/runtime.js` sets the physics step to 1/60 s. Preserve the order around `world.step()` and clear input edges after stepping.
- Reproduce gameplay bugs with the smallest relevant scenario. Start with a focused check such as `node --test tests/hud.test.mjs`. Run `npm run build` for runtime or asset changes and `npm test` for broad changes. Summarize long test output. Compare failures with the same base before calling them pre-existing.
- Check visible changes in the running game when possible. Use the shipped GLB for character measurements and verify its rig and poses after re-export. Report what you checked and whether you played the scenario.
- Use code and tests for current behavior. For a change to the intended player experience, read `Досвід гравця` in `docs/SPEC.md`. For geographic scope and landmark placement, read the relevant section of `docs/COVERAGE.md`. For new external assets, check `docs/SOURCES.md` for provenance. Read the relevant section in the same turn before acting.
