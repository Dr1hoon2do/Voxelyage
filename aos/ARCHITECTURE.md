# Line Wars (aos) - architecture

Build: `cd aos && node build.mjs` bundles `src/main.js` (ES modules, esbuild) into one `dist/index.html` (`src/template.html` + gz model assets).
Entry `src/main.js` registers heroes (`heroes/index.js`) and calls `game.boot()`.

## Folders

| Folder | Role |
|---|---|
| `core/` | `Game` (state, world, systems, loop, newGame/boot/toMenu), `GameLoop` (tick/frame), `state.js` (`G` = game state, `ST` = shared mutable UI/stat flags), `aosHook.js` (`window.__aos` for tools) |
| `world/` | `World` (units/towers/nexus accessors, spatial queries, `clear`, dead-minion reaping), `Queries.js` (nearestFoe, foesRect, ...) |
| `systems/` | Simulation systems with `update(dt)`: `WaveSystem`, `UnitSystem`, `ProjectileSystem`, `FxSystem`; frame systems `VisualSystem`, `CameraSystem` |
| `units/` | Unit data/behaviour: `Unit` (mkUnit, separation), `Hero` (levels, stats `recalc`, `updateHero`), `Minion`, `Structure` (tower/nexus), `StatusEffects` (slow/stun/root/shield ticks) |
| `combat/` | `Combat` (damage, death/xp/gold, endGame), `Attack` (basic attacks + on-hit), `Projectiles` (move/explode) |
| `heroes/` | One file per hero (`vanguard.js`, `beta.js`, `harin.js`: def data, skills, passive, bot tree hooks), `harinKit.js` (slime/link helpers), `Skills.js` (castSkill, aiming, recall), `registry.js` (`HERO_DEFS`, `HERO_KEYS`; leaf, no cycles), `index.js` (fills registry) |
| `items/` | `items.js` (ITEMS data + recipes), `Inventory.js` (6 slots, buy/sell/quote, start items) |
| `ai/` | `BotController` (per-hero tick), `bt.js` (behaviour-tree core: Sel/Seq/Par/Cond/Act/Mode...), `Blackboard.js` (botSense), `UtilityLayer.js`, `ThreatMap.js`, `CombatTree`/`LaneTree`/`SurvivalTree`/`RootTree`, `heroTreeKit.js` + `waveClear.js` (hero tree helpers), `BotActions.js` (move/buy/plan), `difficulty.js` |
| `render/` | `Renderer` (three.js renderer/scene/camera/light/quality/resize, singleton `gfx`), `assets.js` (model loading), `RigFactory.js` (rigs, VRM retarget), `Poses.js`, `WorldBuilder.js` (terrain), `Fx.js` (particles/decals/floaters), `UICanvas.js` (`OverlayRenderer`: bars, floaters, minimap) |
| `ui/` | `InputController` (joystick, skill buttons, aim, tap-lock, keyboard), `Hud`, `ShopUI`, `MenuUI`, `AimIndicator` |
| `util/` | `constants`, `math`, `dom`, `audio` (SND) |

## Tick order

`GameLoop.tick(dt)` (also `window.__aos.update`): if `G.over` dt*=0.4; `G.t += dt`; then systems in the order set in `Game`'s constructor:

1. `WaveSystem` - wave timer, spawn queue -> minions
2. `UnitSystem` - per unit: status ticks; hero: `BotController.update` (bots only) then `updateHero`; minion; structure; then hero `gtick` hooks, dead heroes, separation/bounds
3. `ProjectileSystem`
4. `World` - reaps dead minions
5. `FxSystem` - particles/decals/floaters, camera shake decay

`GameLoop.simStep(dt)` = `InputController.update()` + `tick(dt)`; `step(seconds)` (= `__aos.stepSim`) loops simStep then syncs visuals.
`GameLoop.frame(now)` (requestAnimationFrame): if running and not paused `simStep`; frame systems `Visual -> Camera -> Aim -> Hud`; `gfx.render()`; `OverlayRenderer.draw()`; fps/quality governor.
The bot call is deliberately inside `UnitSystem` (interleaved before each hero's update): splitting it into its own system changes results.

## How to add things

- Hero: copy `heroes/vanguard.js` (def: `base` stats, `sk` [Q,W,E,R], `passive`, `bot`, optional `gtick`; then `tree = { override, skills, push, escape, clear }`), export the const, register it in `heroes/index.js` and add the key to `HERO_KEYS` in `heroes/registry.js`. Use model `soldier`/`xbot`/`girl` (see `RigFactory.buildHeroRig`).
- Item: add an `I(id, name, icon, tier, from[], stats, passive, cost)` line in `items/items.js` (cost is derived from stats if omitted); recipes come from `from`. Item hooks live next to `recalc`/`doAttack`.
- System: create `systems/FooSystem.js` with `constructor(game)` and `update(dt)`; add it to `loop.addSim(...)` (or `addFrame` with `update(dt, paused)`) in `core/Game.js` at the position that defines its order.
- Test hook: add the symbol to `core/aosHook.js`.

## Notes

- `G` (game state) stays a shared object so tools can read/write it; classes receive `game` and use `game.state`. Most gameplay logic remains module-level functions that read `G`; classes (Game, GameLoop, World, systems, Renderer, UI controllers) orchestrate them.
- Avoid import cycles that touch top-level evaluation: hero files and behaviour-tree consts are evaluated at import time; modules they import must not import `heroes/index.js` (use `heroes/registry.js`).
- Tools: `tools/bt-scenarios.js`, `tools/bt-bench.js`, `tools/determinism.js` (seeded old-vs-new build state comparison), `tools/smoke.js` (page load + 900x420 screenshot).
