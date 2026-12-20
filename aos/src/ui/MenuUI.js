import * as THREE from 'three';
import { HERO_DEFS, HERO_KEYS } from '../heroes/registry.js';
import { buildHeroRig } from '../render/RigFactory.js';
import { BLUE } from '../util/constants.js';
import { $ } from '../util/dom.js';
import { G } from '../core/state.js';
import { Q } from '../render/Renderer.js';
import { AC, ac } from '../util/audio.js';
import { banner } from './Hud.js';
import { mountSpellPick } from './SpellUI.js';
import { applyQuality } from '../render/Renderer.js';
import { make5v5Cfg, ROLE_HERO } from '../core/TeamMode.js';

/* 선택 화면 썸네일: 임시 렌더러로 각 캐릭터를 한 장씩 찍는다 */
export async function makeThumbs() {
  const out = {};
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(150, 190); r.setPixelRatio(1);
  const sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight(0xffffff, 0x778899, 1.4)); const dl = new THREE.DirectionalLight(0xffffff, 1.6); dl.position.set(1, 2, 3); sc.add(dl);
  const cam = new THREE.PerspectiveCamera(24, 150 / 190, 0.1, 30); cam.position.set(0.5, 1.05, 5.4); cam.lookAt(0, 0.98, 0);
  for (const k of HERO_KEYS) {
    const rig = await buildHeroRig(k, BLUE); rig.grp.rotation.y = 0.35; sc.add(rig.grp);
    rig.mixer.update(0.8); if (rig.vrm) rig.vrm.update(0.016);
    r.render(sc, cam); out[k] = r.domElement.toDataURL('image/png'); sc.remove(rig.grp);
  }
  r.dispose(); r.forceContextLoss && r.forceContextLoss();
  return out;
}
export const PICK = { me: 'vanguard', opp: 'beta', lane: 1, mode: '1v1', role: 'mid' };   // lane: 0 탑 1 미드 2 바텀 (1v1) / mode: '1v1' | '5v5', role: 5v5 에서 내 역할
export function showKit(k) {
  const d = HERO_DEFS[k], B = d.base, rows = [];
  rows.push(`<div class="m">체력 ${B.hp} · 공격력 ${B.ad} · 공격속도 ${B.as} · 이동속도 ${B.ms} · 사거리 ${Math.round(B.range * 100)}${B.ap ? ' · 주문력 ' + B.ap : ''}</div>`);
  rows.push(`<div class="r"><div class="k">P</div><div><b>${d.passive.name}</b><br>${d.passive.desc}</div></div>`);
  d.sk.forEach((s, i) => rows.push(`<div class="r"><div class="k">${'QWER'[i]}</div><div><b>${s.name}</b> <span class="m">쿨 ${s.cd.length > 1 && s.cd[0] !== s.cd[s.cd.length - 1] ? s.cd[0] + '→' + s.cd[s.cd.length - 1] : s.cd[0]}초 · 마나 ${s.mana[0]}</span><br>${s.desc}</div></div>`));
  $('kith').textContent = d.name + ' — ' + d.title; $('kitl').innerHTML = rows.join(''); $('kitm').classList.add('show');
}
export function buildPickUI(thumbs) {
  const mk = (rowId, who, withRandom) => {
    const row = $(rowId); row.innerHTML = '';
    const items = HERO_KEYS.map((k) => ({ k, name: HERO_DEFS[k].name, title: HERO_DEFS[k].title, img: thumbs[k] }));
    if (withRandom) items.push({ k: 'random', name: '무작위', title: '매 판 랜덤', img: null });
    items.forEach((it) => {
      const d = document.createElement('div'); d.className = 'char' + (PICK[who] === it.k ? ' on' : ''); d.dataset.k = it.k;
      d.innerHTML = (it.img ? `<img src="${it.img}" alt="">` : '<div class="rnd">?</div>') + `<b>${it.name}</b><span>${it.title}</span>` + (it.img ? '<i class="inf">ⓘ</i>' : '');
      const inf = d.querySelector('.inf'); if (inf) inf.addEventListener('click', (e) => { e.stopPropagation(); showKit(it.k); });
      d.addEventListener('click', () => { PICK[who] = it.k; row.querySelectorAll('.char').forEach((x) => x.classList.toggle('on', x === d)); });
      row.appendChild(d);
    });
  };
  $('kitc').onclick = () => $('kitm').classList.remove('show');
  mk('pickMe', 'me', false); mk('pickOpp', 'opp', true);
}
export function makeCfg() {
  if (PICK.mode === '5v5') return make5v5Cfg({ role: PICK.role, def: PICK.me, diff: G.diff });
  const opp = PICK.opp === 'random' ? HERO_KEYS[Math.floor(Math.random() * HERO_KEYS.length)] : PICK.opp;
  return { blue: [{ def: PICK.me, player: true }], red: [{ def: opp }], diff: G.diff, lane: PICK.lane };
}

/* 메뉴 화면: 난이도/캐릭터 선택, 시작/다시하기/메뉴로/일시정지/상점/화질 버튼 연결 */
export class MenuUI {
  constructor(game) { this.game = game; }
  async bind() {
    const game = this.game;
    document.querySelectorAll('#diff button').forEach((b) => b.addEventListener('click', () => { document.querySelectorAll('#diff button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); G.diff = +b.dataset.d; }));
    document.querySelectorAll('#laneSel button').forEach((b) => b.addEventListener('click', () => { document.querySelectorAll('#laneSel button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); PICK.lane = +b.dataset.l; }));
    const syncMode = () => $('menu').classList.toggle('m5', PICK.mode === '5v5');
    document.querySelectorAll('#modeSel button').forEach((b) => b.addEventListener('click', () => { document.querySelectorAll('#modeSel button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); PICK.mode = b.dataset.m; syncMode(); }));
    document.querySelectorAll('#roleSel button').forEach((b) => b.addEventListener('click', () => {
      document.querySelectorAll('#roleSel button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); PICK.role = b.dataset.r;
      PICK.me = ROLE_HERO[PICK.role]; document.querySelectorAll('#pickMe .char').forEach((x) => x.classList.toggle('on', x.dataset.k === PICK.me));   // 역할을 고르면 그 역할의 기본 영웅이 선택된다 (영웅 카드로 바꿀 수 있다)
    }));
    let busy = false;
    const start = async (cfg) => { if (busy) return; busy = true; const sb = $('startb'); sb.textContent = '불러오는 중…'; try { await game.newGame(cfg); } finally { busy = false; sb.textContent = '게임 시작'; } };
    $('startb').addEventListener('click', () => { ac(); AC && AC.resume && AC.resume(); start(makeCfg()); });
    $('again').addEventListener('click', () => { $('end').classList.remove('show'); const c = G.lastCfg; if (c.mode !== '5v5') c.red[0].def = PICK.opp === 'random' ? HERO_KEYS[Math.floor(Math.random() * HERO_KEYS.length)] : c.red[0].def; start(c); });
    const toMenu = () => game.toMenu();
    $('tomenu').addEventListener('click', toMenu); $('quit').addEventListener('click', toMenu);
    $('resume').addEventListener('click', () => game.shop.togglePause(false));
    $('pausb').addEventListener('click', () => game.shop.togglePause(true));
    game.shop.init();
    $('shopb').addEventListener('click', () => game.shop.toggle());
    $('shopclose').addEventListener('click', () => game.shop.toggle(false));
    $('qual').addEventListener('click', () => { Q.level = (Q.level + 1) % 3; applyQuality(); banner('화질: ' + ['낮음', '보통', '높음'][Q.level], '#fff'); });
    game.arenaUI.bind(); mountSpellPick($('spellSel'), () => PICK.me);
    $('startb').disabled = true; $('arenab').disabled = true; $('startb').textContent = '캐릭터 불러오는 중…';
    const thumbs = this.thumbs = await makeThumbs(); buildPickUI(thumbs);
    $('startb').disabled = false; $('arenab').disabled = false; $('startb').textContent = '게임 시작';
  }
}
