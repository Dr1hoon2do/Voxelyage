# Line Wars (aos) - architecture

Build: `cd aos && node build.mjs` bundles `src/main.js` (ES modules, esbuild) into one `dist/index.html` (`src/template.html` + gz model assets).
Entry `src/main.js` registers heroes (`heroes/index.js`) and calls `game.boot()`.

## Folders

| Folder | Role |
|---|---|
| `core/` | `Game` (state, world, systems, loop, newGame/boot/toMenu), `GameLoop` (tick/frame), `state.js` (`G` = game state, `ST` = shared mutable UI/stat flags), `aosHook.js` (`window.__aos` for tools) |
| `world/` | `World` (units/towers/nexus accessors, spatial queries, lane/jungle helper delegates, `clear`, dead-minion reaping), `Queries.js` (nearestFoe, foesRect, ...), `Lane.js` (lane polyline `laneAt/projectToLane/laneProgress/laneDist`, `clampMap`, structure-chain/camp/monster queries) |
| `systems/` | Simulation systems with `update(dt)`: `WaveSystem`, `ObjectiveSystem` (jungle camp + inhibitor respawn), `UnitSystem`, `ProjectileSystem`, `FxSystem`; frame systems `VisualSystem`, `CameraSystem` |
| `units/` | Unit data/behaviour: `Unit` (mkUnit, separation), `Hero` (levels, stats `recalc`, `updateHero`), `Minion`, `Structure` (tower/inhibitor/nexus, built from `STRUCTS`), `Monster` (neutral jungle monsters, camps, meshes, `CAMP_LAYOUT`), `StatusEffects` (slow/stun/root/shield ticks) |
| `combat/` | `Combat` (damage, death/xp/gold, endGame), `Attack` (basic attacks + on-hit), `Projectiles` (move/explode) |
| `heroes/` | One file per hero (`vanguard.js`, `beta.js`, `harin.js`: def data, skills, passive, bot tree hooks), `harinKit.js` (slime/link helpers), `Skills.js` (castSkill, aiming, recall), `registry.js` (`HERO_DEFS`, `HERO_KEYS`; leaf, no cycles), `index.js` (fills registry) |
| `items/` | `items.js` (ITEMS data + recipes), `Inventory.js` (6 slots, buy/sell/quote, start items, `invSum`), `ItemFx.js` (legend effect hooks) |
| `ai/` | Bot AI, see 'Bot AI' below: `BotController` (one per bot hero = `h.bot`), `Perception` (blackboard), `Strategist` (goal utility), `Tactics` (per-goal behaviour trees), `Combat` (hero-vs-hero predicates/moves), `Jungle`, `TeamIntel` (per-team wave/structure info), `ThreatMap`, `bt.js` (BT core), `BotActions` (steering, last-hit, shopping), `heroTreeKit.js` + `waveClear.js` (hero hooks), `difficulty.js` |
| `render/` | `Renderer` (three.js renderer/scene/camera/light/quality/resize, singleton `gfx`), `assets.js` (model loading), `RigFactory.js` (rigs, VRM retarget), `Poses.js`, `WorldBuilder.js` (terrain), `Fx.js` (particles/decals/floaters), `UICanvas.js` (`OverlayRenderer`: bars, floaters, minimap) |
| `ui/` | `InputController` (joystick, skill buttons, aim, tap-lock, keyboard), `Hud`, `ShopUI`, `MenuUI`, `AimIndicator` |
| `util/` | `constants`, `math`, `dom`, `audio` (SND) |

## Tick order

`GameLoop.tick(dt)` (also `window.__aos.update`): if `G.over` dt*=0.4; `G.t += dt`; then systems in the order set in `Game`'s constructor:

1. `WaveSystem` - wave timer, spawn queue -> minions (+1 `super` minion while the enemy inhibitor is down)
1b. `ObjectiveSystem` - revives fully-dead jungle camps at `camp.respawnAt`, revives inhibitors at `respawnAt` (INHIB_RESPAWN)
2. `UnitSystem` - per unit: status ticks; hero: `BotController.update` (bots only) then `updateHero`; minion; monster; structure; then hero `gtick` hooks, dead heroes, separation/bounds
3. `ProjectileSystem`
4. `World` - reaps dead minions
5. `FxSystem` - particles/decals/floaters, camera shake decay

`GameLoop.simStep(dt)` = `InputController.update()` + `tick(dt)`; `step(seconds)` (= `__aos.stepSim`) loops simStep then syncs visuals.
`GameLoop.frame(now)` (requestAnimationFrame): if running and not paused `simStep`; frame systems `Visual -> Camera -> Aim -> Hud`; `gfx.render()`; `OverlayRenderer.draw()`; fps/quality governor.
The bot call is deliberately inside `UnitSystem` (interleaved before each hero's update): splitting it into its own system changes results.

## Map, lane and jungle

Simulation frame: the lane is the x axis (blue base -x, red base +x), z is across the lane. The camera is yawed `VIEW_YAW` (45 deg, `CameraSystem`), so on screen the lane runs from the lower-left (blue) to the upper-right (red). Joystick / aim-drag / keyboard vectors are screen-relative and converted with `viewToWorld` (`util/constants.js`); the minimap uses `worldToView`. Screen-to-ground picks (`screenToGround`) need no conversion. So all combat/AI maths stays lane-aligned; only view, input and minimap know about the rotation.
- Playable area = diamond `|x|+|z| <= MAP_R` (78; a 110x110 square on screen). `LANE_HALF`=68, `HALF_W`=8.2 (lane half width), `BASE_X`=60, fountain centre x=+-58 radius 9, spawn x=+-53. Heroes and monsters are clamped with `clampMap` (`boundsClamp`), so the jungle is walkable; minions stay inside the lane band (`clampUnit`). Static obstacles (`G.obstacles`, big trees/rocks built in `WorldBuilder`, fixed-seed) only push heroes out in `separate`.
- Lane helpers (`world/Lane.js`, also `game.world.*`): `LANE_PATH` polyline (blue base -> red base), `laneAt(t)` -> `{x,z,dx,dz,nx,nz}`, `projectToLane(p)` -> `{t,s,off,x,z}`, `laneProgress(team,p)` (0 own base .. 1 enemy base), `laneDist(a,b)`. Minions follow the polyline (`updateMinion`). The bot AI does all lane-axis maths through `laneProg(team,p)` (arc length from the own lane end) and `lanePoint(team,prog,off)` (point + forward vector), so a bent `LANE_PATH` works for it.
- Structures: `STRUCTS` in `util/constants.js` (rx = distance from the lane centre toward the own base, tier stats). Per team `G.chain[t]` = `[t1,t2,t3,inhib,twinA,twinB,nexus]` (destroy order); `G.towers[t]` = the 5 towers (t1,t2,t3,twinA,twinB), `G.inhib[t]`, `G.nexus[t]`. Positions (blue x=-rx, red +rx): t1 22, t2 34, t3 44 (z 0); inhibitor 49.5; twins 54 (z +-5.5); nexus 60. hp/armor/dmg: t1 1700/25/110, t2 1900/30/125, t3 2100/35/140, inhib 1500/20, twins 1900/40/150, nexus 2800/40. `refreshProtection` (Combat.js) sets `protected`: t2 until t1 fell, t3 until t2, inhib until t3, twins until inhib, nexus until both twins; based on the sticky `fallen` flag, so a respawned inhibitor does not re-lock anything. Inhibitor death: `respawnAt = t + 240`, enemy waves get a `super` minion (kind `super`, tougher melee) while `G.inhib[team].dead`. Helpers: `structChain(team)`, `outerStruct(team)` (first living tower/nexus), `openStructs(team)`.
- Jungle: `NEUTRAL` team (2) units of `type:'monster'` (`kind` in `MON`), grouped in camps (`G.camps[]`: `{id,kind,name,x,z,side(-1 blue half/+1 red),lane(-1/+1 lane side),alive,respawnAt,respawn,buff,members[]}`; members have `hx,hz` home, `gold`, `xp`, `boss`, `camp`). 14 camps (`CAMP_LAYOUT`): per side/lane-side slime (+-16,+-22) 3 slimes 36g, wolf (+-38,+-17) 1 big+2 wolves 52g, mana golem (north, +-31,-31) / fire golem (south, +-31,+31) 75g + 90 s buff (mana regen+ / +10% damage), plus a boss treant at (0,+-38) (150g to killer + 100g to team, team buff, 240 s). Camps start dead and first spawn at 35/40/50/120 s; respawn 75/80/120/240 s after the last member dies (`ObjectiveSystem`). Monsters only fight back: when any camp member was hit by a hero in the last 6 s the camp chases that hero, gives up beyond `LEASH` (13) from home and heals. Query helpers: `campList()`, `neutralMonsters()`, `monstersNear(x,z,r)`; a hero's buffs are `h.bfMana` / `h.bfPow` (expiry `G.t`). HP bars of normal monsters appear after damage, bosses always. `G.stats.jg` (optional) counts jungle gold by killer team.
- Visuals: `WorldBuilder` (lane meshes per polyline segment, camp clearings with a ring of the camp colour, dirt paths to the lane, wall along the diamond edge, border tree band, interior tree/rock groves; lane band and bases are kept clear). Minimap (`drawMini`): rotated like the screen, lane polyline, fountains, camps (filled = alive, hollow = dead, yellow ring = respawning soon), towers (square) / inhibitor (diamond, hollow when dead) / nexus, minions, heroes, current view box.
- Bots: see 'Bot AI'. Test hook exports: `__aos.Lane`, `MON`, `CAMP`, `CAMP_LAYOUT`, `STRUCTS`, `worldToView`, `viewToWorld`, `drawMini`.

## Bot AI (`ai/`)

One `BotController` per bot hero (`h.bot`, created in `makeHero`; `UnitSystem` calls `h.bot.update(dt)` right before `updateHero`). Layers, top to bottom:
1. **Perception** (`Perception.sense`) builds the blackboard `s` each tick: self/foe state (hp, odds, burst, killable, lethal, ...), lane position (`pr = laneProg`, `off`, forward vector `fx,fz`), nearby minions (`LH` last-hit candidates), `danger(x,z)`, threat map. The bot sees everything (no fog) and compensates with reaction delay/noise per difficulty. `TeamIntel.of(team)` is the shared per-tick team view: wave state `W` (ally/enemy front as lane progress, counts near the own/enemy outer structure, `crashed`, the most besieged own structure `sieged`), hero lists, enemy-hero downtime `foeDownT`, the open enemy structure `target` (chain order, a respawned inhibitor is skipped for twins/nexus) and the `stale` timer (seconds since the enemy structures last lost hp). `ThreatMap` is an analytic point sampler (enemy minions/towers/heroes minus own tower/minion cover), usable anywhere on the map including the jungle.
2. **Strategist** (`Strategist.decide`) scores goals with utility curves and picks one with hysteresis: `farm trade fight push defend jungle buff boss recall retreat siege base`. Stabilisers: +0.15 for the current goal, per-goal minimum dwell (`DWELL`, ignored when `s.abort`), a reaction delay (`D.react`) before switching into an eager goal, per-difficulty score noise (`D.noise`). Urgent goals (retreat/recall/defend) switch immediately; `base` (fountain: buy + heal) is entered whenever in the fountain and needing it. Jungle goals use `Jungle.pick`: per camp the expected damage taken (kill order, monster DPS vs. my DPS x1.25, allies share boss damage) must stay below ~55-65% of current hp, a camp with an enemy hero within 24 is skipped, and the lane must be safe to leave (`leaveOK`: no wave about to crash on the own outer structure); otherwise `push` is boosted first to shove the wave. `siege` needs minion cover at the target (one minion when `stale > 70` late in the game, the nexus needs one minion or an absent enemy), which is the late-game group-and-siege stalemate breaker together with the `stale` boosts.
3. **Tactics** (`Tactics.TREES[goal]`): behaviour trees (`bt.js` Sel/Seq/Par/Cond/Act/Run/Mode) with parallel channels: move (sets `s.tx,s.tz`), attack (`h.in.atk/prefer`), skills (`def.tree.skills` hook, `def.tree.clear` wave/jungle clear), finalize. Lane goals run `reactiveMove` (Evade > Kite > Strafe > Fallback from `Combat.js`) before the goal move. `nodeSafety` keeps the move target out of enemy tower range without minion cover (and moves a hero standing under a tower), `botMove` steers around units and `G.obstacles` (jungle trees/rocks) with a detour when stuck. Hero kits only read blackboard fields (`s.fx/fz` instead of `dir`, `s.engaging`, `s.foeDanger`).
4. **Execution**: `h.in` (`mx,mz,atk,prefer`), skills via `castSkill`, `startRecall`, `botBuy` (build path `def.build`, components first; recall trip when `gold >= max(450, next price)` and the wave is crashed/safe).
External read API (scenarios/HUD): `bot.goal`, `bot.state` (`lane|retreat|base`, derived), `bot.mode` (`engage` for trade/fight), `bot.camp`, `bot.dbg` (goal, utilities, wave info), `bot.stats` (`goalT` seconds per goal, `camps` cleared, `recalls`, `switches`).
Difficulty (`difficulty.js` `DIFF[0..2]`): `aggro, aimErr, skillProb, dodge, lead, retreat, react, harass, noise`.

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
- Tools: `tools/bt-scenarios.js` (incl. `map-*` scenarios: tower gating, inhibitor respawn + super minion, minions follow the lane, jungle camps, minimap, full bot games), `tools/bt-bench.js`, `tools/determinism.js` (seeded old-vs-new build state comparison; builds that differ in map geometry are expected to DIFF, it only still verifies that both run without errors), `tools/smoke.js` (page load + 900x420 screenshot).
