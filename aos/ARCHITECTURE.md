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
| `items/` | `items.js` (ITEMS data + recipes), `Inventory.js` (6 slots, buy/sell/quote, start items, `invSum`), `ItemFx.js` (legend effect hooks) |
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
- Item: add an `I(id, name, icon, tier, from[], stats, passive, cost, meta)` line in `items/items.js`; recipes come from `from`. Hooks: stat keys are summed by `invSum` and applied in `Hero.recalc`; legend effects see below.

## Items

Tiers: `start` (3 Doran items), `basic` (10, stats only), `epic` (13, two basics or start item + basic), `legend` (22), boots (`boots1` -> `boots2`, move speed does not stack). Buying consumes owned components recursively and charges the difference; sell = 70%.
- Basic ids: ingot feather vest cloak fruit shard orb moss spring glass. Epic cost is `from` sum x1.2 (clamped 450-700), legend x1.35 (clamped 1400-2000) unless given. A legend's stats are the sum of its components (override with the `stats` arg); `meta` = `{ pos, sub, sit }` (position main/sub, situation line/combat/survival), shown as tags and shop filters (`pos:`/`sit:` in `ShopUI.SHOP_FILTERS`).
- Stats added: `mr` (magic resist, `Hero.recalc` -> `h.mr`), `magicPen` (fraction of target mr ignored by `damage` with `opt.type:'magic'`, cap 60%), `cdr` (cooldown haste points, cooldown = cd*100/(100+cdr), uncapped, applied in `skCd` when a cooldown starts), `hsp` (shield/heal power, used by `ItemFx.gainShield/healU` and Harin heals).
- Legend effects: `recalc` sets `h.fx[id]=1` for owned legends (`h.fxN` count, so heroes without legends pay nothing). `ItemFx.js` hooks: `itemPre` (inside `damage`, before mitigation: wall -20%, armor shred), `itemHit` (after damage: on-hit/skill-hit/hurt effects), `itemCast` (from `castSkill` fire), `itemKill` (minion kill in `die`), `itemTick` (per hero in `updateHero`: auras, stacking AS/armor/AP buffs), `burnTick` (from `tickStatus`). Extra damage from effects passes `opt.fx=1` (no recursion/stacking), silent ticks `opt.quiet`.
- Bot builds are `build` arrays in `heroes/*.js` (`BotActions.botPlan` buys in order; components first when expensive); vanguard/beta/harin reach a legend by ~12 min.
- Tests: `tools/bt-scenarios.js` item-* scenarios (recipes/sell, graph + shop tabs, cdr, mr/magicPen, per-legend effects, legend smoke, bot builds).
- System: create `systems/FooSystem.js` with `constructor(game)` and `update(dt)`; add it to `loop.addSim(...)` (or `addFrame` with `update(dt, paused)`) in `core/Game.js` at the position that defines its order.
- Test hook: add the symbol to `core/aosHook.js`.

## Notes

- `G` (game state) stays a shared object so tools can read/write it; classes receive `game` and use `game.state`. Most gameplay logic remains module-level functions that read `G`; classes (Game, GameLoop, World, systems, Renderer, UI controllers) orchestrate them.
- Avoid import cycles that touch top-level evaluation: hero files and behaviour-tree consts are evaluated at import time; modules they import must not import `heroes/index.js` (use `heroes/registry.js`).
- Tools: `tools/bt-scenarios.js`, `tools/bt-bench.js`, `tools/determinism.js` (seeded old-vs-new build state comparison), `tools/smoke.js` (page load + 900x420 screenshot).
