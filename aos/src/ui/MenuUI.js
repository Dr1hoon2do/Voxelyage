import * as THREE from 'three';
import { HERO_DEFS, HERO_KEYS } from '../heroes/registry.js';
import { buildHeroRig } from '../render/RigFactory.js';
import { BLUE } from '../util/constants.js';
import { $ } from '../util/dom.js';
import { G } from '../core/state.js';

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
export const PICK = { me: 'vanguard', opp: 'beta' };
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
  const opp = PICK.opp === 'random' ? HERO_KEYS[Math.floor(Math.random() * HERO_KEYS.length)] : PICK.opp;
  return { blue: [{ def: PICK.me, player: true }], red: [{ def: opp }], diff: G.diff };
}
