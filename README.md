# FTA: Fridah Theft Auto

An original open-world driving-and-crime sandbox that runs entirely in the browser. You get a procedurally generated coastal city, stealable cars, a five-mission story, a wanted system with police pursuit, pedestrians, weapons, a day/night cycle and a synthesised soundtrack — no downloads, no plugins, no server.

![Sunset over Fridah Bay](docs/screenshots/01-sunset.jpg)

> **FTA is an original game.** It is not affiliated with, endorsed by, or derived from Rockstar Games or the *Grand Theft Auto* series. All code, models, textures and audio in this repository are generated procedurally by the game itself.

---

## Play it

**Play it in the browser right now:** <https://morisloki05-dot.github.io/FTA-Fridah-Theft-Auto/>

**Option 1 — one file, zero setup.** Download [`FTA-Fridah-Theft-Auto-v1.2.0.html`](https://github.com/morisloki05-dot/FTA-Fridah-Theft-Auto/releases/download/v1.2.0/FTA-Fridah-Theft-Auto-v1.2.0.html) (or the copy in [`dist/`](dist/FTA-Fridah-Theft-Auto.html)) and double-click it. Everything — engine, models, textures, audio — is embedded in that single ~625 KB file, so it works offline.

**Option 2 — from the repo.** Clone it and open `index.html` in a browser. No build step is required because the compiled bundle is committed in `dist/`.

**Option 3 — local server.** `npm run serve` and open <http://localhost:8000>.

Every version is archived on the [releases page](https://github.com/morisloki05-dot/FTA-Fridah-Theft-Auto/releases), and the game is listed in the [Fridah Game Storage](https://github.com/morisloki05-dot/fridah-game-storage) catalog.

Desktop Chrome, Edge, Firefox or Safari recommended. Touch controls appear automatically on phones and tablets.

---

## Controls

| Action | Keyboard / Mouse | Touch |
| --- | --- | --- |
| Move / drive | `W` `A` `S` `D` or arrows | Left joystick |
| Look around | Mouse (click to lock the pointer) | Drag |
| Fire / punch | Left click | FIRE |
| Sprint | `Shift` | RUN |
| Jump / handbrake | `Space` | — |
| Enter / exit vehicle | `E` or `F` | USE |
| Switch weapon | `1` `2` `3`, `Q` | — |
| Reload | `R` | — |
| Horn | `H` | — |
| Camera distance | `C` | — |
| Enlarge minimap | `M` | — |
| Pause | `Esc` | — |

Gamepads are supported too: left stick to move, right stick to look, `RT` to fire.

---

## What's in the city

![Downtown](docs/screenshots/02-downtown.jpg)

- **A hand-built generator, not a map file.** Eleven roads by eleven roads of blocks, split into downtown towers, midtown offices, suburbs, warehouses and parks. Every building gets its own facade tint, lit-window pattern and rooftop clutter.
- **Five mission chain.** *Welcome to Fridah* → *Express Delivery* → *No Witnesses* → *Heat* → *The Big Score*. Gold beams and diamonds mark objectives; the minimap shows them at the rim when they are out of range.
- **Driving that feels like driving.** Velocity is split into longitudinal and lateral components, so the handbrake breaks traction and the car drifts. Collisions use three sample circles along the body, damage the car and kick the camera.
- **Wanted system.** Stealing a car, hitting a pedestrian or firing a weapon raises your heat. Police cars spawn on nearby roads and chase; at three stars officers get out on foot and shoot. Break line of sight for long enough and the heat cools off.
- **Weapons.** Fists, pistol and SMG with hitscan raycasts, tracers, sparks, magazines and reloading. Ammo, health, armour and cash pickups rotate in the world.
- **Living streets.** Instanced pedestrians wander the pavements, panic when you draw a weapon, and get flung by cars. Traffic drives the grid and turns at junctions.
- **Fourteen original vehicle classes.** Pony Hatch, Meridian, Vesper Coupe, Vandal 440, Volante, Vulcano GT, Colossus, Buckshot pickup, Courier van, Metro Line bus, Regent Stretch limousine, Fridah Cab taxi, Patrol Interceptor police cruiser and Mammoth Hauler box truck each have distinct proportions, handling, colors and body details. Rare supercars and limousines are parked around the plaza, while traffic is weighted by class.
- **Cinematic realism pass.** High-quality mode now uses physically based road, facade, vehicle and wheel materials, automotive clear-coat highlights, sharper 4K-class shadow maps, higher display density, and rounded original human silhouettes for the protagonist and crowd.
- **Day/night.** A six-minute cycle drives the sun, a gradient sky shader, fog, window emissives, street lamps and stars.
- **Sound without assets.** The synthwave soundtrack, engine note, sirens, gunshots, crashes and UI blips are all synthesised live with the Web Audio API.

![Night chase](docs/screenshots/03-chase.jpg)

---

## Project layout

```
index.html            HUD, menus and styling
src/
  main.js             game loop, camera, state machine, save/load
  world.js            city generation, textures, lighting, minimap
  entities.js         car physics and models, pedestrians, police AI
  player.js           on-foot controller, car entry, character rig
  weapons.js          weapons, hitscan combat, pickups
  missions.js         mission chain and objective logic
  hud.js              minimap rendering, notifications, menus
  input.js            keyboard, mouse, touch and gamepad
  audio.js            procedural music and sound effects
  utils.js            maths, spatial hash, collision helpers
dist/                 compiled bundle + single-file build
docs/screenshots/     images used in this README
test/                 headless smoke, scene and end-to-end tests
```

## Building from source

```bash
npm install
npm run build      # bundles src/ -> dist/game.js and dist/FTA-Fridah-Theft-Auto.html
npm run watch      # rebuild on change, with source maps
```

Requirements: Node 18+. The only runtime dependency is [three.js](https://threejs.org/); the only build tool is esbuild.

## Testing

```bash
npm test           # boots the game in headless Chromium and checks for errors
npm run test:e2e   # plays a mission, saves, reloads, shoots, crashes a car
```

The tests drive the simulation deterministically, so they also work in environments where `requestAnimationFrame` is throttled.

## How it is put together

Everything static is merged. The whole skyline is five draw calls (one per facade style plus roofs), all pedestrians are one instanced mesh, and the entire city's collision data lives in a uniform spatial hash. A full frame is typically **40–80 draw calls and under 40,000 triangles**, which is why it runs smoothly on integrated graphics.

The city is deterministic in layout but seeded randomly per session, so every new game is a slightly different Fridah City.

## Roadmap ideas

- More vehicles: bikes, boats along the bay, a helicopter.
- Property purchases and a garage to store stolen cars.
- A wanted-level radio scanner with dispatch chatter.
- Replay/ghost mode for delivery runs.

## License

MIT — see [LICENSE](LICENSE). Use it, fork it, build on it.
