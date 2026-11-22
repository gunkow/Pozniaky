# Hosting and analytics

[The game](https://poznyaky-game.pages.dev/) runs on Cloudflare Pages. After this version is released, the build will send gameplay events to `/api/events`, and a Pages Function will write them to the `events` table in the `poz-events` D1 database.

## Recorded events

In a release build, the game starts sending events when the player clicks «Полетіли» (Let's go). Events have a random session ID generated for each page load. If a request fails, the game continues and the event may be lost.

| Event | Trigger | Fields |
| --- | --- | --- |
| `game_started` | First game start on the open page | `character`, `country`, `device_type`, `ip_address` |
| `play_time` | Every 30 seconds of active play and when the game is paused or the tab is hidden or closed | `active_seconds` since the previous report |
| `night_started` | A night wave starts, including when triggered with N | `wave` |
| `night_completed` | The all-clear sounds, including when no Shaheds were shot down during the wave | `wave`, `shot_down` during that wave |
| `day_started` | The next day starts after the all-clear | `wave` of the completed wave |
| `drone_destroyed` | The game records a Shahed as shot down | `source` |
| `turret_entered` | The player successfully enters a turret | `wave`, `entry` |

To count sessions that reached night or the all-clear, count distinct `session_id` values for the corresponding event. For the total number of drones shot down, count `drone_destroyed` events. The `shot_down` field in `night_completed` contains the wave total, so these values should not be added together.

Cloudflare determines the country and full connection IP address. Device type is estimated from browser headers as `desktop`, `mobile`, `tablet` or `unknown`. These fields are stored only in `game_started`. The full `User-Agent` is not written to D1. See [Cloudflare metadata](https://developers.cloudflare.com/workers/runtime-apis/request/#incomingrequestcfproperties) and the [IP header](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip).

## Release preparation

1. In the Cloudflare Pages project `poznyaky-game`, add a production D1 binding named `POZ_DB` to `poz-events`. Use a separate local database for local checks. See [Pages Functions bindings](https://developers.cloudflare.com/pages/functions/bindings/#d1-databases).
2. From the repository root, run `wrangler d1 migrations apply poz-events --remote` with a Wrangler configuration containing the D1 binding. Migrations preserve existing records. New fields remain empty for old events. See [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/).
3. From the repository root, run `npm run build`, then `wrangler pages deploy dist --project-name poznyaky-game --branch main` so Wrangler also includes `functions/`.
4. On the public site, click «Полетіли», play and pause the game. Check D1 for `game_started` and `play_time` events with the same `session_id`.
