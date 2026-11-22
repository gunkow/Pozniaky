# ПОЗНЯКИ: Висока напруга

POZ is a Ukrainian-language 3D browser game set in Pozniaky, Kyiv. Yulia and her braid, Vitalii with his boxing wraps, and Lera with her fishing rod swing between apartment towers. Explore the neighborhood by day and defend it when the air raid begins at night.

[Play POZ](https://poznyaky-game.pages.dev/)

## Run locally

```sh
npm install
npm run dev
```

Open the `Local:` address printed by Vite. Choose a character at the start or in the pause menu. Changing characters returns you to the starting point near 12 Hryhorenka Avenue.

- `WASD` moves, `Space` jumps, and holding the left mouse button attaches a tether. Move the mouse to look around and use the scroll wheel to change the camera distance. If the browser has not captured the pointer, hold the middle mouse button to look around.
- `E` interacts when prompted, `R` returns to the start, `N` starts a night wave, and `Esc` pauses. The HUD shows controls for the current situation. The main controls are also listed in the neighborhood guide in the pause menu.

The game uses Three.js and Rapier. Blender is used to prepare original models. To check a production build locally, run `npm run build && npm run preview`. Run tests with `npm test` and `python3 -m unittest discover -s tests -p "test_*.py"`.

## Documentation

- [Code map and terminology for agents](AGENTS.md)
- [Game concept](docs/SPEC.md) and [runtime architecture](docs/ARCHITECTURE.md)
- [Neighborhood coverage map](docs/COVERAGE.md) and [improvement backlog](docs/BACKLOG.md)
- [Hosting and analytics](docs/HOSTING.md)
- [Previous iterations](docs/PROGRESS.md) and [initial geographic planning](docs/planning/SPEC.md)

Geodata © OpenStreetMap contributors, ODbL. Asset credits are listed in [Sources and assets](docs/SOURCES.md).
