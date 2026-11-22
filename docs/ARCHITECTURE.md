# POZ runtime architecture

`src/main.js` assembles the systems around one Three.js scene and one Rapier world. `src/runtime.js` accumulates fixed physics steps for each frame.

```mermaid
sequenceDiagram
    participant Frame as Frame
    participant Tick as Physics step
    participant World as Rapier
    participant View as Camera, HUD and rendering
    loop Accumulated steps during play
        Frame->>Tick: Handle E once if an interaction is available
        Tick->>Tick: City, life and defense before the step
        Tick->>Tick: Patrol or player movement
        Tick->>World: world.step()
        Tick->>Tick: Destruction, afterStep and patrol collisions
    end
    Frame->>Frame: Life, defense, atmosphere and sound during play
    Frame->>View: Player, neighborhood and defense state
```

## State and interactions

- In `render()`, the `E` action has the following priority: tram, defense, then neighborhood life. Presses in `input.pressed` are cleared after the frame's physics steps. The patrol can take over player movement during its step.
- `src/player/traversal.js` controls the player body and state. Character animation, the camera and the HUD read that state. Geometry, collider and attachment point must align. World coordinates are in meters, with Y up, X east and Z south.
- `src/defense/index.js` owns the night cycle and its gameplay state. `getState()` provides state for the HUD, atmosphere and sound. `onEvent` in `main.js` connects one-off signals to sound, the HUD and camera shake. `onMessage` passes messages to display to the player.

## Resetting and changing characters

- `reset()` returns the player to the starting point, resets input and the camera, and calls the necessary resets for the patrol, defense, fish, tram and neighborhood life.
- The game pauses when changing characters. `setCharacter()` hides the previous model, removes its physics body, creates a new controller and calls `reset()`. The pose, HUD and references in `window.__POZ__` are updated after the physics step.

## Data and assets

- The neighborhood is loaded from `public/data/poz.json`, prepared by `scripts/import-osm.py`. `src/world/city.js` creates world geometry and colliders.
- Model sources are in `assets-source/`. Blender scripts in `scripts/` create GLB files in `public/assets/characters/`, which are loaded by `src/characters/hero.js`.
- A guide to the relevant modules and tests is in [AGENTS.md](../AGENTS.md).
