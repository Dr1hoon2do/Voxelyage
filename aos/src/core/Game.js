import { G, ST, ref } from './state.js';
import { GameLoop } from './GameLoop.js';
import { Profiler } from './Profiler.js';
import { createAosHook } from './aosHook.js';
import { gfx, Q } from '../render/Renderer.js';
import { buildWorld } from '../render/WorldBuilder.js';
import { loadCoreModels } from '../render/assets.js';
import { buildHeroRig } from '../render/RigFactory.js';
import { OverlayRenderer } from '../render/UICanvas.js';
import { World } from '../world/World.js';
import { MapGrid } from '../world/MapGrid.js';
import { BLUE, RED, STRUCTS, baseX } from '../util/constants.js';
import { $ } from '../util/dom.js';
import { Combat } from '../combat/Combat.js';
import { simRng } from '../util/math.js';
import { makeStructure } from '../units/Structure.js';
import { makeCamp, CAMP_LAYOUT } from '../units/Monster.js';
import { ObjectiveSystem } from '../systems/ObjectiveSystem.js';
import { Hero } from '../units/Hero.js';
import { TeamIntel } from '../ai/TeamIntel.js';
import { ThreatMap } from '../ai/ThreatMap.js';
import { WaveSystem } from '../systems/WaveSystem.js';
import { UnitSystem } from '../systems/UnitSystem.js';
import { ProjectileSystem } from '../systems/ProjectileSystem.js';
import { FxSystem } from '../systems/FxSystem.js';
import { VisualSystem } from '../systems/VisualSystem.js';
import { CameraSystem } from '../systems/CameraSystem.js';
import { InputController } from '../ui/InputController.js';
import { AimIndicator } from '../ui/AimIndicator.js';
import { Hud, resetHudCache } from '../ui/Hud.js';
import { ShopUI } from '../ui/ShopUI.js';
import { MenuUI } from '../ui/MenuUI.js';
import { ArenaMode } from './ArenaMode.js';
import { ArenaSetupUI } from '../ui/ArenaSetupUI.js';
import { CHOSEN } from '../ui/SpellUI.js';

/** 라인 배정(0 탑 1 미드 2 바텀): 명시 o.lane > 플레이어 선택 cfg.lane(기본 미드) > 남는 라인을 [미드,탑,바텀] 순. 상대 팀은 같은 순번의 아군 라인과 맞춘다(1v1 = 같은 라인, 2v2+ = 라인 쌍) */
const LANE_ORDER = [1, 0, 2];
export function assignLanes(cfg) {
  const own = (list) => {
    const out = list.map((o) => o.lane ?? (o.player ? (cfg.lane ?? 1) : null)), used = new Set(out.filter((l) => l !== null)); let k = 0;
    return out.map((l) => { if (l !== null) return l; const v = LANE_ORDER.find((x) => !used.has(x)) ?? LANE_ORDER[k++ % 3]; used.add(v); return v; });
  };
  const redFirst = cfg.red.some((o) => o.player) && !cfg.blue.some((o) => o.player), first = own(redFirst ? cfg.red : cfg.blue), other = (redFirst ? cfg.blue : cfg.red).map((o, i) => o.lane ?? first[i % first.length]);
  return redFirst ? [other, first] : [first, other];
}
export const DEFAULT_CFG = { blue: [{ def: 'vanguard', player: true }], red: [{ def: 'beta' }] };

/* ------------------------------ 게임 ------------------------------
   Game = 최상위 객체. 상태(state = G), 월드, 시스템, 루프, UI 를 만들어 연결하고 newGame/boot/toMenu 생명주기를 맡는다.
   시스템은 game 참조를 받아 game.state 등으로 접근한다(전역 싱글턴 대신 생성자 주입). */
export class Game {
  constructor() {
    ref.game = this;
    this.state = G;
    this.perf = new Profiler();   // 꺼진 상태가 기본 (__aos.perf.start())
    this.uid = 0;   // 유닛 id 카운터 (newGame 마다 0 으로)
    this.gfx = gfx;
    this.world = new World(G);
    this.map = new MapGrid(this);   // 격자 맵: 모드 스펙으로 newGame 마다 bake, 동적 레이어는 시뮬레이션 시스템으로 갱신
    this.combat = new Combat(this);
    this.input = new InputController(this);
    this.visual = new VisualSystem(this);
    this.camera = new CameraSystem(this);
    this.aim = new AimIndicator(this);
    this.hud = new Hud(this);
    this.shop = new ShopUI(this);
    this.overlay = new OverlayRenderer(this);
    this.menu = new MenuUI(this);
    this.arena = new ArenaMode(this);   // 아레나(테스트 전투) 모드: 상태/훅/HUD 패널 (프레임 시스템으로도 등록)
    this.arenaUI = new ArenaSetupUI(this);
    this.loop = new GameLoop(this);
    // 시뮬레이션 틱 순서 (ARCHITECTURE.md 참고): 웨이브 → 유닛(상태이상·봇·영웅/미니언/구조물·분리) → 투사체 → 월드(정리) → 이펙트
    this.loop.addSim(['wave', new WaveSystem(this)], ['objective', new ObjectiveSystem(this)], ['unit', new UnitSystem(this)], ['map', this.map], ['projectile', new ProjectileSystem(this)], ['world', this.world], ['fx', new FxSystem(this)]);
    // 렌더 프레임 순서: 시각 동기화 → 카메라 → 조준선 → HUD (그 뒤 렌더 + 오버레이)
    this.loop.addFrame(['visual', this.visual], ['camera', this.camera], ['aim', this.aim], ['hud', this.hud], ['arena', this.arena]);
  }
  /* 페이지 시작: 월드/입력/에셋을 준비하고 루프를 돌린다. ?auto 면 봇 대 봇 관전, 아니면 메뉴. */
  async boot() {
    this.worldGrp = buildWorld(); gfx.resize(); this.input.setup();
    G.pending = []; G.towers = [[], []]; G.nexus = []; G.inhib = []; G.inhibs = [[], []]; G.chain = [[], []]; G.chains = [[], []]; G.camps = [];
    await loadCoreModels();
    const touch = matchMedia('(pointer:coarse)').matches; Q.level = touch ? 1 : 2; gfx.applyQuality();
    this.loop.start();
    window.__aos = createAosHook(this);
    const qs = new URLSearchParams(location.search);
    if (qs.has('auto')) { G.diff = +(qs.get('d') ?? 1); await this.newGame({ blue: [{ def: qs.get('a') || 'vanguard' }], red: [{ def: qs.get('b') || 'beta' }], diff: G.diff, auto: true }); return; }
    await this.menu.bind();
  }
  nextId() { return ++this.uid; }
  clear() { this.world.clear(); }
  async newGame(cfg0) {
    const arena = cfg0.mode === 'arena';   // 아레나: 구조물/캠프/웨이브 없음 (core/ArenaMode.js)
    if (arena && cfg0.seed == null) cfg0.seed = Math.floor(Math.random() * 4294967296);   // 다시 하기/리셋이 같은 판을 재현하도록 한 번만 고정
    const cfg = arena ? this.arena.normalize(cfg0) : cfg0;
    G.running = false; G.lastCfg = cfg0;
    simRng.seed(cfg.seed ?? (Math.floor(Math.random() * 4294967296) ^ 0x165667B1));   // 로직 난수 재시드: 직전 게임/렌더 캐시 상태와 무관하게 같은 시드 = 같은 게임
    const jobs = []; [[BLUE, cfg.blue], [RED, cfg.red]].forEach(([team, list]) => list.forEach((o) => { o.__rig = buildHeroRig(o.def, team); jobs.push(o.__rig); }));
    await Promise.all(jobs);
    this.clear(); this.uid = 0; TeamIntel.reset(); ThreatMap.reset();
    Object.assign(G, { t: 0, waveN: 0, waveT: 9, over: false, winner: null, shake: 0, cfg, diff: cfg.diff ?? G.diff });
    if (arena) this.arena.enter(); else this.arena.leave();
    if (!arena) {
      for (const t of [BLUE, RED]) {
        const base = STRUCTS.slice(4).map((d) => makeStructure(this, t, d)), lanes = [0, 1, 2].map((li) => STRUCTS.slice(0, 4).map((d) => makeStructure(this, t, d, li)));   // 라인별 t1,t2,t3,inhib + 공용 twinA,twinB,nexus
        G.chains[t] = lanes.map((l) => [...l, ...base]); G.chain[t] = [...lanes.flat(), ...base]; G.towers[t] = G.chain[t].filter((s) => s.type === 'tower');
        G.inhibs[t] = lanes.map((l) => l[3]); G.inhib[t] = G.inhibs[t][1]; G.nexus[t] = base[2];
      }
      G.camps = CAMP_LAYOUT.map((d, i) => makeCamp(this, d, i));
      this.combat.refreshProtection();
    }
    this.map.bake(arena ? 'arena' : 'canyon');   // 구조물/캠프/장애물이 정해진 뒤, 영웅(봇 정책 선택) 생성 전에
    G.player = null; const lanes = arena ? [[], []] : assignLanes(cfg);
    for (const [team, list] of [[BLUE, cfg.blue], [RED, cfg.red]]) {
      for (let i = 0; i < list.length; i++) { const o = list[i]; const h = new Hero(this, team, o.def, !!o.player && !cfg.auto, i, list.length, await o.__rig, lanes[team][i], o.role); if (o.player && !cfg.auto) G.player = h; h.setSpells(o.spells || (o.player && !cfg.auto && CHOSEN.me) || null, o.role);   // 소환사 스펠: 지정 > 메뉴에서 고른 값 > 영웅 기본값. role==='jungle' 이면 강타 필수
           if (arena) this.arena.setupHero(h, o.arena, team); }
    }
    const hero = G.player || G.heroes[0];
    for (let i = 0; i < 4; i++) { const b = $('b' + i); b.querySelector('.ic').textContent = hero.def.sk[i].ic; b.querySelector('.nm').textContent = hero.def.sk[i].name; }
    if (!arena) for (const h of G.heroes) if (!h.isPlayer) h.rank = [0, 0, 0, 0];
    G.cam.x = G.player ? G.player.x : arena ? 0 : baseX(BLUE); G.cam.z = 0;
    $('hud').classList.remove('off'); $('end').classList.remove('show'); $('shop').classList.remove('show'); $('pause').classList.remove('show'); $('menu').classList.remove('show'); $('arena').classList.remove('show'); $('aend').classList.remove('show'); $('shop').classList.remove('loadout'); ST.loadout = null;
    G.paused = false; G.running = true;
    this.shop.closePop(); ST.shopSel = null; ST.shopTab = 'rec'; ST.shopFilter = 'all'; resetHudCache(); if (arena) { this.hud.banner('아레나 · 테스트 전투', '#ffe27a'); return; }
    if (G.player) { $('shopnudge').textContent = '🛒 상점에서 시작 아이템을 사세요'; $('shopnudge').classList.add('show'); }
    this.hud.banner('스킬 포인트가 있어요! 스킬의 ＋ 버튼을 눌러 배우세요', '#ffe27a');
  }
  /** 아레나 설정 화면으로 (진행 중인 전투를 정리) */
  toArenaSetup() {
    G.running = false; G.paused = true; for (const id of ['end', 'pause', 'shop', 'aend']) $(id).classList.remove('show'); $('hud').classList.add('off'); this.clear(); this.arena.leave(); this.arenaUI.show();
  }
  toMenu() {
    this.arena.leave(); $('arena').classList.remove('show');
    G.running = false; G.paused = true; $('end').classList.remove('show'); $('pause').classList.remove('show'); $('shop').classList.remove('show'); $('hud').classList.add('off'); $('menu').classList.add('show'); this.clear();
  }
}

export const game = new Game();
