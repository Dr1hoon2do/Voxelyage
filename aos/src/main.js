import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { VRMLoaderPlugin } from '@pixiv/three-vrm';
import soldierBin from '../assets/gz/Soldier.glb.gz';
import xbotBin from '../assets/gz/Xbot.glb.gz';
import girlBin from '../assets/gz/Girl.vrm.gz';

/* =====================================================================
   라인 워즈 — 3D 원라인 AOS 프로토타입
   구조: 상수/유틸 → 에셋 → 월드(렌더) → 유닛 생성 → 시뮬레이션 → 봇 AI → 입력 → HUD → 메인 루프
   팀/영웅 구성은 newGame(cfg) 의 cfg 로 받으므로 N vs M 확장이 가능하다.
   ===================================================================== */

const $ = (id) => document.getElementById(id);
const BLUE = 0, RED = 1;
const COL = [0x35a7ff, 0xff4b4b];
const CSS = ['#35a7ff', '#ff4b4b'];
const TEAM_NAME = ['블루', '레드'];
const LANE_HALF = 64;          // 맵 절반 길이 (x)
const HALF_W = 8.2;            // 라인 절반 폭 (z)
const BASE_X = 56;             // 넥서스 x
const SPAWN_X = 49;            // 영웅/미니언 출발 x
const FOUNTAIN_R = 9;
const TOWER_X = [21, 39];      // 바깥(1차), 안쪽(2차) 타워 x
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const teamDir = (t) => (t === BLUE ? 1 : -1);      // 적 기지를 향하는 x 방향
const baseX = (t) => (t === BLUE ? -BASE_X : BASE_X);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

/* ------------------------------ 사운드 ------------------------------ */
let AC = null;
function ac() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* 무음 */ } } return AC; }
let lastSnd = 0;
function beep(f, d, type = 'square', vol = 0.05, slide = 0, x = null) {
  const a = AC; if (!a || a.state !== 'running') return;
  if (x !== null && G.cam && Math.abs(x - G.cam.x) > 30) return;
  try {
    const o = a.createOscillator(), g = a.createGain(), t = a.currentTime;
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t + d);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + d);
  } catch (e) { /* 무시 */ }
}
const SND = {
  shoot: (x) => beep(520, 0.09, 'square', 0.035, -300, x), hit: (x) => beep(150, 0.07, 'sawtooth', 0.04, -60, x),
  q: (x) => beep(300, 0.25, 'sawtooth', 0.06, 700, x), dash: (x) => beep(200, 0.18, 'triangle', 0.07, 500, x),
  shield: (x) => beep(500, 0.35, 'sine', 0.07, 400, x), boom: (x) => beep(90, 0.5, 'sawtooth', 0.12, -50, x),
  lvl: () => { beep(520, 0.12, 'triangle', .07); setTimeout(() => beep(780, 0.2, 'triangle', .07), 110); },
  kill: (x) => { beep(200, 0.3, 'sawtooth', 0.08, -120, x); }, win: () => { [520, 660, 780, 1040].forEach((f, i) => setTimeout(() => beep(f, .25, 'triangle', .08), i * 140)); },
  lose: () => { [400, 330, 260, 190].forEach((f, i) => setTimeout(() => beep(f, .3, 'sawtooth', .06), i * 160)); },
  buy: () => beep(900, 0.1, 'triangle', 0.06, 300), recall: () => beep(300, 0.6, 'sine', 0.05, 500),
};

/* ------------------------------ 렌더러/씬 ------------------------------ */
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
const SKY = 0x9cc4e4;
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 48, 120);
const camera = new THREE.PerspectiveCamera(36, 2, 0.5, 220);
const hemi = new THREE.HemisphereLight(0xdcecff, 0x4b6a3c, 1.05);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d0, 2.1);
sun.position.set(-14, 30, 12);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 22, bottom: -22, near: 1, far: 80 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);

const Q = { dpr: Math.min(window.devicePixelRatio || 1, 1.6), level: 1 };
function applyQuality() {
  const lv = Q.level; // 0 낮음 1 보통 2 높음
  const base = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(lv === 0 ? Math.min(base, 1) : lv === 1 ? Math.min(base, 1.5) : base);
  renderer.shadowMap.enabled = lv > 0; sun.castShadow = lv > 0;
  scene.traverse((o) => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => { m.needsUpdate = true; }); } });
  resize();
}
/* 화면 비율이 달라도 같은 범위가 보이도록: 3D 화면은 가로 시야폭(VIEW_W) 고정 + 화면 비율을 [ASP_MIN, ASP_MAX] 안으로 제한한다.
   범위를 벗어나는 화면(아주 길쭉/정사각형에 가까움)은 남는 부분을 검은 여백으로 두고 HUD만 전체 화면에 올린다. */
const VIEW_W = 26, ASP_MIN = 1.85, ASP_MAX = 2.15, CAM_D = Math.hypot(15.2, 11.8);
const fitFov = (aspect) => 2 * Math.atan((VIEW_W / 2 / aspect) / CAM_D) * 180 / Math.PI;
function resize() {
  const w = window.innerWidth, h = window.innerHeight, a = clamp(w / h, ASP_MIN, ASP_MAX);
  let vw = w, vh = h; if (w / h > a) vw = Math.round(h * a); else vh = Math.round(w / a);
  const vx = Math.round((w - vw) / 2), vy = Math.round((h - vh) / 2);
  canvas.style.inset = 'auto'; canvas.style.left = vx + 'px'; canvas.style.top = vy + 'px'; canvas.style.width = vw + 'px'; canvas.style.height = vh + 'px';
  renderer.setSize(vw, vh, false);
  camera.aspect = vw / vh; camera.fov = fitFov(vw / vh); camera.updateProjectionMatrix();
  const ui = $('ui'), d = Math.min(window.devicePixelRatio || 1, 2);
  ui.width = w * d; ui.height = h * d; UI.dpr = d; UI.w = w; UI.h = h; UI.vx = vx; UI.vy = vy; UI.vw = vw; UI.vh = vh;
}
const UI = { dpr: 1, w: 1, h: 1, vx: 0, vy: 0, vw: 1, vh: 1, ctx: $('ui').getContext('2d') };
window.addEventListener('resize', resize);

/* ------------------------------ 에셋 ------------------------------ */
const MODELS = {};
async function gunzip(u8) {
  const st = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(st).arrayBuffer();
}
async function loadModel(key, bin) {
  const buf = await gunzip(bin);
  return new Promise((res, rej) => {
    new GLTFLoader().parse(buf, '', (gltf) => {
      gltf.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const clips = {};
      for (const c of gltf.animations) { const k = c.name.toLowerCase(); clips[k] = c; }
      const wp = (n) => { const o = gltf.scene.getObjectByName(n); return o ? o.getWorldPosition(new THREE.Vector3()) : null; };
      const ra = wp('mixamorigRightArm'), la = wp('mixamorigLeftArm');
      // 캐릭터의 오른팔이 +x 쪽이면 모델이 -z 를 보고 있다 → 게임(+z 정면)에 맞게 뒤집는다
      MODELS[key] = { scene: gltf.scene, clips, height: box.max.y - box.min.y, minY: box.min.y, flip: !!(ra && la && ra.x > la.x) };
      res();
    }, rej);
  });
}

/* ------------------------------ 월드 구성 ------------------------------ */
function makeLaneTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#8b8470'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) { const v = 100 + Math.random() * 60; g.fillStyle = `rgba(${v + 25},${v + 15},${v - 5},.35)`; g.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 7, 2 + Math.random() * 7); }
  g.strokeStyle = 'rgba(50,44,32,.55)'; g.lineWidth = 3;
  for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(0, i * 64); g.lineTo(256, i * 64); g.stroke(); }
  for (let r = 0; r < 4; r++) for (let i = 0; i < 4; i++) { g.beginPath(); const x = i * 64 + (r % 2) * 32; g.moveTo(x, r * 64); g.lineTo(x, r * 64 + 64); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function makeGrassTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.fillStyle = '#5b8a45'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) { const v = Math.random(); g.fillStyle = v < .5 ? 'rgba(40,90,40,.25)' : 'rgba(150,190,80,.2)'; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 3 + Math.random() * 5); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function buildWorld() {
  const grass = makeGrassTexture(); grass.repeat.set(40, 24);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 150), new THREE.MeshLambertMaterial({ map: grass }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const lt = makeLaneTexture(); lt.repeat.set(LANE_HALF * 2 / 8, 2 * (HALF_W + 1.4) / 8);
  const lane = new THREE.Mesh(new THREE.PlaneGeometry(LANE_HALF * 2, 2 * (HALF_W + 1.4)), new THREE.MeshLambertMaterial({ map: lt }));
  lane.rotation.x = -Math.PI / 2; lane.position.y = 0.02; lane.receiveShadow = true; scene.add(lane);
  // 가장자리 연석
  const curbM = new THREE.MeshLambertMaterial({ color: 0x6c6a62 });
  for (const s of [-1, 1]) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(LANE_HALF * 2, 0.5, 0.7), curbM);
    c.position.set(0, 0.25, s * (HALF_W + 1.5)); c.castShadow = c.receiveShadow = true; scene.add(c);
  }
  // 기지 바닥 + 우물
  for (const t of [BLUE, RED]) {
    const x = baseX(t) + (t === BLUE ? 2 : -2);
    const plat = new THREE.Mesh(new THREE.CylinderGeometry(FOUNTAIN_R, FOUNTAIN_R + 0.6, 0.4, 40), new THREE.MeshLambertMaterial({ color: 0x77736a }));
    plat.position.set(x, 0.15, 0); plat.receiveShadow = true; scene.add(plat);
    const ring = new THREE.Mesh(new THREE.RingGeometry(FOUNTAIN_R - 0.9, FOUNTAIN_R - 0.4, 48), new THREE.MeshBasicMaterial({ color: COL[t], transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(x, 0.38, 0); scene.add(ring);
    const water = new THREE.Mesh(new THREE.CircleGeometry(FOUNTAIN_R - 1.2, 40), new THREE.MeshBasicMaterial({ color: COL[t], transparent: true, opacity: 0.18 }));
    water.rotation.x = -Math.PI / 2; water.position.set(x, 0.37, 0); scene.add(water);
  }
  // 중앙 표식
  const mark = new THREE.Mesh(new THREE.RingGeometry(3.2, 3.5, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, side: THREE.DoubleSide }));
  mark.rotation.x = -Math.PI / 2; mark.position.y = 0.04; scene.add(mark);
  // 숲: 인스턴스 나무/바위
  const N = 520;
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.34, 1.6, 6), new THREE.MeshLambertMaterial({ color: 0x6b4a2b }), N);
  const leaf = new THREE.InstancedMesh(new THREE.ConeGeometry(1.5, 3.4, 7), new THREE.MeshLambertMaterial({ color: 0xffffff }), N);
  const leaf2 = new THREE.InstancedMesh(new THREE.ConeGeometry(1.1, 2.6, 7), new THREE.MeshLambertMaterial({ color: 0xffffff }), N);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), col = new THREE.Color();
  let n = 0;
  while (n < N) {
    const x = rnd(-LANE_HALF - 18, LANE_HALF + 18), side = Math.random() < 0.5 ? -1 : 1;
    const z = side * rnd(HALF_W + 3.2, 52);
    if (Math.abs(x) > LANE_HALF + 22) continue;
    const s = rnd(0.8, 1.7); sc.set(s, s * rnd(0.9, 1.3), s); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd(0, 6.28));
    pos.set(x, 0.8 * s, z); m4.compose(pos, q, sc); trunk.setMatrixAt(n, m4);
    pos.set(x, 2.5 * s, z); m4.compose(pos, q, sc); leaf.setMatrixAt(n, m4);
    pos.set(x, 4.3 * s, z); m4.compose(pos, q, sc); leaf2.setMatrixAt(n, m4);
    col.setHSL(rnd(0.27, 0.36), rnd(0.35, 0.55), rnd(0.2, 0.32)); leaf.setColorAt(n, col); leaf2.setColorAt(n, col);
    n++;
  }
  [trunk, leaf, leaf2].forEach((m) => { m.castShadow = false; scene.add(m); });
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: 0x8c8c86 }), 70);
  for (let i = 0; i < 70; i++) {
    const side = Math.random() < 0.5 ? -1 : 1, s = rnd(0.5, 1.6);
    pos.set(rnd(-LANE_HALF - 5, LANE_HALF + 5), s * 0.4, side * rnd(HALF_W + 2.4, 20)); sc.set(s, s * 0.7, s * rnd(.8, 1.2));
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd(0, 6.28)); m4.compose(pos, q, sc); rocks.setMatrixAt(i, m4);
  }
  rocks.castShadow = true; scene.add(rocks);
}

/* ---------- 이펙트: 파티클 / 원형 데칼 / 투사체 비주얼 ---------- */
const FX = { parts: [], decals: [], floaters: [] };
const partGeo = new THREE.SphereGeometry(0.12, 5, 4);
const partPool = [];
function burst(x, y, z, color, n = 8, speed = 4, life = 0.5, size = 1) {
  for (let i = 0; i < n; i++) {
    let p = partPool.pop();
    if (!p) { p = { mesh: new THREE.Mesh(partGeo, new THREE.MeshBasicMaterial({ transparent: true })), vx: 0, vy: 0, vz: 0, t: 0, life: 1 }; }
    p.mesh.material.color.setHex(color); p.mesh.material.opacity = 1; p.mesh.position.set(x, y, z);
    const a = Math.random() * 6.28, up = Math.random() * 0.9 + 0.1, sp = speed * rnd(0.4, 1);
    p.vx = Math.cos(a) * sp; p.vz = Math.sin(a) * sp; p.vy = up * speed; p.t = 0; p.life = life * rnd(0.7, 1.2); p.size = size;
    p.mesh.scale.setScalar(size); scene.add(p.mesh); FX.parts.push(p);
  }
}
const discGeo = new THREE.CircleGeometry(1, 40), ringGeo = new THREE.RingGeometry(0.88, 1, 48), cylGeo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true);
function decal(kind, x, z, r0, r1, color, life, opacity = 0.55, delay = 0, y = 0.06) {
  const geo = kind === 'disc' ? discGeo : kind === 'ring' ? ringGeo : cylGeo;
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false }));
  if (kind !== 'beam') mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, kind === 'beam' ? 8 : y, z); scene.add(mesh);
  const d = { mesh, kind, r0, r1, t: -delay, life, opacity }; FX.decals.push(d); return d;
}
function floater(x, y, z, text, color, big) { FX.floaters.push({ x: x + rnd(-0.3, 0.3), y, z, text, color, t: 0, big }); }

function updateFx(dt) {
  for (let i = FX.parts.length - 1; i >= 0; i--) {
    const p = FX.parts[i]; p.t += dt; p.vy -= 12 * dt;
    p.mesh.position.x += p.vx * dt; p.mesh.position.y = Math.max(0.05, p.mesh.position.y + p.vy * dt); p.mesh.position.z += p.vz * dt;
    const k = 1 - p.t / p.life; p.mesh.material.opacity = Math.max(0, k); p.mesh.scale.setScalar(p.size * (0.4 + k * 0.6));
    if (p.t >= p.life) { scene.remove(p.mesh); partPool.push(p); FX.parts.splice(i, 1); }
  }
  for (let i = FX.decals.length - 1; i >= 0; i--) {
    const d = FX.decals[i]; d.t += dt;
    if (d.t < 0) { d.mesh.visible = false; continue; } d.mesh.visible = true;
    const k = clamp(d.t / d.life, 0, 1), r = d.r0 + (d.r1 - d.r0) * (d.kind === 'disc' && d.r0 === d.r1 ? 1 : k);
    if (d.kind === 'beam') { d.mesh.scale.set(r, 16, r); d.mesh.material.opacity = d.opacity * (1 - k); }
    else { d.mesh.scale.set(r, r, 1); d.mesh.material.opacity = d.opacity * (d.kind === 'disc' && d.r0 === d.r1 ? 0.6 + 0.4 * k : 1 - k); }
    if (d.t >= d.life) { scene.remove(d.mesh); d.mesh.material.dispose(); FX.decals.splice(i, 1); }
  }
  for (let i = FX.floaters.length - 1; i >= 0; i--) { const f = FX.floaters[i]; f.t += dt; if (f.t > 0.9) FX.floaters.splice(i, 1); }
}

/* ------------------------------ 게임 상태 ------------------------------ */
const G = {
  t: 0, units: [], heroes: [], projs: [], queue: [], waveN: 0, waveT: 4, player: null, over: false, paused: true, running: false,
  cam: { x: 0, z: 0 }, shake: 0, diff: 1, cfg: null, auto: false, stats: { gold: 0 }, banner: 0, rootObjs: [],
};
let uid = 0;
function mkUnit(o) {
  return Object.assign({
    id: ++uid, x: 0, z: 0, vx: 0, vz: 0, r: 0.6, hp: 1, maxhp: 1, armor: 0, mr: 0, dead: false, deadT: 0, face: 0, atkCd: 0, act: 0, shield: 0, shieldT: 0,
    slows: [], msb: [], rootT: 0, sl: 0, slT: -99, slDec: 0, slSrc: null, fslow: 0, fslowT: 0, fsrc: null, silT: 0, att: null, link: null, stunT: 0, airDur: 0, airY: 0, pull: null, dr: 0, drT: 0, asbT: 0, asbAmt: 0, adMul: 1, lastDealT: -99, spd: 0, lastDmgT: -99, lastHeroHitT: -99, lastHeroAtk: null, protected: false, obj: null, h: 1.5,
  }, o);
}

/* ------------------------------ 모델 생성 ------------------------------ */
const BONES = ['mixamorigSpine1', 'mixamorigSpine2', 'mixamorigRightArm', 'mixamorigRightForeArm', 'mixamorigLeftArm', 'mixamorigLeftForeArm', 'mixamorigHead', 'mixamorigHips', 'mixamorigRightHand'];
function makeRig(kind, height, team, tint) {
  const src = MODELS[kind];
  const obj = skClone(src.scene);
  const s = height / src.height;
  obj.scale.multiplyScalar(s);
  obj.position.y = -src.minY * s;
  const grp = new THREE.Group(); grp.add(obj); if (src.flip) obj.rotation.y = Math.PI;
  const tc = new THREE.Color(COL[team]);
  obj.traverse((o) => {
    if (o.isMesh || o.isSkinnedMesh) {
      o.castShadow = true; o.frustumCulled = false;
      const arr = Array.isArray(o.material) ? o.material : [o.material];
      const mapped = arr.map((m) => {
        const c = m.clone();
        if (c.color && !/visor/i.test(c.name)) { c.color.lerp(tc, tint); if (c.emissive) { c.emissive.copy(tc).multiplyScalar(0.12 + tint * 0.25); } }
        if (c.map) c.map.colorSpace = THREE.SRGBColorSpace;
        return c;
      });
      o.material = Array.isArray(o.material) ? mapped : mapped[0];
    }
  });
  const mixer = new THREE.AnimationMixer(obj);
  const acts = {};
  for (const k of ['idle', 'walk', 'run']) if (src.clips[k]) { acts[k] = mixer.clipAction(src.clips[k]); acts[k].play(); acts[k].setEffectiveWeight(k === 'idle' ? 1 : 0); }
  const bones = {};
  for (const b of BONES) bones[b.replace('mixamorig', '')] = obj.getObjectByName(b) || null;
  const rig = { grp, obj, mixer, acts, bones, cur: 'idle', scale: s }; captureRest(rig); return rig;
}
const REST_BONES = ['RightArm', 'LeftArm', 'Spine1'];
function captureRest(rg) {
  rg.rest = {}; rg.grp.updateMatrixWorld(true);
  for (const n of REST_BONES) {
    const b = rg.bones[n]; if (!b || !b.parent) continue;
    rg.rest[n] = { Wr: b.getWorldQuaternion(new THREE.Quaternion()), PrInv: b.parent.getWorldQuaternion(new THREE.Quaternion()).invert() };
  }
}
function setRigAnim(u, speed, dt) {
  const rg = u.rig; if (!rg) return;
  const want = speed < 0.4 ? 'idle' : speed < 3.4 ? 'walk' : 'run';
  const wts = { idle: 0, walk: 0, run: 0 };
  // 부드러운 가중치 보간
  rg.w = rg.w || { idle: 1, walk: 0, run: 0 };
  wts[want] = 1;
  for (const k in wts) { rg.w[k] += (wts[k] - rg.w[k]) * Math.min(1, dt * 10); if (rg.acts[k]) rg.acts[k].setEffectiveWeight(rg.w[k]); }
  if (rg.acts.run) rg.acts.run.timeScale = clamp(speed / 5, 0.7, 1.5);
  if (rg.acts.walk) rg.acts.walk.timeScale = clamp(speed / 2.4, 0.8, 1.4);
  rg.mixer.update(dt);
}
const _q = new THREE.Quaternion(), _e = new THREE.Euler();
function addRot(b, x, y, z) { if (!b) return; _q.setFromEuler(_e.set(x, y, z)); b.quaternion.multiply(_q); }
/* 공격/시전 모션: 팔·척추를 '기준 자세(T) 대비 월드 회전'으로 목표 지정해 애니메이션 위에 덮어쓴다 */
const D2R = Math.PI / 180;
const qE = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x * D2R, y * D2R, z * D2R, 'YXZ'));
const IDQ = new THREE.Quaternion();
const POSES = {
  atk: { R: qE(0, 80, -8), L: qE(0, -48, 6), S: qE(0, -10, 0) },
  q: { R: qE(0, 88, 0), L: qE(0, -88, 0), S: qE(10, 0, 0) },
  w: { R: qE(0, -65, 0), L: qE(0, 65, 0), S: qE(30, 0, 0) },
  e: { R: qE(0, 0, -105), L: qE(0, 0, 105), S: qE(-7, 0, 0) },
  r1: { R: qE(0, 12, -128), L: qE(0, -70, 0), S: qE(-12, 0, 0) },
  r2: { R: qE(0, 88, 0), L: qE(0, -60, 0), S: qE(16, 0, 0) },
};
const _T = new THREE.Quaternion(), _A = new THREE.Quaternion(), _B = new THREE.Quaternion();
function applyAbs(rg, name, D, w) {
  const r = rg.rest && rg.rest[name], b = rg.bones[name]; if (!r || !b || w < 0.002) return;
  _T.copy(r.PrInv).multiply(D).multiply(r.Wr); b.quaternion.slerp(_T, w);
}
const ease = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
function poseOverlay(u) {
  const rg = u.rig, P = u.pose; if (!rg || u.type !== 'hero' || !P) return;
  let sp = POSES[P.type], R, L, S;
  if (P.type === 'r') {
    const k = ease((P.p - 0.62) / 0.3);
    R = _A.copy(POSES.r1.R).slerp(POSES.r2.R, k).clone(); L = _B.copy(POSES.r1.L).slerp(POSES.r2.L, k).clone(); S = POSES.r1.S.clone().slerp(POSES.r2.S, k);
  } else { R = sp.R; L = sp.L; S = sp.S; }
  applyAbs(rg, 'RightArm', R, P.e * 0.95); applyAbs(rg, 'LeftArm', L, P.e * 0.95); applyAbs(rg, 'Spine1', S, P.e * 0.8);
}

const VRM_MAP = { Hips: 'hips', Spine: 'spine', Spine1: 'chest', Spine2: 'upperChest', Neck: 'neck', Head: 'head', LeftShoulder: 'leftShoulder', LeftArm: 'leftUpperArm', LeftForeArm: 'leftLowerArm', LeftHand: 'leftHand', RightShoulder: 'rightShoulder', RightArm: 'rightUpperArm', RightForeArm: 'rightLowerArm', RightHand: 'rightHand', LeftUpLeg: 'leftUpperLeg', LeftLeg: 'leftLowerLeg', LeftFoot: 'leftFoot', LeftToeBase: 'leftToes', RightUpLeg: 'rightUpperLeg', RightLeg: 'rightLowerLeg', RightFoot: 'rightFoot', RightToeBase: 'rightToes' };
let girlBuf = null, VRM_CLIPS = null;
async function loadVrmRaw() {
  if (!girlBuf) girlBuf = await gunzip(girlBin);
  return new Promise((res, rej) => { const l = new GLTFLoader(); l.register((p) => new VRMLoaderPlugin(p)); l.parse(girlBuf.slice(0), '', (g) => res(g.userData.vrm), rej); });
}
/* Mixamo 클립 → VRM 정규화 본으로 리타게팅 (three-vrm 공식 예제와 같은 방식) */
function retargetClip(clip, src, vrm) {
  const tracks = [], qi = new THREE.Quaternion(), qp = new THREE.Quaternion(), qa = new THREE.Quaternion();
  const mh = src.getObjectByName('mixamorigHips').position.y;
  const vy = vrm.humanoid.getNormalizedBoneNode('hips').getWorldPosition(new THREE.Vector3()).y - vrm.scene.getWorldPosition(new THREE.Vector3()).y;
  const sc = vy / mh;
  for (const t of clip.tracks) {
    const [mn, prop] = t.name.split('.'); const bn = VRM_MAP[mn.replace('mixamorig', '')]; if (!bn) continue;
    const node = vrm.humanoid.getNormalizedBoneNode(bn), mx = src.getObjectByName(mn); if (!node || !mx) continue;
    mx.getWorldQuaternion(qi).invert(); mx.parent.getWorldQuaternion(qp);
    if (prop === 'quaternion') {
      const v = t.values.slice();
      for (let i = 0; i < v.length; i += 4) { qa.fromArray(v, i); qa.premultiply(qp).multiply(qi); qa.toArray(v, i); }
      tracks.push(new THREE.QuaternionKeyframeTrack(node.name + '.quaternion', t.times, v));
    } else if (prop === 'position' && bn === 'hips') {
      tracks.push(new THREE.VectorKeyframeTrack(node.name + '.position', t.times, Array.from(t.values, (v) => v * sc)));
    }
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}
/* 기본 모델 그대로 사용 (외형 개조 없음) */
function styleGirl(vrm) {
  vrm.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
}
async function makeVrmRig(team, height) {
  const vrm = await loadVrmRaw();
  if (!VRM_CLIPS) { VRM_CLIPS = {}; for (const k of ['idle', 'walk', 'run']) VRM_CLIPS[k] = retargetClip(MODELS.xbot.clips[k], MODELS.xbot.scene, vrm); }
  const obj = vrm.scene; obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj), s = height / (box.max.y - box.min.y);
  MODELS.girl = MODELS.girl || { minY: box.min.y, height: box.max.y - box.min.y, clips: {}, scene: null };
  styleGirl(vrm);
  obj.scale.setScalar(s); obj.position.y = -box.min.y * s;
  const grp = new THREE.Group(); grp.add(obj);
  const mixer = new THREE.AnimationMixer(obj), acts = {};
  for (const k of ['idle', 'walk', 'run']) { acts[k] = mixer.clipAction(VRM_CLIPS[k]); acts[k].play(); acts[k].setEffectiveWeight(k === 'idle' ? 1 : 0); }
  const B = (n) => vrm.humanoid.getNormalizedBoneNode(n);
  const bones = { Spine1: B('chest'), Spine2: B('upperChest') || B('chest'), RightArm: B('rightUpperArm'), RightForeArm: B('rightLowerArm'), LeftArm: B('leftUpperArm'), LeftForeArm: B('leftLowerArm'), Head: B('head'), Hips: B('hips'), RightHand: B('rightHand') };
  const rig = { grp, obj, mixer, acts, bones, cur: 'idle', scale: s, vrm }; captureRest(rig); return rig;
}
async function buildHeroRig(defKey, team) {
  const def = HERO_DEFS[defKey];
  if (def.model === 'girl') return await makeVrmRig(team, 1.82);
  return makeRig(def.model, 1.95, team, 0.12);
}

/* ------------------------------ 영웅 정의 ------------------------------
   스킬 순서 = [Q, W, E, R]. 수치 단위: 1 = 100uu(LoL 기준) → 이동속도 335 = 3.35/s, 사거리 550 ≈ 5.5~6.4
   aim: 'self' | 'line'(방향) | 'ground'(지점) | 'dash'(도약, 드래그 세기로 거리 조절) */
const MAGIC = { type: 'magic' };
const rk = (arr, r) => arr[Math.max(0, Math.min(arr.length - 1, r - 1))];
const regenPct = (h) => 0.002 + 0.003 * (h.level - 1) / (MAX_LV - 1);   // 베타 패시브 기본 회복률: 레벨 1 = 0.2%/초 → 레벨 12 = 0.5%/초
const HERO_DEFS = {
  vanguard: {
    id: 'vanguard', name: '뱅가드', title: '원거리 딜러 · 소총 사수', model: 'soldier', melee: false, pspeed: 20, proj: [0x9fe0ff, 0xffb0a0],
    base: { hp: 500, hpg: 85, mp: 300, mpg: 40, ad: 50, adg: 3.2, ap: 0, apg: 0, armor: 24, armorg: 3.4, mr: 30, mrg: 1.25, as: 0.7, asg: 0.025, ms: 335, range: 6.4, hr: 1.2 },
    lw: [3, 1.6, 1.8, 0], build: ['dsword', 'bAs', 'recurve', 'rapid', 'l_rage', 'l_vamp', 'chain', 'lastwhisper', 'l_edge', 'giant'],
    passive: {
      name: '집중 사격', ic: '🎯', desc: '기본 공격 시 7초간 공격력 +2% (최대 10중첩, 공격할 때마다 지속시간 갱신)',
      tick(h, dt) { const P = h.pst; if (P.t > 0) { P.t -= dt; if (P.t <= 0) P.n = 0; } h.adMul = 1 + 0.02 * P.n; },
      onAttack(h) { const P = h.pst; P.n = Math.min(10, P.n + 1); P.t = 7; },
      text(h) { return h.pst.n ? '공격력 +' + h.pst.n * 2 + '% (' + h.pst.n + ')' : ''; },
    },
    sk: [
      { name: '과열 사격', ic: '⏩', max: 5, cd: [15, 14, 13, 12, 11], mana: [40, 45, 50, 55, 60], aim: 'self', cast: 0.08, rec: 0.3, pose: 'q',
        desc: '6초 동안 공격 속도 +30/35/40/45/50%.',
        fire(h, c) { h.asbT = 6; h.asbAmt = rk([0.3, 0.35, 0.4, 0.45, 0.5], c.r); SND.shield(h.x); decal('ring', h.x, h.z, 0.5, 2.6, 0xffd070, 0.5, 0.7); burst(h.x, 1.2, h.z, 0xffd070, 10, 4, 0.5); } },
      { name: '파쇄 유탄', ic: '💣', max: 5, cd: [10, 10, 10, 10, 10], mana: [60, 65, 70, 75, 80], aim: 'ground', range: 8, radius: 2.6, cast: 0.25, rec: 0.35, pose: 'w',
        desc: '지정한 위치로 폭발 구체를 던진다. 도착하면 폭발해 주변 적에게 물리 피해 (70~230 + 공격력 60%).',
        fire(h, c) { lobShot(h, c.tx, c.tz, { speed: 11, radius: 2.6, dmg: rk([70, 110, 150, 190, 230], c.r) + 0.6 * h.ad, color: 0xffa040 }); } },
      { name: '도약', ic: '⚡', max: 5, cd: [12, 11, 10, 9, 8], mana: [40, 40, 40, 40, 40], aim: 'dash', range: 4.2, cast: 0.04, rec: 0.25, pose: 'e', mv: true,
        desc: '바라보는 방향으로 짧게 도약한다. (드래그로 거리 조절)',
        fire(h, c) { h.dash = { dx: c.dx, dz: c.dz, t: 0, dur: 0.22, sp: c.dist / 0.22 }; SND.dash(h.x); burst(h.x, 0.6, h.z, 0xcfefff, 10, 4, 0.5); decal('ring', h.x, h.z, 0.4, 2, 0xcfefff, 0.4, 0.6); } },
      { name: '궤도 미사일', ic: '🚀', max: 3, cd: [90, 90, 90], mana: [100, 120, 140], aim: 'line', range: 22, w: 1.3, cast: 0.45, rec: 0.5, pose: 'r',
        desc: '강력한 미사일을 직선으로 발사한다. 날아가는 중 R을 다시 누르면 그 자리에서 폭파. 적 영웅에 닿거나 끝까지 가면 자동 폭발 (물리 피해 200/300/400 + 공격력 100%).',
        recast(h) { const p = h.missile; if (p && !p.finished) { p.det = true; return true; } return false; },
        fire(h, c) {
          const dmg = rk([200, 300, 400], c.r) + 1.0 * h.ad, boom = (p) => explode(p.owner, p.x, p.z, 3.2, dmg, { structs: true });
          h.missile = addProj({ line: true, heroOnly: true, len: 1.7, rad: 0.34, x: h.x + c.dx * 0.9, y: 1.5, z: h.z + c.dz * 0.9, dx: c.dx, dz: c.dz, speed: 14, range: 22, width: 0.9, team: h.team, owner: h, color: 0xff8a3a,
            onHit: (p) => { boom(p); return true; }, onEnd: boom });
          SND.q(h.x); burst(h.x + c.dx, 1.4, h.z + c.dz, 0xffa040, 10, 4, 0.4);
        } },
    ],
    bot(h, c) {
      const { foe, fd, fp, roll, ang } = c, dx = Math.sin(ang), dz = Math.cos(ang);
      if (h.missile && !h.missile.finished) { const m = h.missile; for (const e of G.heroes) if (e.team !== h.team && !e.dead && Math.hypot(e.x - m.x, e.z - m.z) < 2.7) { castSkill(h, 3, null, null, null); break; } return; }
      if (roll && fd < 16 && canCast(h, 3) && (fp < 0.65 || foe.hp < 380)) castSkill(h, 3, dx, dz, 1);
      else if (roll && fd < 9.5 && canCast(h, 1)) castSkill(h, 1, dx, dz, Math.min(1, fd / 8));
      if (roll && fd < h.range + 1 && canCast(h, 0)) castSkill(h, 0);
      if (fd < 3.2 && canCast(h, 2) && roll) castSkill(h, 2, -dx, -dz, 1);
    },
    esc(h, foe, dir) { if (canCast(h, 2)) castSkill(h, 2, dir, -h.z * 0.1, 1); },
  },

  beta: {
    id: 'beta', name: '베타', title: '근거리 전사 · 돌격', model: 'xbot', melee: true, pspeed: 0, proj: [0x9fe0ff, 0xffb0a0],
    base: { hp: 600, hpg: 95, mp: 250, mpg: 30, ad: 60, adg: 3.5, ap: 0, apg: 0, armor: 30, armorg: 3.8, mr: 32, mrg: 1.25, as: 0.65, asg: 0.02, ms: 345, range: 2.7, hr: 1.8 },
    lw: [2, 1.5, 2, 0], build: ['dshield', 'bArm', 'dshield2', 'chain', 'l_thorn', 'giant', 'l_guard', 'bruiser', 'l_titan'],
    passive: {
      name: '재생의 의지', ic: '💚', desc: '전투 중 매초 최대 체력의 0.2%(레벨 12에는 0.5%)를 회복한다. 피해를 입을 때마다 회복량이 25%씩 증가 (최대 20중첩, 6초간 피해가 없으면 초기화)',
      tick(h, dt) {
        const P = h.pst; if (P.t > 0) { P.t -= dt; if (P.t <= 0) P.n = 0; }
        if (G.t - Math.max(h.lastDmgT, h.lastDealT) < 3.5) h.hp = Math.min(h.maxhp, h.hp + h.maxhp * regenPct(h) * (1 + 0.25 * P.n) * dt);
      },
      onHurt(h, src) { const P = h.pst; if (G.t - P.last > 0.3) { P.last = G.t; P.n = Math.min(20, P.n + 1); P.t = 6; } },
      text(h) { return h.pst.n ? '재생 ×' + (1 + 0.25 * h.pst.n).toFixed(2) + ' (' + h.pst.n + ')' : ''; },
    },
    sk: [
      { name: '돌진 강타', ic: '🐗', max: 5, cd: [13, 12, 11, 10, 9], mana: [40, 40, 45, 45, 50], aim: 'line', range: 6.5, w: 1.9, auto: 9, cast: 0.1, rec: 0.3, pose: 'q', mv: true,
        desc: '앞으로 돌진하며 피해를 준다. 부딪힌 적은 돌진이 끝날 때까지 밀려난다 (물리 피해 60~220 + 공격력 50%).',
        fire(h, c) { h.dash = { dx: c.dx, dz: c.dz, t: 0, dur: 0.36, sp: 6.5 / 0.36, push: true, hit: new Set(), pushed: [], dmg: rk([60, 100, 140, 180, 220], c.r) + 0.5 * h.ad }; SND.dash(h.x); burst(h.x, 0.8, h.z, 0xffffff, 10, 4, 0.4); } },
      { name: '철벽 태세', ic: '🛡', max: 5, cd: [18, 17, 16, 15, 14], mana: [50, 50, 55, 55, 60], aim: 'self', cast: 0.08, rec: 0.3, pose: 'w',
        desc: '4초 동안 받는 피해 30/40/50/60/70% 감소.',
        fire(h, c) { h.dr = rk([0.3, 0.4, 0.5, 0.6, 0.7], c.r); h.drT = 4; SND.shield(h.x); decal('ring', h.x, h.z, 0.5, 3, 0x9fe0ff, 0.5, 0.7); burst(h.x, 1.2, h.z, 0x9fe0ff, 12, 4, 0.5); } },
      { name: '대지 강타', ic: '💥', max: 5, cd: [12, 11, 10, 9, 8], mana: [45, 45, 50, 50, 55], aim: 'line', range: 3.8, w: 3.4, auto: 5, cast: 0.35, rec: 0.35, pose: 'e',
        desc: '전방의 적들을 띄워 올리며 물리 피해 (70~230 + 공격력 60%, 0.8~1.2초 공중).',
        fire(h, c) {
          const dmg = rk([70, 110, 150, 190, 230], c.r) + 0.6 * h.ad, air = rk([0.8, 0.9, 1.0, 1.1, 1.2], c.r);
          for (const { u } of foesRect(h, c.dx, c.dz, 3.8, 1.7)) { damage(h, u, dmg); if (!u.dead) applyStun(u, air, true); burst(u.x, 1, u.z, 0xffe0a0, 8, 4, 0.5); }
          const px = h.x + c.dx * 2, pz = h.z + c.dz * 2; decal('disc', px, pz, 2, 2, 0xffc070, 0.35, 0.4); decal('ring', px, pz, 0.8, 2.6, 0xffffff, 0.45, 0.8); SND.boom(px); G.shake = Math.max(G.shake, 0.2);
        } },
      { name: '강제 소환', ic: '🪝', max: 3, cd: [100, 90, 80], mana: [100, 110, 120], aim: 'line', range: 10, w: 4.2, auto: 11, cast: 0.5, rec: 0.5, pose: 'r',
        desc: '전방의 적들을 자신의 앞으로 끌어당기며 큰 물리 피해 (200/300/400 + 공격력 100%).',
        fire(h, c) {
          const dmg = rk([200, 300, 400], c.r) + 1.0 * h.ad, hits = foesRect(h, c.dx, c.dz, 10, 2.1).sort((a, b) => a.along - b.along);
          hits.forEach(({ u }, k) => {
            damage(h, u, dmg); if (u.dead) return; const off = ((k % 3) - 1) * 0.9, d0 = 1.9 + Math.floor(k / 3) * 0.9;
            u.pull = { sx: u.x, sz: u.z, tx: h.x + c.dx * d0 - c.dz * off, tz: h.z + c.dz * d0 + c.dx * off, t: 0, dur: 0.4 }; applyStun(u, 0.55, false); u.airDur = 0; burst(u.x, 1, u.z, 0xffffff, 8, 4, 0.4);
          });
          decal('beam', h.x + c.dx * 5, h.z + c.dz * 5, 2, 2, 0x9fe0ff, 0.35, 0.5); SND.boom(h.x); G.shake = Math.max(G.shake, 0.25);
        } },
    ],
    bot(h, c) {
      const { foe, fd, fp, roll, ang } = c, dx = Math.sin(ang), dz = Math.cos(ang);
      if (roll && fd < 9.5 && canCast(h, 3) && fp < 0.75) castSkill(h, 3, dx, dz, 1);
      else if (roll && fd > 3.4 && fd < 7 && canCast(h, 0)) castSkill(h, 0, dx, dz, 1);
      if (roll && fd < 3.4 && canCast(h, 2)) castSkill(h, 2, dx, dz, 1);
      if (roll && G.t - h.lastHeroHitT < 1.2 && fd < 5 && canCast(h, 1)) castSkill(h, 1);
    },
    ready(h) { return canCast(h, 0) || canCast(h, 3) || canCast(h, 2); },
    esc(h, foe, dir) { if (canCast(h, 1)) castSkill(h, 1); },
  },

  harin: {
    id: 'harin', name: '하린', title: '점액 마녀 · 근접 탱커 메이지', model: 'girl', melee: true, pspeed: 0, proj: [0x6fe8b0, 0x4fd8c8],
    base: { hp: 580, hpg: 92, mp: 380, mpg: 45, ad: 48, adg: 2.8, ap: 0, apg: 0, armor: 30, armorg: 3.5, mr: 36, mrg: 1.5, as: 0.62, asg: 0.02, ms: 345, range: 2.7, hr: 1.6 },
    lw: [1.5, 2, 2, 0], build: ['dshield', 'bArm', 'dshield2', 'apdring', 'l_font', 'chain', 'giant', 'l_guard', 'l_thorn'],
    passive: {
      name: '점액 코팅', ic: '🫧',
      desc: '기본 공격(2회 적중마다 +1)과 스킬이 적 영웅에게 점액 중첩(최대 5)을 쌓는다. 하린이 영향을 주지 않은 지 4초(하린과 3.5 이내이면 계속 갱신)가 지나면 1초에 1중첩씩 줄어든다. '
        + '중첩당 주는 피해 -7.6%(5중첩 -38%, 모든 피해에 곱연산 하나)와 이동 속도 감소(1~4중첩 4/8/12/17%, 5중첩 28%). '
        + '5중첩이면 이동 스킬(돌진·도약·점멸) 사용 불가(중첩이 유지되는 동안). 하린이 5중첩 적 영웅 4 이내에 있으면 초당 최대 체력의 (0.6% + 0.03%×레벨) 회복. '
        + '또한 하린이 둔화시킨 적 하나당 (둔화율 × 초당 최대 체력 1.5%)를 회복한다(미니언은 1/3, 합계 상한 1.2 = 둔화율 40% 영웅 3명 분). 기본 주문력 0, 레벨당 성장 없음.',
      tick(h, dt) {},
      onHit(h, t) { if (t.type === 'hero' && !t.dead && (h.pst.n = (h.pst.n || 0) + 1) % 2 === 0) addSlime(t, h, 1); },
      text(h) {
        let b = null; for (const e of G.heroes) if (e.team !== h.team && !e.dead && e.sl > 0 && e.slSrc === h && (!b || e.sl > b.sl)) b = e;
        return (b ? '🟢' + b.sl + '/' + SL_MAX + ' ' : '') + (h.slRegen > 0.001 ? '💚+' + (h.slRegen * 100).toFixed(1) + '%/s' : '');
      },
    },
    sk: [
      { name: '점액 낚아채기', ic: '🪱', max: 5, cd: [11, 10, 9, 8.5, 8], mana: [50, 52, 54, 56, 58], aim: 'line', range: 5.5, w: 4, auto: 6.5, cast: 0.2, rec: 0.3, pose: 'q',
        desc: '전방 부채꼴(5.5, 좌우 약 35°)의 모든 적(미니언 포함)에게 마법 피해(22/34/46/58/70 + 최대 체력 4% + 주문력 20%, 미니언에겐 70%)를 주고 하린 앞 약 2 거리까지 끌어당긴다(0.3초 기절). 적 영웅은 점액 +2. 라인: 원거리 미니언을 끌어와 막타·웨이브 위치 조절.',
        fire(h, c) {
          const dmg = rk([22, 34, 46, 58, 70], c.r) + 0.04 * h.maxhp + 0.2 * h.ap;
          for (const u of G.units) {
            if (u.dead || u.team === h.team || u.structure || !targetable(u)) continue;
            const rx = u.x - h.x, rz = u.z - h.z, d = Math.hypot(rx, rz) || 1;
            if (d - u.r * 0.5 > 5.5 || (rx * c.dx + rz * c.dz) / d < 0.82) continue;
            damage(h, u, u.type === 'hero' ? dmg : dmg * 0.7, MAGIC);
            if (!u.dead) { pullToFront(h, u); addSlime(u, h, 2); burst(u.x, 1.2, u.z, 0x6fe8b0, 8, 4, 0.5); }
          }
          decal('disc', h.x + c.dx * 3, h.z + c.dz * 3, 3.2, 3.2, 0x6fe8b0, 0.3, 0.3); SND.q(h.x);
        } },
      { name: '점액 포옹', ic: '🍯', max: 5, cd: [9, 8.5, 7.5, 6.5, 6], mana: [60, 62, 64, 66, 68], aim: 'line', range: 4, w: 1.4, auto: 5, cast: 0.1, rec: 0.2, pose: 'w', mv: true,
        desc: '4 이내의 적(영웅 우선, 미니언 가능)에게 짧게 달려가 달라붙는다: 대상은 0.6/0.9/1.2/1.5/1.8초 동안 속박되고, 매초 마법 지속 피해(10/14/18/22/26 + 최대 체력 2% + 주문력 15%)를 받으며 하린은 입힌 피해의 40%(미니언 30%)를 회복한다. 적 영웅은 점액 +1, 이후 1초마다 +1. 붙어 있는 동안 하린도 이동·돌진·도약(E)을 할 수 없지만 공격과 다른 스킬(Q 등)은 가능. 하린이 기절·속박·끌려감·공중 상태가 되거나 대상이 죽을 때만 일찍 풀린다. 점액 도약(E)으로 늪을 깐 뒤 그 안에서 붙는 것이 기본 콤보. 대상이 없으면 마나를 돌려받는다.',
        fire(h, c) {
          let tg = null, bs = 1e9;
          for (const u of G.units) {
            if (u.dead || u.team === h.team || u.structure || !targetable(u)) continue;
            const rx = u.x - h.x, rz = u.z - h.z, l = Math.hypot(rx, rz) || 1, d = l - u.r * 0.5; if (d > 4) continue;
            const sc = (u.type === 'hero' ? 0 : 100) + d - 2 * (rx * c.dx + rz * c.dz) / l; if (sc < bs) { bs = sc; tg = u; }
          }
          if (!tg) { h.cd[1] = 1; h.mp += skMana(h, 1); return; }
          const rx = tg.x - h.x, rz = tg.z - h.z, l = Math.hypot(rx, rz) || 1, stop = h.r + tg.r * 0.6 + 0.3;
          if (l > stop + 0.2) { const tr = l - stop, dd = Math.max(0.08, tr / 16); h.dash = { t: 0, dur: dd, dx: rx / l, dz: rz / l, sp: tr / dd }; }
          h.att = { tgt: tg, t: 0, dur: rk([0.6, 0.9, 1.2, 1.5, 1.8], c.r), tick: 0, sec: 0, r: c.r };
          addSlime(tg, h, 1); decal('ring', tg.x, tg.z, 0.4, 1.8, 0x6fe8b0, 0.5, 0.7); floater(tg.x, tg.h + 0.9, tg.z, '점액 포옹!', '#9ff0c8', false); SND.shield(h.x);
        } },
      { name: '점액 도약', ic: '🟢', max: 5, cd: [18, 17, 16, 15, 14], mana: [70, 74, 78, 82, 86], aim: 'ground', range: 6.5, radius: 3, cast: 0.1, rec: 0.2, pose: 'e', mv: true,
        desc: '지정한 지점(6.5)으로 짧게 도약해(0.35초) 착지 시 주변 2.4의 적에게 마법 피해(20/30/40/50/60 + 최대 체력 3% + 주문력 15%)를 주고 반지름 3의 점액 늪을 4초 동안 만든다. 늪 안의 적은 25/30/35/40/45% 둔화되고 적 영웅은 0.8초마다 점액 +1. 늪 안의 미니언은 초당 마법 지속 피해(12/17/22/27/32 + 최대 체력 1.5% + 주문력 10%)를 받고, 하린은 미니언 1마리당(최대 6) 초당 마나 1.5와 최대 체력 0.15%를 얻는다.',
        fire(h, c) {
          const d = Math.hypot(c.tx - h.x, c.tz - h.z), dur = 0.35; decal('ring', c.tx, c.tz, 0.5, 3, 0x6fe8b0, dur + 0.1, 0.6);
          if (d < 0.3) { landSwamp(h, h.x, h.z, c.r); return; }
          h.dash = { t: 0, dur, dx: c.dx, dz: c.dz, sp: d / dur, leap: true, land: (hh) => landSwamp(hh, hh.x, hh.z, c.r) }; SND.q(h.x);
        } },
      { name: '점액 연결', ic: '🔗', max: 3, cd: [100, 90, 80], mana: [90, 100, 110], aim: 'line', range: 8.5, w: 1.2, auto: 9.5, cast: 0.4, rec: 0.4, pose: 'r',
        recast(h) { if (h.link) { endLink(h, true); return true; } return false; },
        desc: '8.5 거리의 직선상 첫 적 영웅에게 점액 밧줄을 건다. 연결된 동안 대상이 3보다 멀어지면 거리에 비례해 하린 쪽으로 끌려온다(초당 (거리-3)×1.1/1.4/1.7). 시간 제한은 없고, 대상이 11 이상 멀어지거나 한쪽이 죽거나 하린이 1초 넘게 기절·공중·끌려가거나 R을 다시 누르거나 마나(유지비 초당 14/12/10)가 바닥나면 끊어진다. 마법 피해는 아주 낮고(초당 5/7/9 + 최대 체력 0.8% + 주문력 5%), 대상은 0.8초마다 점액 +1, 하린은 초당 최대 체력의 1.0/1.3/1.6%를 회복한다. 쿨타임은 연결이 끊긴 뒤부터 흐른다. 5중첩이면 대상은 이동 스킬을 못 쓰므로, 중첩이 쌓이기 전에 긴 돌진으로 거리를 벌려야 한다.',
        fire(h, c) {
          addProj({ line: true, heroOnly: true, len: 1.8, rad: 0.25, x: h.x + c.dx * 0.8, y: 1.5, z: h.z + c.dz * 0.8, dx: c.dx, dz: c.dz, speed: 24, range: 8.5, width: 0.9, team: h.team, owner: h, color: 0x6fe8b0,
            onHit: (p, u) => { startLink(h, u, c.r); return true; } });
          SND.q(h.x);
        } },
    ],
    ready(h) { return canCast(h, 0) || canCast(h, 1) || canCast(h, 2); },
    bot(h, c) {
      const { fd, roll, ang } = c, dx = Math.sin(ang), dz = Math.cos(ang);
      if (roll && fd > 2.8 && fd < 5.4 && canCast(h, 0)) castSkill(h, 0, dx, dz, 1);
      else if (roll && fd < 4 && canCast(h, 1)) castSkill(h, 1, dx, dz, 1);
      if (roll && fd < 6 && canCast(h, 2)) castSkill(h, 2, dx, dz, Math.min(1, fd / 6.5));
    },
    esc(h, foe, dir) { if (canCast(h, 2)) castSkill(h, 2, h.x - foe.x, h.z - foe.z, 1); },
    gtick(h, dt) { harinTick(h, dt); },
  },
};
const HERO_KEYS = ['vanguard', 'beta', 'harin'];

/* ------------------------------ 구조물 ------------------------------ */
function makeTowerMesh(team, big) {
  const g = new THREE.Group();
  const stone = new THREE.MeshLambertMaterial({ color: 0x9aa1ad });
  const dark = new THREE.MeshLambertMaterial({ color: 0x5b6270 });
  const glow = new THREE.MeshBasicMaterial({ color: COL[team] });
  const add = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  if (!big) {
    add(new THREE.CylinderGeometry(1.9, 2.2, 0.8, 10), dark, 0.4);
    add(new THREE.CylinderGeometry(1.1, 1.5, 4.2, 10), stone, 2.9);
    add(new THREE.CylinderGeometry(1.6, 1.2, 0.6, 10), dark, 5.2);
    const ring = add(new THREE.TorusGeometry(1.25, 0.1, 6, 20), glow, 3.2); ring.rotation.x = Math.PI / 2;
    g.crystal = add(new THREE.OctahedronGeometry(0.75), glow, 6.2);
  } else {
    add(new THREE.CylinderGeometry(3.2, 3.8, 1, 12), dark, 0.5);
    add(new THREE.CylinderGeometry(2.2, 2.8, 2.2, 12), stone, 2.1);
    const ring = add(new THREE.TorusGeometry(2.5, 0.14, 6, 24), glow, 2.7); ring.rotation.x = Math.PI / 2;
    g.crystal = add(new THREE.OctahedronGeometry(1.7), glow, 5.2); g.crystal.scale.y = 1.5;
  }
  g.glowMat = glow; g.scale.setScalar(big ? 0.72 : 0.66); return g;
}
function makeStructure(team, kind, x) {
  const big = kind === 'nexus';
  const u = mkUnit({
    type: kind, team, x, z: 0, r: big ? 2.0 : 1.25, hp: big ? 3200 : 2400, armor: big ? 40 : 30, mr: big ? 40 : 30, structure: true, h: big ? 5.4 : 5.2,
    dmg: 125, as: 0.8, range: 7.8, tstack: 0, tlast: null,
  });
  u.maxhp = u.hp; u.obj = makeTowerMesh(team, big); u.obj.position.set(x, 0, 0); scene.add(u.obj);
  G.units.push(u); return u;
}

/* ------------------------------ 영웅 ------------------------------ */
/* ------------------------------ 아이템 (레시피 시스템) ------------------------------
   tier: start(시작 아이템) / basic(기본) / epic(서사) / legend(전설) / boots1(조잡한 장화) / boots2(장화 업그레이드)
   cost = 완성품의 총 가격. 구매 시 보유한 하위 재료(재귀)를 소모하고 (cost − 소모 재료 가격)만 지불. 판매가 = floor(70%).
   stats 키: hp mp ad ap as(분율) armor ms(고정값, 25 = +0.25) hpRegen mpRegen lifesteal omni(모든 피해 흡혈) armorPen(분율) hsp(보호막·회복 효과)
             slowRes onHit(평타 추가 피해) onHitSlow(평타 둔화율) thorns(피해 반사) apMul(주문력 배율 보너스) oocMs(비전투 이속 비율) lowShield(저체력 보호막) */
const ITEM_VAL = { hp: 1.7, mp: 0.9, ad: 24, ap: 13, as: 1900, armor: 18, ms: 8, hpRegen: 70, mpRegen: 60, lifesteal: 2800, omni: 3200, armorPen: 3000, hsp: 1500, slowRes: 1000, onHit: 15, onHitSlow: 800, thorns: 2500, apMul: 3000, oocMs: 3000, lowShield: 400 };
const ITEMS = [];
(function buildItems() {
  const M = {};
  const I = (id, name, ic, tier, from, stats, passive, cost) => {
    if (cost == null) {
      let v = 0; for (const k in stats) v += (ITEM_VAL[k] || 0) * stats[k];
      cost = Math.round(v * 0.85 / 10) * 10;   // 0.85: 골드 수급량에 맞춘 가격 계수
      const cs = from.reduce((a, f) => a + M[f].cost, 0);
      if (from.length) cost = Math.max(cost, cs + 40);
    }
    const it = { id, name, ic, tier, cost, from, stats, uniq: tier === 'boots1' || tier === 'boots2' ? 'boots' : null, passive: passive || null };
    M[id] = it; ITEMS.push(it);
  };
  // --- 시작 아이템 ---
  I('dsword', '도란의 검', '🗡', 'start', [], { hp: 70, ad: 8, lifesteal: 0.03 }, null, 350);
  I('dring', '도란의 반지', '💍', 'start', [], { hp: 60, ap: 15, mpRegen: 1 }, null, 350);
  I('dshield', '도란의 방패', '🛡', 'start', [], { hp: 100, armor: 6, hpRegen: 1.5 }, null, 350);
  // --- 기본 ---
  I('ad1', '롱소드', '⚔', 'basic', [], { ad: 10 });
  I('as1', '단검', '🔪', 'basic', [], { as: 0.15 });
  I('hp1', '루비 수정', '🔴', 'basic', [], { hp: 150 });
  I('ar1', '천 갑옷', '🧥', 'basic', [], { armor: 15 });
  I('ap1', '증폭의 책', '📖', 'basic', [], { ap: 20 });
  I('mp1', '사파이어 수정', '💎', 'basic', [], { mp: 200 });
  I('hr1', '재생의 구슬', '🌿', 'basic', [], { hpRegen: 2 });
  I('mr1', '마나 구슬', '🔷', 'basic', [], { mpRegen: 1.5 });
  I('ls1', '흡혈의 낫', '🩸', 'basic', [], { ad: 6, lifesteal: 0.05 });
  I('hs1', '치유의 보주', '💚', 'basic', [], { ap: 12, hsp: 0.1 });
  // --- 장화 ---
  I('boots1', '조잡한 장화', '👢', 'boots1', [], { ms: 25 }, null, 250);
  I('bArm', '강철 장화', '🥾', 'boots2', ['boots1'], { armor: 22, ms: 25 }, null, 550);
  I('bMag', '마법사의 신발', '🧙', 'boots2', ['boots1'], { ap: 28, ms: 25 }, null, 600);
  I('bAs', '광전사의 군화', '⚡', 'boots2', ['boots1'], { as: 0.25, ms: 25 }, null, 650);
  I('bSwift', '신속의 장화', '💨', 'boots2', ['boots1'], { ms: 45, slowRes: 0.2 }, null, 600);
  I('bMana', '마나 장화', '🔮', 'boots2', ['boots1'], { mp: 250, mpRegen: 2, ms: 25 }, null, 550);
  I('bRegen', '회복 장화', '🍃', 'boots2', ['boots1'], { hp: 120, hpRegen: 2.5, ms: 25 }, null, 550);
  I('bMerc', '수은 장화', '🧪', 'boots2', ['boots1'], { hp: 100, slowRes: 0.4, ms: 25 }, null, 600);
  // --- 서사 ---
  I('bfs', '대검', '🗡', 'epic', ['ad1', 'ad1'], { ad: 26 });
  I('rapid', '속사포', '🔫', 'epic', ['as1', 'as1'], { as: 0.35 });
  I('recurve', '휘어진 활', '🏹', 'epic', ['as1', 'ad1'], { as: 0.2, ad: 12, onHit: 12 }, '기본 공격 적중 시 추가 피해 12');
  I('bloodblade', '흡혈검', '🩸', 'epic', ['ls1', 'ad1'], { ad: 20, lifesteal: 0.1 });
  I('lastwhisper', '속삭임의 단검', '🥷', 'epic', ['ad1', 'ar1'], { ad: 16, armor: 10, armorPen: 0.12 });
  I('hunter', '사냥꾼의 칼날', '🪓', 'epic', ['ad1', 'as1'], { ad: 18, as: 0.12, ms: 20 });
  I('bruiser', '투사의 검', '🏴', 'epic', ['dsword', 'ad1'], { ad: 22, hp: 200, lifesteal: 0.05 });
  I('apstaff', '마법 지팡이', '🔮', 'epic', ['ap1', 'ap1'], { ap: 48 });
  I('apdring', '지식의 반지', '📿', 'epic', ['dring', 'ap1'], { ap: 42, hp: 140, mpRegen: 1.5 });
  I('apmana', '마도서', '📚', 'epic', ['ap1', 'mp1'], { ap: 30, mp: 300, mpRegen: 1.5 });
  I('spirit', '정령의 지팡이', '✨', 'epic', ['hs1', 'ap1'], { ap: 34, hsp: 0.2, hpRegen: 2 });
  I('giant', '거인의 허리띠', '💪', 'epic', ['hp1', 'hp1'], { hp: 420 });
  I('chain', '사슬 갑옷', '⛓', 'epic', ['ar1', 'ar1'], { armor: 42 });
  I('regen', '재생의 갑주', '🌳', 'epic', ['hr1', 'hp1'], { hp: 260, hpRegen: 5 });
  I('dshield2', '강화 방패', '🔰', 'epic', ['dshield', 'ar1'], { hp: 200, armor: 22, hpRegen: 2.5 });
  I('frostshard', '서리 송곳니', '❄', 'epic', ['as1', 'hp1'], { as: 0.2, hp: 180, onHitSlow: 0.2 }, '기본 공격 적중 시 1.2초간 적의 이동 속도 20% 감소');
  I('tear', '마력의 눈물', '💧', 'epic', ['mp1', 'mr1'], { mp: 450, mpRegen: 3.5 });
  // --- 전설 ---
  I('l_rage', '폭풍의 총', '⛈', 'legend', ['rapid', 'recurve'], { as: 0.55, ad: 14, onHit: 20 }, '기본 공격 적중 시 추가 피해 20');
  I('l_edge', '파멸의 대검', '☠', 'legend', ['bfs', 'lastwhisper'], { ad: 48, armor: 10, armorPen: 0.3 }, '약점 노출: 대상 방어력의 30%를 무시하고 피해를 줍니다');
  I('l_vamp', '피의 갈망', '🧛', 'legend', ['bloodblade', 'bfs'], { ad: 42, hp: 150, lifesteal: 0.18 }, '체력이 50% 이하이면 생명력 흡수 효과가 2배가 됩니다');
  I('l_wiz', '파멸의 마법봉', '🪄', 'legend', ['apstaff', 'apmana'], { ap: 80, mp: 350, mpRegen: 2, apMul: 0.2 }, '주문력이 추가로 20% 증가합니다');
  I('l_soul', '영혼 약탈자', '👻', 'legend', ['apstaff', 'apdring'], { ap: 70, hp: 300, omni: 0.12 }, '모든 피해(스킬 포함)의 12%를 체력으로 회복합니다 (미니언 대상은 1/3)');
  I('l_guard', '수호 천사', '😇', 'legend', ['chain', 'giant'], { armor: 45, hp: 450, lowShield: 1 }, '체력이 30% 이하가 되면 보호막(200 + 최대 체력의 12%)을 얻습니다 (재사용 60초)');
  I('l_thorn', '가시 갑옷', '🌵', 'legend', ['chain', 'dshield2'], { armor: 60, hp: 350, hpRegen: 3, thorns: 0.2 }, '피격 시 받은 피해의 20%를 공격자에게 되돌려줍니다');
  I('l_titan', '거인 학살자', '🦣', 'legend', ['bruiser', 'giant'], { ad: 38, hp: 520, lifesteal: 0.05, oocMs: 0.1 }, '5초 동안 전투하지 않으면 이동 속도가 10% 증가합니다');
  I('l_frost', '서리여왕의 활', '🥶', 'legend', ['frostshard', 'rapid'], { as: 0.45, ad: 16, hp: 250, onHitSlow: 0.3 }, '기본 공격 적중 시 1.2초간 적의 이동 속도 30% 감소');
  I('l_font', '생명의 샘', '⛲', 'legend', ['apstaff', 'regen'], { ap: 60, hp: 380, hpRegen: 5, hsp: 0.3 }, '보호막·회복 효과가 추가로 30% 증가합니다');
})();
const ITEM = {}; ITEMS.forEach((it) => { ITEM[it.id] = it; });
const itemUpgrades = (id) => ITEMS.filter((it) => it.from.includes(id)).map((it) => it.id);
const itemFull = (id) => ({ ...ITEM[id], fullCost: ITEM[id].cost });
const sellValue = (id) => Math.floor(0.7 * ITEM[id].cost);
function itemDesc(id) {
  const it = ITEM[id], s = it.stats, L = [], pc = (v) => Math.round(v * 100) + '%', n1 = (v) => (Math.round(v * 10) / 10);
  const boots = it.uniq === 'boots';
  if (s.ad) L.push('공격력 +' + s.ad); if (s.ap) L.push('주문력 +' + s.ap); if (s.as) L.push('공격 속도 +' + pc(s.as));
  if (s.hp) L.push('최대 체력 +' + s.hp); if (s.armor) L.push('방어력 +' + s.armor); if (s.mp) L.push('최대 마나 +' + s.mp);
  if (s.hpRegen) L.push('체력 재생 +' + n1(s.hpRegen)); if (s.mpRegen) L.push('마나 재생 +' + n1(s.mpRegen));
  if (s.lifesteal) L.push('생명력 흡수 +' + pc(s.lifesteal)); if (s.omni) L.push('모든 피해 흡혈 +' + pc(s.omni));
  if (s.armorPen) L.push('방어 관통 +' + pc(s.armorPen)); if (s.hsp) L.push('보호막·회복 효과 +' + pc(s.hsp)); if (s.slowRes) L.push('둔화 저항 +' + pc(s.slowRes));
  if (s.ms && !boots) L.push('이동 속도 +' + s.ms);
  if (it.passive) L.push('고유 효과 : ' + it.passive);
  if (boots) L.push('중복 불가 : 이동속도 +' + s.ms);
  return L;
}
const INV_MAX = 6;
/** 레시피 소모 시뮬레이션: pool(보유 id 배열 복사본)에서 id의 재료를 재귀적으로 소모하고 소모한 id 목록을 돌려준다 */
function recipeConsume(id, pool) {
  const used = [];
  for (const c of ITEM[id].from) { const i = pool.indexOf(c); if (i >= 0) { pool.splice(i, 1); used.push(c); } else used.push(...recipeConsume(c, pool)); }
  return used;
}
function buyQuote(h, id) {
  const it = ITEM[id]; if (!it) return { price: 0, consumes: [], slotsAfter: h.inv.length, ok: false, reason: '알 수 없는 아이템' };
  const consumes = recipeConsume(id, h.inv.slice());
  const price = Math.max(0, it.cost - consumes.reduce((a, c) => a + ITEM[c].cost, 0));
  const slotsAfter = h.inv.length - consumes.length + 1;
  let ok = true, reason = '';
  if (slotsAfter > INV_MAX) { ok = false; reason = '인벤토리가 가득 찼습니다'; } else if (h.gold < price) { ok = false; reason = '골드 부족'; }
  return { price, consumes, slotsAfter, ok, reason };
}
function buyItem(h, id) {
  const q = buyQuote(h, id); if (!q.ok) return false;
  for (const c of q.consumes) h.inv.splice(h.inv.indexOf(c), 1);
  h.gold -= q.price; h.inv.push(id); recalc(h); return true;
}
function sellItem(h, i) {
  const id = h.inv[i]; if (id === undefined) return false;
  h.inv.splice(i, 1); h.gold += sellValue(id); recalc(h); return true;
}
const START_BY_HERO = { vanguard: ['dsword', 'dshield', 'dring'], beta: ['dshield', 'dsword', 'dring'], harin: ['dshield', 'dring', 'dsword'] };
const startItemsFor = (h) => (START_BY_HERO[h.defKey] || START_BY_HERO.vanguard).slice();
/** 인벤토리 합산 (장화 이동속도는 가장 높은 하나만) */
function invSum(inv) {
  const S = { hp: 0, mp: 0, ad: 0, ap: 0, as: 0, armor: 0, mr: 0, magicPen: 0, ms: 0, hpRegen: 0, mpRegen: 0, lifesteal: 0, omni: 0, armorPen: 0, hsp: 0, slowRes: 0, onHit: 0, onHitSlow: 0, thorns: 0, apMul: 0, oocMs: 0, lowShield: 0 };
  let bootMs = 0;
  for (const id of inv) {
    const it = ITEM[id]; if (!it) continue;
    for (const k in it.stats) { if (k === 'ms' && it.uniq === 'boots') bootMs = Math.max(bootMs, it.stats.ms); else S[k] += it.stats[k]; }
  }
  S.ms += bootMs; return S;
}
const xpNeed = (lv) => 110 + 70 * lv;
const MAX_LV = 12;
const R_LEVELS = [4, 8, 12];
const skS = (h, i) => h.def.sk[i];
const skCd = (h, i) => rk(skS(h, i).cd, h.rank[i]);
const skMana = (h, i) => rk(skS(h, i).mana, h.rank[i]);
const skRange = (h, i) => { const r = skS(h, i).range; return Array.isArray(r) ? rk(r, h.rank[i]) : (r || 10); };
function canLearn(h, i) {
  if (h.dead || h.sp <= 0 || h.rank[i] >= skS(h, i).max) return false;
  if (i === 3) return h.level >= R_LEVELS[h.rank[3]];
  return h.rank[i] + 1 <= Math.ceil(h.level / 2);
}
function learnSkill(h, i) {
  if (!canLearn(h, i)) return false;
  h.rank[i]++; h.sp--; if (h === G.player) { SND.buy(); }
  burst(h.x, 1.6, h.z, 0xffe27a, 8, 3, 0.5); return true;
}
function recalc(h) {
  const L = h.level - 1, S = invSum(h.inv), om = h.maxhp || 0, omp = h.maxmp || 0, B = h.def.base;
  h.maxhp = Math.round(B.hp + B.hpg * L + S.hp);
  h.maxmp = Math.round(B.mp + B.mpg * L + S.mp);
  h.ad = B.ad + B.adg * L + S.ad;
  h.ap = (B.ap + B.apg * L + S.ap) * (1 + S.apMul);
  h.armor = B.armor + B.armorg * L + S.armor;
  h.mr = B.mr + B.mrg * L + S.mr;   // 마법저항력 (아이템 stats.mr 합산)
  h.baseMs = B.ms / 100 + S.ms / 100;
  h.asBase = B.as * (1 + B.asg * L); h.asItem = S.as;
  h.as = Math.min(2.5, h.asBase * (1 + h.asItem));
  h.hpRegen = B.hr + 0.3 * L + S.hpRegen; h.mpRegen = 2.2 + 0.25 * L + S.mpRegen;
  h.range = B.range;
  // ITEM-HOOK: 고유 효과 값 (damage / msMul / applySlow / gainShield에서 읽음)
  h.ls = S.lifesteal; h.omni = S.omni; h.armorPen = Math.min(0.6, S.armorPen); h.magicPen = Math.min(0.6, S.magicPen); h.onHit = S.onHit; h.onHitSlow = S.onHitSlow; h.thorns = S.thorns;
  h.oocMs = S.oocMs; h.hsp = S.hsp; h.slowRes = Math.min(0.6, S.slowRes); h.lowShield = S.lowShield;
  if (om) h.hp = Math.max(1, Math.min(h.maxhp, h.hp + h.maxhp - om)); else h.hp = h.maxhp;
  if (omp) h.mp = Math.max(0, Math.min(h.maxmp, h.mp + h.maxmp - omp)); else h.mp = h.maxmp;
}
function makeHero(team, defKey, isPlayer, idx, n, rig) {
  const def = HERO_DEFS[defKey] || HERO_DEFS.vanguard;
  const spawnZ = n > 1 ? (idx - (n - 1) / 2) * 3 : 0;
  const h = mkUnit({
    type: 'hero', team, def, defKey, isPlayer, level: 1, sp: 1, rank: [0, 0, 0, 0], cdMax: [1, 1, 1, 1], xp: 0, gold: 400, kills: 0, deaths: 0, cs: 0, inv: [], r: 0.7, h: 2.25,
    x: baseX(team) + teamDir(team) * 7, z: spawnZ, cd: [0, 0, 0, 0], respawn: 0, rig, obj: rig.grp, in: { mx: 0, mz: 0, atk: false, prefer: null },
    recall: null, dash: null, swamps: [], slRegen: 0, goldEarned: 0, aimT: 0, name: def.name, missile: null, pst: { n: 0, t: 0, last: -9 },
  });
  recalc(h);
  h.face = team === BLUE ? Math.PI / 2 : -Math.PI / 2;
  // 발밑 링
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.05, 32), new THREE.MeshBasicMaterial({ color: isPlayer ? 0xffffff : COL[team], transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; rig.grp.add(ring);
  if (isPlayer) { const r2 = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.25, 32), new THREE.MeshBasicMaterial({ color: COL[team], transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false })); r2.rotation.x = -Math.PI / 2; r2.position.y = 0.05; rig.grp.add(r2); }
  // 귀환/보호막 이펙트
  const aura = new THREE.Mesh(new THREE.SphereGeometry(1.35, 16, 12), new THREE.MeshBasicMaterial({ color: 0x8fe0ff, transparent: true, opacity: 0.0, depthWrite: false }));
  aura.position.y = 1.1; rig.grp.add(aura); h.aura = aura;
  scene.add(rig.grp);
  G.units.push(h); G.heroes.push(h);
  if (!isPlayer) h.bot = { state: 'lane', t: 0, think: 0, dodgeT: 0, dodgeDir: [0, 0], buyIdx: 0, queue: [], adaptN: 0, lastRecall: -99, skillT: 0, lane: rnd(-1.5, 1.5) };
  if (!isPlayer) botBuy(h);   // 봇은 시작 골드로 시작 아이템을 즉시 구매
  return h;
}

/* ------------------------------ 미니언 ------------------------------ */
function makeMinion(team, kind) {
  const wv = G.waveN, siege = kind === 'siege', ranged = kind === 'ranged' || siege;
  const rig = makeRig(team === BLUE ? 'soldier' : 'xbot', siege ? 1.9 : ranged ? 1.35 : 1.45, team, 0.55);
  const m = mkUnit({
    type: 'minion', kind, team, ranged, rig, obj: rig.grp, r: siege ? 0.85 : 0.6, h: siege ? 2.4 : 1.8,
    x: baseX(team) + teamDir(team) * 6.5 + rnd(-0.5, 0.5), z: rnd(-2.2, 2.2),
    hp: siege ? 800 + 30 * wv : (ranged ? 290 : 440) * (1 + 0.03 * wv), dmg: siege ? 40 + wv : (ranged ? 22 : 13) + 0.6 * wv, as: siege ? 0.55 : ranged ? 0.7 : 0.8, range: siege ? 6.6 : ranged ? 5.5 : 1.8,
    siege, armor: 0, ms: siege ? 2.9 : 3.1, gold: siege ? 55 : ranged ? 15 : 21, xp: siege ? 70 : ranged ? 26 : 38, thinkT: Math.random() * 0.2, tgt: null, lane: rnd(-2, 2),
  });
  m.maxhp = m.hp; if (ranged) { // 원거리: 작은 보주
    const orb = new THREE.Mesh(new THREE.SphereGeometry(siege ? 0.3 : 0.16, 8, 6), new THREE.MeshBasicMaterial({ color: COL[team] }));
    orb.position.set(0.35, 1.25, 0.25); rig.grp.add(orb);
  }
  scene.add(rig.grp); G.units.push(m); return m;
}
function spawnWave(team) {
  const comp = ['melee', 'melee', 'melee', 'ranged', 'ranged', 'ranged']; if (G.waveN % 3 === 2) comp.push('siege');   // 롤: 근접3+원거리3, 3웨이브마다 대포
  comp.forEach((k, i) => G.queue.push({ t: G.t + i * 0.8, team, kind: k }));
}

/* ------------------------------ 전투 ------------------------------ */
const isFoe = (a, b) => a.team !== b.team;
const targetable = (u) => !u.dead && !u.protected && !u.invis;
function popText(src, tgt, amount, type) {
  const involved = (src && src.type === 'hero') || tgt.type === 'hero';
  if (!involved) return;
  const toPlayer = tgt === G.player;
  floater(tgt.x, tgt.h + 0.3, tgt.z, String(Math.round(amount)), type === 'magic' ? '#b58cff' : type === 'true' ? '#ffffff' : toPlayer ? '#ff6b5e' : tgt.type === 'hero' ? '#ffe27a' : '#ffffff', tgt.type === 'hero');
}
function damage(src, tgt, raw, opt = {}) {
  if (tgt.dead || tgt.protected) return 0;
  if (src && src.sl > 0) raw *= 1 - SL_OUT * src.sl;   // 점액 중첩: 주는 피해 감소(단일 배율)
  if (tgt.type === 'hero' && src && src.type !== 'hero') tgt.lastMinHitT = G.t;   // 미니언·포탑에게 맞은 시각 (봇의 대응 판단용)
  if (statBasic && src && src.onHit && !opt.thorn) raw += src.onHit;   // ITEM-HOOK: 평타 추가 피해
  const type = opt.pure ? 'true' : opt.type || 'phys';   // 피해 유형: phys(방어력) / magic(마법저항력) / true(무시)
  let d = type === 'true' ? raw : type === 'magic' ? raw * 100 / (100 + Math.max(0, tgt.mr * (src && src.magicPen ? 1 - src.magicPen : 1)))
    : raw * 100 / (100 + Math.max(0, tgt.armor * (src && src.armorPen ? 1 - src.armorPen : 1)));   // ITEM-HOOK: 방어 관통 / 마법 관통
  if (tgt.drT > 0) d *= 1 - tgt.dr;
  if (tgt.shield > 0) { const a = Math.min(tgt.shield, d); tgt.shield -= a; d -= a; if (d <= 0.001) { if (a > 1 && (src && src.type === 'hero' || tgt.type === 'hero')) floater(tgt.x, tgt.h + 0.3, tgt.z, '방어', '#c9e8ff', false); return 0; } }   // 보호막이 전부 막은 피해는 피해로 취급하지 않음
  tgt.hp -= d; tgt.lastDmgT = G.t; if (src) src.lastDealT = G.t;
  // ITEM-HOOK: 흡혈(평타 생명력 흡수 + 모든 피해 흡혈) / 슬로우 / 반사 / 저체력 보호막
  if (src && src.type === 'hero' && d > 0 && !opt.thorn && (src.ls || src.omni)) { const lsx = src.hp < src.maxhp * 0.5 && src.ls > 0.15 ? 2 : 1; src.hp = Math.min(src.maxhp, src.hp + d * ((statBasic ? src.ls * lsx : 0) + src.omni) * (tgt.type === 'hero' || tgt.structure ? 1 : 0.33)); }
  if (statBasic && src && src.onHitSlow && tgt.hp > 0) applySlow(tgt, src.onHitSlow, 1.2, src);
  if (tgt.thorns && src && !src.structure && !src.dead && d > 0 && !opt.thorn) damage(tgt, src, d * tgt.thorns, { pure: true, thorn: true });
  if (tgt.lowShield && tgt.hp > 0 && tgt.hp < tgt.maxhp * 0.3 && G.t >= (tgt.lowShieldCd || 0)) { tgt.lowShieldCd = G.t + 60; tgt.shield += 200 + 0.12 * tgt.maxhp; tgt.shieldT = Math.max(tgt.shieldT, 3); }
  if (tgt.type === 'hero') { cancelRecall(tgt); if (src && src.type === 'hero') { tgt.lastHeroHitT = G.t; } if (src && tgt.def.passive.onHurt) tgt.def.passive.onHurt(tgt, src, d); }
  if (src && src.type === 'hero' && tgt.type === 'hero') { src.towerAggro = G.t + 3.2; src.drawT = G.t + 2.2; src.drawTeam = tgt.team; }   // 영웅을 때리면 피해자 팀 미니언이 그 영웅을 노린다(어그로)
  if (src && src.type === 'hero' && tgt.type !== 'hero') tgt.lastHeroHitBy = src;
  if (src && src.type === 'hero' && tgt.type === 'hero') tgt.lastHeroAtk = src;
  if (d > 0) popText(src, tgt, d, type);
  if (tgt.hp <= 0) { tgt.hp = 0; die(tgt, src); }
  return d;
}
function xpFor(team, x, amount) {
  const near = G.heroes.filter((h) => h.team === team && !h.dead && Math.abs(h.x - x) < 20);
  if (!near.length) return;
  near.forEach((h) => gainXp(h, amount / near.length));
}
function gainXp(h, a) {
  if (h.level >= MAX_LV) return;
  h.xp += a;
  while (h.level < MAX_LV && h.xp >= xpNeed(h.level)) {
    h.xp -= xpNeed(h.level); h.level++; h.sp++; recalc(h);
    if (h === G.player) { banner('레벨 ' + h.level + '! 스킬 포인트 +1', '#ffe27a'); SND.lvl(); }
    burst(h.x, 1, h.z, 0xffe27a, 14, 5, 0.7);
  }
}
function giveGold(h, g) { h.gold += g; h.goldEarned += g; }
let statBasic = false;   // STATS: true while resolving a hero basic attack hit (set at the two call sites below)
function die(u, killer) {
  u.dead = true; u.deadT = 0;
  // STATS (optional, read by aos/tools/bt-bench.js): minion kills by killer team and source; inert unless G.stats.mk is set
  if (u.type === 'minion' && killer && G.stats.mk) G.stats.mk[killer.team][killer.type === 'hero' ? (statBasic ? 'atk' : 'skill') : killer.type === 'minion' || killer.type === 'tower' ? killer.type : 'other']++;
  const kh = killer && killer.type === 'hero' ? killer : (u.lastHeroHitBy && G.t - u.lastDmgT < 4 ? u.lastHeroHitBy : null);
  if (u.type === 'minion') {
    if (kh) { giveGold(kh, u.gold); kh.cs++; floater(u.x, u.h + 0.8, u.z, '+' + u.gold, '#ffd24a', false); }
    xpFor(1 - u.team, u.x, u.xp);
    burst(u.x, 1, u.z, COL[u.team], 6, 3, 0.5);
  } else if (u.type === 'hero') {
    u.deaths++; u.respawn = 8 + u.level * 2.6; cancelRecall(u); u.dash = null; u.cast = null; u.aw = null; u.rec = null; u.pose = null; clearStatus(u);
    const k2 = u.lastHeroAtk && G.t - u.lastHeroHitT < 6 ? u.lastHeroAtk : (killer && killer.type === 'hero' ? killer : null);
    if (k2) { k2.kills++; giveGold(k2, 300 + 20 * u.level); xpFor(k2.team, u.x, 100 + 30 * u.level); }
    else { xpFor(1 - u.team, u.x, 60); }
    const kn = k2 ? k2.name : (killer ? (killer.type === 'minion' ? '미니언' : '타워') : '?');
    banner(`${TEAM_NAME[1 - u.team]} ${kn} → ${TEAM_NAME[u.team]} ${u.name}`, k2 && k2.team === BLUE ? '#7cc4ff' : '#ff8a8a');
    SND.kill(u.x); burst(u.x, 1, u.z, 0xffffff, 18, 6, 0.8);
    G.shake = Math.max(G.shake, 0.25);
  } else if (u.structure) {
    burst(u.x, 3, u.z, COL[u.team], 40, 9, 1.2, 1.6); burst(u.x, 3, u.z, 0xffffff, 20, 6, 1, 1.2);
    SND.boom(u.x); G.shake = 0.7;
    if (u.type === 'tower') {
      const idx = G.towers[u.team].indexOf(u);
      banner(`${TEAM_NAME[u.team]} 타워 파괴!`, u.team === RED ? '#7cc4ff' : '#ff8a8a');
      G.heroes.filter((h) => h.team !== u.team).forEach((h) => giveGold(h, 220));
      refreshProtection();
    } else { endGame(1 - u.team); }
    if (u.obj) u.obj.visible = false;
  }
}
function refreshProtection() {
  for (const t of [BLUE, RED]) {
    const [o, i] = G.towers[t];
    i.protected = !o.dead; G.nexus[t].protected = !i.dead;
    for (const s of [o, i, G.nexus[t]]) if (s.obj && s.obj.glowMat) s.obj.glowMat.color.setHex(s.protected ? 0x777777 : COL[s.team]);
  }
}
function endGame(winner) {
  G.over = true; G.winner = winner;
  const pt = G.player ? G.player.team : BLUE;
  const win = winner === pt;
  setTimeout(() => {
    const p = G.player || G.heroes[0];
    $('endt').textContent = win ? '승리!' : '패배…'; $('endt').style.color = win ? '#ffe27a' : '#ff8a8a';
    $('endsub').textContent = `${TEAM_NAME[winner]} 팀이 상대 넥서스를 파괴했습니다.`;
    $('endstats').innerHTML = `<div><b>${p.kills} / ${p.deaths}</b>처치 / 사망</div><div><b>${p.cs}</b>미니언 처치</div><div><b>${p.level}</b>레벨</div><div><b>${fmtT(G.t)}</b>플레이 시간</div>`;
    $('end').classList.add('show'); if (win) SND.win(); else SND.lose();
  }, 1600);
}
const fmtT = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');

function faceTo(u, dx, dz) { u.faceT = Math.atan2(dx, dz); }
/* ---- 상태 이상 / 버프 ---- */
const isRooted = (u) => u.rootT > 0;
const slowSum = (u) => { let s = slimeSlow(u) + (u.fslowT > 0 ? u.fslow : 0); for (const e of u.slows) s += e.amt; return s; };   // 둔화는 합산(상한 없음, 이동속도는 0 아래로 내려가지 않음)
const msMul = (u) => { let b = 0; for (const e of u.msb) b += e.amt; if (u.oocMs && G.t - Math.max(u.lastDmgT || -99, u.lastDealT || -99) > 5) b += u.oocMs; /* ITEM-HOOK */ return (1 + b) * Math.max(0, 1 - slowSum(u)); };
function applySlow(u, amt, t, src) { if (u.structure || u.dead) return; if (u.slowRes) amt *= 1 - u.slowRes; /* ITEM-HOOK */ if (u.slows.length < 12) u.slows.push({ amt, t, src }); }
function applyStun(u, t, air, src) { if (u.structure || u.dead) return; u.stunT = Math.max(u.stunT, t); if (air) u.airDur = u.stunT; if (u.type === 'hero') { u.aw = null; u.cast = null; u.dash = null; u.rec = null; } cancelRecall(u); }
function clearStatus(u) { u.slows.length = 0; u.msb.length = 0; u.rootT = 0; u.stunT = 0; u.airDur = 0; u.airY = 0; u.pull = null; u.dr = 0; u.drT = 0; u.asbT = 0; u.shield = 0; u.shieldT = 0; u.sl = 0; u.slSrc = null; u.slDec = 0; u.fslow = 0; u.fslowT = 0; u.silT = 0; u.att = null; u.link = null; }
function tickStatus(u, dt) {
  for (let i = u.slows.length - 1; i >= 0; i--) if ((u.slows[i].t -= dt) <= 0) u.slows.splice(i, 1);
  for (let i = u.msb.length - 1; i >= 0; i--) if ((u.msb[i].t -= dt) <= 0) u.msb.splice(i, 1);
  if (u.rootT > 0) u.rootT -= dt;
  if (u.silT > 0) u.silT -= dt;
  if (u.fslowT > 0 && (u.fslowT -= dt) <= 0) u.fslow = 0;
  if (u.sl > 0) {   // 점액 중첩 감소: 하린이 계속 영향을 주면(3.5 이내 접촉 포함) 유지, 4초 지나면 1초마다 1중첩
    const hs = u.slSrc;
    if (hs && !hs.dead && Math.hypot(hs.x - u.x, hs.z - u.z) < SL_CONTACT) u.slT = G.t;
    if (G.t - u.slT <= SL_HOLD) u.slDec = 0; else if ((u.slDec += dt) >= SL_STEP) { u.slDec = 0; u.sl--; }
  }
  if (u.stunT > 0) { u.stunT -= dt; if (u.stunT <= 0) { u.stunT = 0; u.airDur = 0; } }
  if (u.pull) { const p = u.pull; p.t += dt; const k = ease(p.t / p.dur); u.x = p.sx + (p.tx - p.sx) * k; u.z = p.sz + (p.tz - p.sz) * k; if (p.t >= p.dur) u.pull = null; }
  u.airY = (u.airDur > 0 && u.stunT > 0 ? 2.2 * Math.sin(Math.PI * clamp(1 - u.stunT / u.airDur, 0, 1)) : 0) + (u.dash && u.dash.leap ? 1.7 * Math.sin(Math.PI * clamp(u.dash.t / u.dash.dur, 0, 1)) : 0);
  if (u.drT > 0) { u.drT -= dt; if (u.drT <= 0) u.dr = 0; }
  if (u.asbT > 0) u.asbT -= dt;
}

/* ---- 투사체 ---- */
function addProj(p) {
  if (p.line) {
    const g = new THREE.Group(), m = new THREE.Mesh(new THREE.CylinderGeometry(p.rad || 0.22, p.rad || 0.22, p.len || 2.4, 8), new THREE.MeshBasicMaterial({ color: p.color }));
    m.rotation.z = Math.PI / 2; g.add(m); g.rotation.y = Math.atan2(-p.dz, p.dx); p.mesh = g;
  } else p.mesh = new THREE.Mesh(new THREE.SphereGeometry(p.size || 0.2, 8, 6), new THREE.MeshBasicMaterial({ color: p.color }));
  p.mesh.position.set(p.x, p.y, p.z); scene.add(p.mesh);
  p.hit = new Set(); p.travelled = 0; G.projs.push(p); return p;
}
function lobShot(h, tx, tz, o) {
  const sx = h.x + Math.sin(h.face) * 0.6, sz = h.z + Math.cos(h.face) * 0.6, d = Math.hypot(tx - sx, tz - sz), dur = Math.max(0.25, d / o.speed);
  decal('ring', tx, tz, o.radius, o.radius, 0xff8a3a, dur + 0.1, 0.8); decal('disc', tx, tz, o.radius, o.radius, 0xff8a3a, dur + 0.1, 0.25);
  addProj({ lob: true, size: 0.4, x: sx, y: 1.5, z: sz, sx, sz, tx, tz, dur, tt: 0, team: h.team, owner: h, color: o.color, radius: o.radius, dmg: o.dmg });
  SND.q(h.x);
}
function explode(owner, x, z, radius, dmg, opt = {}) {
  for (const u of G.units) {
    if (u.dead || u.team === owner.team || !targetable(u) || (u.structure && !opt.structs)) continue;
    if (Math.hypot(u.x - x, u.z - z) < radius + u.r * 0.6) { damage(owner, u, dmg, opt); if (opt.slow) applySlow(u, opt.slow[0], opt.slow[1]); }
  }
  decal('beam', x, z, 1.2, radius * 1.2, 0xff9a4a, 0.5, 0.7); decal('ring', x, z, 1, radius * 1.3, 0xffffff, 0.5, 0.9); decal('disc', x, z, radius, radius, 0xff7a3a, 0.35, 0.4);
  burst(x, 1, z, 0xffa050, 26, 8, 0.8, 1.3); SND.boom(x); G.shake = Math.max(G.shake, 0.3);
}
/* ---- 하린: 점액 중첩(sl, 0~5) ---- */
const SL_MAX = 5, SL_HOLD = 4, SL_STEP = 1, SL_CONTACT = 3.5, SL_OUT = 0.076, SL_SLOW = [0, 0.04, 0.08, 0.12, 0.17, 0.28], LINK_BREAK = 11, LINK_SPRING = 3, SL_REGEN_CAP = 1.2;
const slimeSlow = (u) => SL_SLOW[u.sl || 0];   // 중첩에 따른 이동 속도 감소
const isSilenced = (u) => u.silT > 0;
function addSlime(u, src, n) {
  if (u.type !== 'hero' || u.dead || !src) return;
  const s0 = u.sl; u.slSrc = src; u.slT = G.t; u.slDec = 0; u.sl = Math.min(SL_MAX, s0 + n);
  if (u.sl === s0) return;
  floater(u.x, u.h + 0.9, u.z, '🟢 ' + u.sl + '/' + SL_MAX, '#9ff0c8', true); burst(u.x, 1, u.z, 0x6fe8b0, 6, 3, 0.5);
  if (u.sl >= SL_MAX) { cancelRecall(u); floater(u.x, u.h + 1.3, u.z, '이동기 봉인!', '#6fe8b0', true); decal('ring', u.x, u.z, 0.5, 2.2, 0x4fd8c8, 0.8, 0.9); }
}
function pullToFront(h, u) {   // Q: 하린 앞으로 끌어당김 (0.3초 기절)
  const dx = u.x - h.x, dz = u.z - h.z, d = Math.hypot(dx, dz) || 1, d0 = 2 + u.r * 0.3; if (d <= d0 + 0.2) return;
  u.pull = { sx: u.x, sz: u.z, tx: h.x + dx / d * d0, tz: clamp(h.z + dz / d * d0, -HALF_W, HALF_W), t: 0, dur: 0.3 };
  applyStun(u, 0.3, false, h); if (u.type === 'hero') u.airDur = 0;
}
const harinCC = (h) => h.stunT > 0 || h.rootT > 0 || h.pull || h.airDur > 0;
function endAtt(h, why) { if (h.att && why && !h.dead) floater(h.x, h.h + 0.6, h.z, why, '#b0f0d0', false); h.att = null; }
function endLink(h, release) {
  if (!h.link) return; const tg = h.link.tgt; h.link = null; h.cd[3] = h.cdMax[3] = skCd(h, 3);
  floater(tg.x, tg.h + 0.6, tg.z, release ? '연결 해제' : '연결 끊김', '#b0f0d0', false); decal('ring', tg.x, tg.z, 0.4, 1.6, 0x4fd8c8, 0.5, 0.7);
}
function startLink(h, u, r) {
  h.link = { tgt: u, tick: 0, stk: 0.4, cc: 0 }; addSlime(u, h, 1);
  floater(u.x, u.h + 1.2, u.z, '점액 연결!', '#6fe8b0', true); decal('ring', u.x, u.z, 0.5, 2, 0x6fe8b0, 0.7, 0.9); burst(u.x, 1.2, u.z, 0x6fe8b0, 14, 5, 0.6);
}
function landSwamp(h, x, z, r) {   // E 착지: 작은 피해 + 점액 늪
  const dmg = rk([20, 30, 40, 50, 60], r) + 0.03 * h.maxhp + 0.15 * h.ap;
  for (const u of G.units) { if (u.dead || u.team === h.team || u.structure || !targetable(u)) continue; if (Math.hypot(u.x - x, u.z - z) < 2.4 + u.r * 0.5) damage(h, u, u.type === 'hero' ? dmg : dmg * 0.7, MAGIC); }
  h.swamps.push({ x, z, r: 3, t: 0, dur: 4, rank: r, stk: new Map(), tick: 0, mt: 0 });
  decal('disc', x, z, 3, 3, 0x2fbf80, 4, 0.3); decal('ring', x, z, 3, 3, 0x6fe8b0, 4, 0.5); burst(x, 0.6, z, 0x6fe8b0, 20, 6, 0.7); SND.boom(x); G.shake = Math.max(G.shake, 0.1);
}
function harinTick(h, dt) {   // 매 프레임(죽어 있어도): 포옹 / 연결 / 늪 / 패시브 회복
  if (h.dead) { h.att = null; if (h.link) endLink(h, true); h.swamps.length = 0; h.slRegen = 0; return; }
  const A = h.att;
  if (A) {
    const tg = A.tgt;
    if (tg.dead || !targetable(tg) || harinCC(h)) endAtt(h, '포옹 끊김');
    else if ((A.t += dt) >= A.dur) endAtt(h);
    else {
      tg.rootT = Math.max(tg.rootT, 0.15); A.tick += dt; A.sec += dt;
      while (A.tick >= 0.5) {
        A.tick -= 0.5; const d = damage(h, tg, (rk([10, 14, 18, 22, 26], A.r) + 0.02 * h.maxhp + 0.15 * h.ap) * 0.5, MAGIC);
        h.hp = Math.min(h.maxhp, h.hp + d * (tg.type === 'hero' ? 0.4 : 0.3)); burst(tg.x, 1.1, tg.z, 0x6fe8b0, 3, 3, 0.4);
      }
      while (A.sec >= 1) { A.sec -= 1; addSlime(tg, h, 1); }
    }
  }
  const L = h.link;
  if (L) {
    const tg = L.tgt, r = h.rank[3], dx = tg.x - h.x, dz = tg.z - h.z, d = Math.hypot(dx, dz) || 1;
    L.cc = (h.stunT > 0 || h.pull || h.airDur > 0) ? L.cc + dt : 0;
    const up = rk([14, 12, 10], r) * dt;
    if (tg.dead || !targetable(tg) || d > LINK_BREAK || L.cc > 1 || h.mp < up) endLink(h, false);
    else {
      h.mp -= up;
      if (d > LINK_SPRING) { const mv = Math.min((d - LINK_SPRING) * rk([1.1, 1.4, 1.7], r) * dt, d - LINK_SPRING); tg.x -= dx / d * mv; tg.z -= dz / d * mv; boundsClamp(tg); }
      h.hp = Math.min(h.maxhp, h.hp + h.maxhp * rk([0.01, 0.013, 0.016], r) * dt);
      L.tick += dt; L.stk -= dt;
      while (L.tick >= 0.5) { L.tick -= 0.5; damage(h, tg, (rk([5, 7, 9], r) + 0.008 * h.maxhp + 0.05 * h.ap) * 0.5, MAGIC); }
      if (L.stk <= 0) { L.stk += 0.8; addSlime(tg, h, 1); }
    }
  }
  for (let i = h.swamps.length - 1; i >= 0; i--) {
    const s = h.swamps[i]; s.t += dt; if (s.t >= s.dur) { h.swamps.splice(i, 1); continue; }
    const amt = rk([0.25, 0.3, 0.35, 0.4, 0.45], s.rank); s.tick += dt; s.mt += dt; const dotTick = s.mt >= 0.5; if (dotTick) s.mt -= 0.5;
    let nm = 0;
    for (const u of G.units) {
      if (u.dead || u.team === h.team || u.structure || !targetable(u) || Math.hypot(u.x - s.x, u.z - s.z) > s.r + u.r * 0.3) continue;
      if (u.fslowT <= 0 || amt >= u.fslow) { u.fslow = amt; u.fsrc = h; } u.fslowT = 0.25;
      if (u.type === 'hero') { const a = (s.stk.get(u.id) ?? 0.6) + dt; if (a >= 0.8) { s.stk.set(u.id, a - 0.8); addSlime(u, h, 1); } else s.stk.set(u.id, a); }
      else if (u.type === 'minion') { nm++; if (dotTick) damage(h, u, (rk([12, 17, 22, 27, 32], s.rank) + 0.015 * h.maxhp + 0.1 * h.ap) * 0.5, MAGIC); }
    }
    if (nm) { nm = Math.min(6, nm); h.mp = Math.min(h.maxmp, h.mp + 1.5 * nm * dt); h.hp = Math.min(h.maxhp, h.hp + h.maxhp * 0.0015 * nm * dt); }
    if (s.tick >= 0.5) { s.tick -= 0.5; decal('ring', s.x, s.z, s.r * 0.6, s.r, 0x6fe8b0, 0.6, 0.4); burst(s.x + rnd(-2, 2), 0.4, s.z + rnd(-2, 2), 0x6fe8b0, 2, 2, 0.6, 0.8); }
  }
  // 패시브: 둔화시킨 적 비례 회복 + 5중첩 영웅 근접 회복
  let sum = 0, near = false;
  for (const u of G.units) {
    if (u.dead || u.team === h.team || u.structure) continue; const hero = u.type === 'hero';
    let f = 0; if (hero && u.sl > 0 && u.slSrc === h) f += SL_SLOW[u.sl]; if (u.fslowT > 0 && u.fsrc === h) f += u.fslow;
    if (f > 0) sum += Math.min(1, f) * (hero ? 1 : 1 / 3);
    if (hero && u.sl >= SL_MAX && u.slSrc === h && Math.hypot(u.x - h.x, u.z - h.z) < 4) near = true;
  }
  h.slRegen = 0.015 * Math.min(SL_REGEN_CAP, sum) + (near ? 0.006 + 0.0003 * h.level : 0);
  if (h.slRegen > 0) h.hp = Math.min(h.maxhp, h.hp + h.maxhp * h.slRegen * dt);
}
function foesRect(h, dx, dz, len, hw, backoff = 0.4) {
  const out = [];
  for (const u of G.units) {
    if (u.dead || u.team === h.team || u.structure || !targetable(u)) continue;
    const rx = u.x - h.x, rz = u.z - h.z, along = rx * dx + rz * dz, perp = Math.abs(rx * -dz + rz * dx);
    if (along > -backoff && along < len + u.r * 0.5 && perp < hw + u.r * 0.6) out.push({ u, along });
  }
  return out;
}

function doAttack(a, t) {
  const hero = a.type === 'hero', P = hero ? a.def.passive : null;
  a.atkCd = 1 / (a.as || 1); a.act = 1; faceTo(a, t.x - a.x, t.z - a.z); a.face = a.faceT;
  let dmg = hero ? a.ad * (a.adMul || 1) : a.dmg;
  if (a.siege && t.structure) dmg *= 2.4;
  if (hero) { SND.shoot(a.x); if (P.onAttack) P.onAttack(a, t); }
  if (hero && a.def.melee) {
    statBasic = true; damage(a, t, dmg); statBasic = false; burst(t.x, 1.1, t.z, 0xffffff, 5, 3, 0.3, 0.9); SND.hit(t.x); if (P.onHit) P.onHit(a, t); return;
  }
  if (hero) burst(a.x + Math.sin(a.face) * 0.7, 1.4, a.z + Math.cos(a.face) * 0.7, 0xffffff, 3, 2, 0.15, 1.4);
  if (a.ranged || hero || a.type === 'tower') {
    const fx = a.type === 'tower' ? 0 : Math.sin(a.face) * 0.6, fz = a.type === 'tower' ? 0 : Math.cos(a.face) * 0.6;
    addProj({ x: a.x + fx, y: a.type === 'tower' ? 4.3 : hero ? 1.45 : 1.15, z: a.z + fz, team: a.team, owner: a, target: t, dmg, dtype: a.type === 'minion' && !a.siege ? 'magic' : 'phys', speed: a.type === 'tower' ? 20 : hero ? a.def.pspeed : 12, color: hero ? a.def.proj[a.team] : COL[a.team], size: a.type === 'tower' ? 0.38 : hero ? 0.17 : 0.15 });
  } else {
    damage(a, t, dmg); burst(t.x, 1.1, t.z, 0xffffff, 3, 2, 0.25, 0.7); if (a.type === 'minion') SND.hit(t.x);
  }
}
function updateProjs(dt) {
  for (let i = G.projs.length - 1; i >= 0; i--) {
    const p = G.projs[i]; let done = false;
    if (p.lob) {
      p.tt += dt; const k = Math.min(1, p.tt / p.dur);
      p.x = p.sx + (p.tx - p.sx) * k; p.z = p.sz + (p.tz - p.sz) * k; p.y = 1.5 * (1 - k) + 0.3 * k + 3.4 * 4 * k * (1 - k);
      if (k >= 1) { explode(p.owner, p.tx, p.tz, p.radius, p.dmg, { structs: true }); done = true; }
    } else if (!p.line) {
      const t = p.target;
      if (!t || t.dead) done = true;
      else {
        const ty = t.type === 'tower' || t.type === 'nexus' ? 2.2 : 1.3, dx = t.x - p.x, dz = t.z - p.z, dy = ty - p.y, d = Math.hypot(dx, dz, dy), step = p.speed * dt;
        if (d <= step + t.r * 0.5) {
          let dm = p.dmg;
          if (p.owner && p.owner.type === 'tower') { const o = p.owner; if (o.tlast === t) o.tstack = Math.min(o.tstack + 1, 5); else { o.tlast = t; o.tstack = 0; } dm *= 1 + 0.2 * o.tstack; }
          statBasic = true; damage(p.owner, t, dm, { type: p.dtype }); statBasic = false; burst(t.x, 1.2, t.z, p.color, 4, 3, 0.3, 0.8);
          if (p.owner && p.owner.type === 'hero') { SND.hit(t.x); const P = p.owner.def.passive; if (P.onHit) P.onHit(p.owner, t); }
          done = true;
        } else { p.x += dx / d * step; p.z += dz / d * step; p.y += dy / d * step; }
      }
    } else {
      if (p.det) done = true;
      else {
        const step = p.speed * dt; p.x += p.dx * step; p.z += p.dz * step; p.travelled += step;
        for (const u of G.units) {
          if (u.dead || u.structure || u.team === p.team || p.hit.has(u.id) || (p.heroOnly && u.type !== 'hero') || !targetable(u)) continue;
          if (Math.hypot(u.x - p.x, u.z - p.z) < p.width + u.r * 0.8) { p.hit.add(u.id); if (p.onHit && p.onHit(p, u)) { done = true; break; } }
        }
        if (p.travelled >= p.range || Math.abs(p.z) > HALF_W + 4 || Math.abs(p.x) > LANE_HALF + 4) done = true;
      }
      if (done && p.onEnd) p.onEnd(p);
    }
    if (done) { p.finished = true; if (p.owner && p.owner.missile === p) p.owner.missile = null; scene.remove(p.mesh); p.mesh.traverse((o) => { if (o.material) o.material.dispose(); if (o.geometry && (p.line)) o.geometry.dispose(); }); G.projs.splice(i, 1); }
    else p.mesh.position.set(p.x, p.y, p.z);
  }
}

/* ---- 영웅 스킬 ---- */
function canCast(h, i) { const S = skS(h, i); return !h.dead && h.rank[i] > 0 && h.cd[i] <= 0 && h.mp >= skMana(h, i) && !h.dash && !h.cast && h.stunT <= 0 && !isSilenced(h) && !(S.mv && (isRooted(h) || h.att || h.sl >= SL_MAX)); }
function nearestFoe(h, maxD, pred) {
  let best = null, bd = maxD;
  for (const u of G.units) { if (u.team === h.team || !targetable(u) || (pred && !pred(u))) continue; const d = dist(h, u) - u.r * 0.5; if (d < bd) { bd = d; best = u; } }
  return best;
}
function aimDir(h, S, dx, dz) {
  if (dx === null || dx === undefined) {
    const rng = S.auto || (S.range || 10) + 1, t = nearestFoe(h, rng, (u) => u.type === 'hero') || nearestFoe(h, rng, (u) => !u.structure) || (S.aim === 'line' && S.range > 10 ? nearestFoe(h, rng) : null);
    if (t) { dx = t.x - h.x; dz = t.z - h.z; } else { dx = Math.sin(h.face); dz = Math.cos(h.face); }
  }
  const l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l];
}
function aimPoint(h, S, dx, dz, power) {
  let tx, tz; const rng = S.range;
  if (dx === null || dx === undefined) {
    const t = nearestFoe(h, rng + 1.5, (u) => u.type === 'hero') || nearestFoe(h, rng, (u) => u.type === 'minion');
    if (t) { tx = t.x + (t.vx || 0) * 0.5; tz = t.z + (t.vz || 0) * 0.5; } else { tx = h.x + Math.sin(h.face) * rng * 0.7; tz = h.z + Math.cos(h.face) * rng * 0.7; }
  } else { const l = Math.hypot(dx, dz) || 1, dd = rng * clamp(power == null ? 0.7 : power, 0.15, 1); tx = h.x + dx / l * dd; tz = h.z + dz / l * dd; }
  const dd = Math.hypot(tx - h.x, tz - h.z); if (dd > rng) { tx = h.x + (tx - h.x) / dd * rng; tz = h.z + (tz - h.z) / dd * rng; }
  return [clamp(tx, -LANE_HALF, LANE_HALF), clamp(tz, -HALF_W - 1, HALF_W + 1)];
}
function castSkill(h, i, dx, dz, power, fire) {
  const S = skS(h, i);
  if (!fire) {
    if (S.recast && h.rank[i] > 0 && !h.dead && h.stunT <= 0 && !isSilenced(h) && S.recast(h)) return true;
    if (canCast(h, i)) {
      h.cd[i] = h.cdMax[i] = skCd(h, i); h.mp -= skMana(h, i); h.aw = null; h.rec = null; cancelRecall(h);
      let fx = null, fz = null;
      if (S.aim === 'line' || S.aim === 'ground') { const rng = S.auto || (S.range || 10) + 1; if (dx !== null && dx !== undefined) { fx = dx; fz = dz; } else { const t = nearestFoe(h, rng, (u) => u.type === 'hero') || nearestFoe(h, rng, (u) => !u.structure); if (t) { fx = t.x - h.x; fz = t.z - h.z; } } }
      else if (S.aim === 'dash') { if (dx !== null && dx !== undefined) { fx = dx; fz = dz; } else if (Math.abs(h.in.mx) + Math.abs(h.in.mz) > 0.2) { fx = h.in.mx; fz = h.in.mz; } }
      if (fx !== null) faceTo(h, fx, fz);
      h.cast = { i, dx, dz, power, t: 0, dur: S.cast, fx, fz };
      return true;
    }
    if (h === G.player && h.rank[i] === 0 && !h.dead) banner(canLearn(h, i) ? '＋ 버튼으로 스킬을 배우세요' : '아직 배울 수 없는 스킬이에요', '#ffd0a0');
    return false;
  }
  const c = { r: h.rank[i], power, dx: 0, dz: 0, tx: h.x, tz: h.z, dist: 0 };
  if (S.aim === 'ground') { [c.tx, c.tz] = aimPoint(h, S, dx, dz, power); const l = Math.hypot(c.tx - h.x, c.tz - h.z) || 1; c.dx = (c.tx - h.x) / l; c.dz = (c.tz - h.z) / l; }
  else if (S.aim === 'line') { [c.dx, c.dz] = aimDir(h, S, dx, dz); }
  else if (S.aim === 'dash') {
    if (dx === null || dx === undefined) { dx = h.in.mx; dz = h.in.mz; if (Math.hypot(dx, dz) < 0.2) { dx = Math.sin(h.face); dz = Math.cos(h.face); } }
    const l = Math.hypot(dx, dz) || 1; c.dx = dx / l; c.dz = dz / l; c.dist = S.range * (power == null ? 1 : clamp(0.35 + power * 0.65, 0.35, 1));
  }
  if (S.aim !== 'self') { h.face = h.faceT = Math.atan2(c.dx, c.dz); }
  h.act = 1; S.fire(h, c);
  cancelRecall(h);
  return true;
}

/* ---- 귀환 ---- */
function startRecall(h) {
  if (h.dead || h.recall || inFountain(h, h.team)) return;
  h.recall = { t: 0 }; SND.recall();
}
function cancelRecall(h) { if (h.recall) { h.recall = null; } }
const inFountain = (u, team, r = FOUNTAIN_R - 0.5) => Math.hypot(u.x - (baseX(team) + (team === BLUE ? 2 : -2)), u.z) < r;

/* ---- 영웅 갱신 ---- */
function boundsClamp(u) { u.x = clamp(u.x, -LANE_HALF + 2, LANE_HALF - 2); u.z = clamp(u.z, -HALF_W, HALF_W); }
function pickAttackTarget(h) {
  const I = h.in;
  const inR = (u) => dist(h, u) - u.r * 0.6 <= h.range;
  if (I.prefer && targetable(I.prefer) && inR(I.prefer)) return I.prefer;
  if (h.isPlayer) {                                // 사람: 탭으로 고정한 대상 > 영웅 > 막타 가능한 미니언 > 가까운/약한 대상
    const lk = validLock(h); if (lk && inR(lk)) return lk;
    let b = null, bs2 = 1e9;
    for (const u of G.units) { if (u.team === h.team || !targetable(u) || u.type !== 'hero' || !inR(u)) continue; if (u.hp < bs2) { bs2 = u.hp; b = u; } }
    if (b) return b;
    const hit = h.ad * (h.adMul || 1); bs2 = 1e9;
    for (const u of G.units) { if (u.team === h.team || !targetable(u) || u.type !== 'minion' || !inR(u) || u.hp > hit * 100 / (100 + (u.armor || 0))) continue; const d = dist(h, u); if (d < bs2) { bs2 = d; b = u; } }
    if (b) return b;
  }
  let best = null, bs = 1e9;
  for (const u of G.units) { if (u.team === h.team || !targetable(u) || u.type !== 'hero' || !inR(u)) continue; if (u.hp < bs) { bs = u.hp; best = u; } }
  if (best) return best;
  bs = 1e9;
  for (const u of G.units) { if (u.team === h.team || !targetable(u) || u.type !== 'minion' || !inR(u)) continue; const s = u.hp + dist(h, u) * 10; if (s < bs) { bs = s; best = u; } }
  if (best) return best;
  bs = 1e9;
  for (const u of G.units) { if (u.team === h.team || !targetable(u) || !u.structure || !inR(u)) continue; const d = dist(h, u); if (d < bs) { bs = d; best = u; } }
  return best;
}
// 사람 플레이어 평타 대상 고정(탭) / 자동 추적
function validLock(h) {
  const t = h.lock; if (!t) return null;
  if (!targetable(t) || dist(h, t) - t.r * 0.6 > h.range + 6) { h.lock = null; return null; }
  return t;
}
function acquireTarget(h) {                        // 사거리 밖: 고정 대상 > 시야 방향 가중 가장 가까운 적 (사거리+5 이내)
  const lk = validLock(h); if (lk) return lk;
  const I = h.in, m = Math.hypot(I.mx, I.mz), fa = m > 0.08 ? Math.atan2(I.mx, I.mz) : h.face;
  let best = null, bs = 1e9;
  for (const u of G.units) {
    if (u.team === h.team || !targetable(u)) continue;
    const d = dist(h, u) - u.r * 0.6; if (d > h.range + 5) continue;
    const a = Math.abs(angDiff(fa, Math.atan2(u.x - h.x, u.z - h.z)));
    const sc = Math.max(d, 0.5) * (1 + 0.8 * a / Math.PI) * (u.type === 'hero' ? 0.85 : 1);
    if (sc < bs) { bs = sc; best = u; }
  }
  return best;
}
function updateHero(h, dt) {
  h.atkCd -= dt; h.act = Math.max(0, h.act - dt * 3.2);
  if (h.dead) {
    h.deadT += dt; h.respawn -= dt;
    if (h.respawn <= 0) {
      h.dead = false; h.hp = h.maxhp; h.mp = h.maxmp; h.x = baseX(h.team) + teamDir(h.team) * 7; h.z = 0; h.rig.grp.visible = true; h.rig.obj.rotation.x = 0; h.rig.obj.position.y = -MODELS[h.def.model].minY * h.rig.scale; h.dash = null; h.recall = null; clearStatus(h);
      burst(h.x, 1, h.z, COL[h.team], 16, 5, 0.7); h.deadT = 0;
    }
    return;
  }
  for (let i = 0; i < 4; i++) { if (i === 3 && h.link) continue; h.cd[i] = Math.max(0, h.cd[i] - dt); }   // R 연결 중에는 쿨타임 정지
  h.shieldT -= dt; if (h.shieldT <= 0) h.shield = 0;
  h.as = Math.min(2.5, h.asBase * (1 + h.asItem + (h.asbT > 0 ? h.asbAmt : 0)));
  const PS = h.def.passive; if (PS.tick) PS.tick(h, dt);
  const inF = inFountain(h, h.team);
  if (inF) { h.hp = Math.min(h.maxhp, h.hp + h.maxhp * 0.16 * dt); h.mp = Math.min(h.maxmp, h.mp + h.maxmp * 0.16 * dt); }
  else { h.hp = Math.min(h.maxhp, h.hp + h.hpRegen * dt); h.mp = Math.min(h.maxmp, h.mp + h.mpRegen * dt); }
  if (inFountain(h, 1 - h.team, 3.6)) damage(null, h, h.maxhp * 0.5 * dt, { pure: true });
  giveGold(h, 1.6 * dt);
  const I = h.in;
  if (h.isPlayer) validLock(h);
  let moved = 0;
  let mag = Math.min(1, Math.hypot(I.mx, I.mz));
  const rooted = isRooted(h) || !!h.att;   // 점액 포옹 중에는 이동 불가
  let mvx = I.mx, mvz = I.mz;
  if (h.cast && isSilenced(h)) h.cast = null;
  if (h.isPlayer && I.atk) {                       // 공격 유지 중: 약한 조이스틱은 무시, 사거리 밖이면 자동 추적
    if (mag < 0.3) {
      mag = 0; mvx = mvz = 0;
      if (!h.aw && !h.cast && !h.dash && h.stunT <= 0 && !rooted && !pickAttackTarget(h)) {
        const t = acquireTarget(h);
        if (t) { const dx = t.x - h.x, dz = t.z - h.z, l = Math.hypot(dx, dz) || 1; mvx = dx / l; mvz = dz / l; mag = 1; }
      }
    }
  }
  const wantsMove = mag > 0.08;
  if (h.stunT > 0) {                              // 기절/공중: 모든 행동 불가
    h.aw = null; h.cast = null; h.dash = null; h.rec = null; h.vx = h.vz = 0;
  } else if (h.cast) {                            // 시전 중: 이동·평타 불가, 취소 불가
    const c = h.cast; c.t += dt; h.vx = h.vz = 0;
    if (c.fx !== null && c.fx !== undefined) faceTo(h, c.fx, c.fz);
    if (c.t >= c.dur) { const S = skS(h, c.i); h.cast = null; castSkill(h, c.i, c.dx, c.dz, c.power, true); if (!h.dead) h.rec = { type: S.pose, t: 0, dur: S.rec }; }
  } else if (h.dash) {
    const d = h.dash; d.t += dt; const mx = d.dx * d.sp * dt, mz = d.dz * d.sp * dt; h.x += mx; h.z += mz; moved = d.sp; boundsClamp(h);
    if (d.push || d.onHit) dashPush(h, d, mx, mz);
    if (d.t >= d.dur) { h.dash = null; if (d.land) d.land(h); }
  } else {
    // 평타 선딜: 사람 플레이어는 이동하면 취소(발사 안 됨, 쿨타임 소모 없음). 봇은 끝까지 쏜다.
    if (h.aw) {
      const a = h.aw;
      if (!h.bot && wantsMove && !rooted) { h.aw = null; }
      else {
        a.t += dt; const tg = a.tgt;
        if (!targetable(tg) || dist(h, tg) - tg.r * 0.6 > h.range + 1.2) h.aw = null;
        else { faceTo(h, tg.x - h.x, tg.z - h.z); if (a.t >= a.dur) { doAttack(h, tg); h.atkCd = Math.max(0.05, 1 / h.as - a.dur); h.rec = { type: 'atk', t: 0, dur: 0.28 }; h.aw = null; } }
      }
    }
    if (wantsMove && !rooted && !(h.aw && h.bot)) {
      cancelRecall(h); if (h.rec) h.rec.t = Math.max(h.rec.t, h.rec.dur - 0.1);   // 이동으로 후딜 취소
      const sp = h.baseMs * msMul(h) * mag;
      const nx = mvx / Math.hypot(mvx, mvz), nz = mvz / Math.hypot(mvx, mvz);
      h.vx = nx * sp; h.vz = nz * sp; h.x += h.vx * dt; h.z += h.vz * dt; moved = sp; boundsClamp(h);
      faceTo(h, nx, nz);
    } else { h.vx = h.vz = 0; if (wantsMove && rooted && !h.aw) faceTo(h, mvx, mvz); }
    if (!h.aw && I.atk && h.atkCd <= 0 && (h.bot || !wantsMove || rooted)) {
      const t = pickAttackTarget(h);
      if (t) { h.aw = { t: 0, dur: clamp(0.26 * (0.78 / h.as), 0.12, 0.28), tgt: t }; h.rec = null; faceTo(h, t.x - h.x, t.z - h.z); }
    }
  }
  // 모션 상태(시각용)
  h.pose = null;
  if (h.cast) { const p = h.cast.t / h.cast.dur; h.pose = { type: skS(h, h.cast.i).pose, p, e: ease(p * 1.7) }; }
  else if (h.aw) { const p = h.aw.t / h.aw.dur; h.pose = { type: 'atk', p, e: ease(p * 1.7) }; }
  else if (h.rec) { h.rec.t += dt; if (h.rec.t >= h.rec.dur) h.rec = null; else h.pose = { type: h.rec.type, p: 1, e: 1 - ease(h.rec.t / h.rec.dur) }; }
  h.spd += (moved - h.spd) * Math.min(1, dt * 12);
  // 귀환 진행
  if (h.recall) {
    h.recall.t += dt;
    if (h.recall.t >= 4) { burst(h.x, 1, h.z, 0x8fe0ff, 24, 7, 0.8); decal('beam', h.x, h.z, 1, 1.4, 0x8fe0ff, 0.6, 0.6); h.x = baseX(h.team) + teamDir(h.team) * 7; h.z = 0; h.recall = null; burst(h.x, 1, h.z, 0x8fe0ff, 24, 7, 0.8); decal('beam', h.x, h.z, 1, 1.4, 0x8fe0ff, 0.6, 0.6); SND.recall(); }
  }
  h.aura.material.opacity = h.recall ? 0.25 + 0.15 * Math.sin(G.t * 12) : h.shield > 0 ? 0.28 : 0;
  h.aura.material.color.setHex(h.recall ? 0x8fe0ff : 0xbfe9ff);
  h.aura.scale.setScalar(h.recall ? 1.1 + 0.2 * Math.sin(G.t * 6) : 1);
}
function dashPush(h, d, mx, mz) {   // 베타 Q: 돌진하며 피해 + 충돌한 적을 끝까지 밀어냄
  for (const u of G.units) {
    if (u.dead || u.team === h.team || u.structure || !targetable(u) || d.hit.has(u.id)) continue;
    const rx = u.x - h.x, rz = u.z - h.z, along = rx * d.dx + rz * d.dz, perp = Math.abs(rx * -d.dz + rz * d.dx);
    if (along > -0.5 && along < 1.5 + u.r && perp < 1.0 + u.r * 0.6) { d.hit.add(u.id); if (d.pushed) d.pushed.push(u); damage(h, u, d.dmg); if (d.onHit && !u.dead) d.onHit(u); burst(u.x, 1.1, u.z, 0xffffff, 7, 4, 0.4); SND.hit(u.x); }
  }
  for (const u of d.pushed || []) { if (u.dead) continue; u.x += mx; u.z += mz; u.stunT = Math.max(u.stunT, 0.12); if (u.type === 'hero') boundsClamp(u); else u.z = clamp(u.z, -HALF_W, HALF_W); }
}

/* ---- 미니언/타워 ---- */
function validTarget(m, t, leash) { return t && targetable(t) && Math.hypot(t.x - m.x, t.z - m.z) < leash; }
function acquireMinionTarget(m) {
  const aggro = m.ranged ? 6.2 : 4;   // 사거리 안팎만 인식 (멀리서 영웅에게 끌려가지 않게)
  let best = null, bd = aggro + 1;
  for (const u of G.units) { if (u.type !== 'hero' || u.team === m.team || !targetable(u) || (u.drawT || 0) <= G.t || u.drawTeam !== m.team) continue; const d = dist(m, u); if (d < bd) { bd = d; best = u; } }
  if (best) return best;
  bd = aggro;
  for (const u of G.units) { if (u.team === m.team || !targetable(u) || u.type !== 'minion') continue; const d = dist(m, u); if (d < bd) { bd = d; best = u; } }
  if (best) return best;
  // 아군 영웅을 때린 영웅 우선
  bd = aggro * 0.8;
  for (const u of G.units) { if (u.team === m.team || !targetable(u) || u.type !== 'hero') continue; const d = dist(m, u); if (d < bd) { bd = d; best = u; } }
  if (best) return best;
  bd = aggro + 1.2;
  for (const u of G.units) { if (u.team === m.team || !targetable(u) || !u.structure) continue; const d = dist(m, u) - u.r; if (d < bd) { bd = d; best = u; } }
  return best;
}
function updateMinion(m, dt) {
  m.atkCd -= dt; m.act = Math.max(0, m.act - dt * 3.5); m.thinkT -= dt;
  if (m.stunT > 0) { m.vx = m.vz = 0; m.spd += (0 - m.spd) * Math.min(1, dt * 10); return; }
  if (m.thinkT <= 0 || !validTarget(m, m.tgt, 9)) { m.thinkT = 0.25; m.tgt = acquireMinionTarget(m); }
  const t = m.tgt; let sp = 0;
  const dir = teamDir(m.team), msm = isRooted(m) ? 0 : msMul(m);
  if (t) {
    const dx = t.x - m.x, dz = t.z - m.z, d = Math.hypot(dx, dz) || 1, reach = m.range + t.r * 0.7;
    if (d > reach) { sp = m.ms * msm; m.vx = dx / d * sp; m.vz = dz / d * sp; m.x += m.vx * dt; m.z += m.vz * dt; faceTo(m, dx, dz); }
    else { faceTo(m, dx, dz); m.vx = m.vz = 0; if (m.atkCd <= 0) doAttack(m, t); }
  } else {
    // 라인을 따라 전진, z 는 라인 오프셋으로 서서히 수렴
    m.vx = dir * m.ms * msm; m.vz = clamp((m.lane - m.z) * 0.8, -1, 1) * msm; m.x += m.vx * dt; m.z += m.vz * dt; sp = m.ms * msm; faceTo(m, m.vx, m.vz);
  }
  m.z = clamp(m.z, -HALF_W + 0.5, HALF_W - 0.5); m.spd += (sp - m.spd) * Math.min(1, dt * 10);
}
function updateStructure(s, dt) {
  if (s.dead) return;
  if (s.obj.crystal) { s.obj.crystal.rotation.y += dt * 1.5; s.obj.crystal.position.y += Math.sin(G.t * 2 + s.x) * dt * 0.15; }
  if (s.type !== 'tower') return;
  s.atkCd -= dt;
  const inR = (u) => dist(s, u) - u.r * 0.5 <= s.range;
  let t = null;
  for (const h of G.heroes) { if (h.team !== s.team && targetable(h) && (h.towerAggro || 0) > G.t && inR(h)) { t = h; break; } }
  if (!t) { let bd = 1e9; for (const u of G.units) { if (u.team === s.team || !targetable(u) || u.type !== 'minion' || !inR(u)) continue; const d = dist(s, u); if (d < bd) { bd = d; t = u; } } }
  if (!t) { let bd = 1e9; for (const u of G.units) { if (u.team === s.team || !targetable(u) || u.type !== 'hero' || !inR(u)) continue; const d = dist(s, u); if (d < bd) { bd = d; t = u; } } }
  if (t && s.atkCd <= 0) { doAttack(s, t); s.act = 0; }
}
function separate(dt) {
  const us = G.units;
  for (let i = 0; i < us.length; i++) {
    const a = us[i]; if (a.dead || a.structure) continue;
    for (let j = i + 1; j < us.length; j++) {
      const b = us[j]; if (b.dead || b.structure) continue;
      const dx = b.x - a.x, dz = b.z - a.z, rr = a.r + b.r, d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr || d2 < 1e-6) { if (d2 < 1e-6) { a.x += rnd(-0.01, 0.01); } continue; }
      if (a.dash || b.dash) continue;
      const d = Math.sqrt(d2), ov = (rr - d), ma = a.type === 'hero' ? 3 : 1, mb = b.type === 'hero' ? 3 : 1, k = ov / (ma + mb);
      a.x -= dx / d * k * mb; a.z -= dz / d * k * mb; b.x += dx / d * k * ma; b.z += dz / d * k * ma;
    }
    for (const s of us) { if (!s.structure || s.dead) continue; const dx = a.x - s.x, dz = a.z - s.z, d = Math.hypot(dx, dz), rr = s.r + a.r; if (d < rr && d > 1e-4) { a.x = s.x + dx / d * rr; a.z = s.z + dz / d * rr; } }
    if (a.type === 'hero') boundsClamp(a); else { a.z = clamp(a.z, -HALF_W, HALF_W); }
  }
}

/* ------------------------------ 봇 AI ------------------------------ */
const DIFF = [
  { name: '쉬움', aggro: 0.25, aimErr: 0.2, skillProb: 0.35, dodge: 0.0, lead: 0.0, retreat: 0.4, react: 0.45, harass: 0.45 },
  { name: '보통', aggro: 0.55, aimErr: 0.09, skillProb: 0.7, dodge: 0.3, lead: 0.7, retreat: 0.34, react: 0.28, harass: 0.8 },
  { name: '어려움', aggro: 0.85, aimErr: 0.03, skillProb: 1, dodge: 0.65, lead: 1, retreat: 0.3, react: 0.14, harass: 1 },
];
const BUY = ['ad', 'boots', 'hp', 'as', 'armor', 'ad', 'hp', 'mp', 'ad', 'armor', 'as', 'hp'];
function towerThreat(x, z, team, margin = 1) {
  for (const s of G.towers[1 - team]) { if (!s.dead && Math.hypot(x - s.x, z - s.z) < s.range + margin) return s; }
  return null;
}
function allyMinionsNear(team, p, r) { let n = 0; for (const u of G.units) if (!u.dead && u.type === 'minion' && u.team === team && Math.hypot(u.x - p.x, u.z - p.z) < r) n++; return n; }
/* ---- 위협(영향력) 지도: 팀 T 관점의 공간 위협 격자. 틱당 팀당 1회만 계산(G.t 캐시). x 간격 1.0, z 5행
   cell = 적 미니언 사거리(아군 미니언이 가까이 있으면 어그로 분산으로 감소) + 적 타워(근처 아군 미니언이 있으면 감소) + 적 영웅 도달범위(스킬 준비 반영)
          - 안전항(아군 타워 사거리, 아군 미니언 밀집). 값 = 초당 예상 피해(방어력 0 기준, 영웅 방어력은 질의 시 보정하지 않음) ---- */
const TM_NX = 133, TM_NZ = 5, TM_Z0 = -6.4, TM_DZ = 3.2, _tm = [null, null];
const tmX = (x) => clamp(Math.round(x) + 66, 0, TM_NX - 1), tmZ = (z) => clamp(Math.round((z - TM_Z0) / TM_DZ), 0, TM_NZ - 1);
function threatMap(team) {
  let c = _tm[team];
  if (c && c.t === G.t && c.u === G.units) return c;
  if (!c) c = _tm[team] = { g: new Float32Array(TM_NX * TM_NZ) };
  c.t = G.t; c.u = G.units; const g = c.g; g.fill(0);
  const splat = (x, z, rr, w, soft) => {   // rr 안은 w, soft 거리까지 w*0.4 (곧 도착할 적)
    const R = rr + soft, i0 = tmX(x - R), i1 = tmX(x + R);
    for (let i = i0; i <= i1; i++) for (let j = 0; j < TM_NZ; j++) {
      const d = Math.hypot(i - 66 - x, TM_Z0 + j * TM_DZ - z); if (d < rr) g[i * TM_NZ + j] += w; else if (d < R) g[i * TM_NZ + j] += w * 0.4;
    }
  };
  const mine = [];
  for (const u of G.units) if (!u.dead && u.type === 'minion' && u.team === team) mine.push(u);
  for (const u of G.units) {
    if (u.dead || u.team === team || u.type !== 'minion') continue;
    let n = 0; for (const a of mine) if (Math.hypot(a.x - u.x, a.z - u.z) < u.range + 2) n++;
    splat(u.x, u.z, u.range + 1.0, u.dmg * u.as / (1 + 0.3 * n), 4);   // 아군이 가까이 있으면 그쪽을 먼저 때린다
  }
  for (const t of G.towers[1 - team]) {
    if (t.dead) continue;
    let n = 0; for (const a of mine) if (Math.hypot(a.x - t.x, a.z - t.z) < t.range + 1) n++;
    splat(t.x, t.z, t.range + 0.3, 110 * (n >= 3 ? 0.35 : n >= 1 ? 0.6 : 1), 0);   // 타워는 미니언을 먼저 노린다
  }
  let arm = 0, na = 0; for (const e of G.heroes) if (e.team === team && !e.dead) { arm += e.armor; na++; }
  const mult = 100 / (100 + (na ? arm / na : 0));
  for (const e of G.heroes) {
    if (e.dead || e.team === team || e.recall) continue;
    let rdy = 0; for (let i = 0; i < 4; i++) if (e.rank[i] > 0 && e.cd[i] <= 0.5 && e.mp >= skMana(e, i)) rdy++;
    splat(e.x, e.z, e.range + 1.0 + (rdy ? 2.0 : 0), e.ad * (e.adMul || 1) * e.as * mult + rdy * (45 + e.level * 14) / 3, 1.5);
  }
  for (const t of G.towers[team]) if (!t.dead) splat(t.x, t.z, t.range, -40, 0);   // 안전항: 아군 타워가 보호해 준다
  for (const a of mine) splat(a.x, a.z, 2.5, -4, 0);
  for (let k = 0; k < g.length; k++) if (g[k] < 0) g[k] = 0;
  return c;
}
/** 팀 team 의 영웅이 (x,z)에 서 있을 때 초당 예상 피해(방어력 0 기준) */
const threatAt = (team, x, z) => threatMap(team).g[tmX(x) * TM_NZ + tmZ(z)];
/** (fromX,fromZ) 반경 maxDist 안에서 위협이 가장 낮은 칸. toX 가 있으면 그쪽(예: 아군 기지)으로 후퇴하는 칸만. 이동 거리에도 약한 비용 */
function safestPoint(team, h, fromX, fromZ, maxDist, toX) {
  const g = threatMap(team).g; let bx = fromX, bz = fromZ, bc = g[tmX(fromX) * TM_NZ + tmZ(fromZ)] - 3;   // 현 위치에 약한 우대(들락날락 방지)
  for (let x = Math.round(fromX - maxDist); x <= fromX + maxDist; x++) for (let j = 0; j < TM_NZ; j++) {
    const z = TM_Z0 + j * TM_DZ, d = Math.hypot(x - fromX, z - fromZ); if (d > maxDist) continue;
    if (toX !== undefined && Math.abs(x - toX) > Math.abs(fromX - toX) + 0.5) continue;
    const cc = g[tmX(x) * TM_NZ + j] + d * 2; if (cc < bc) { bc = cc; bx = x; bz = z; }
  }
  return { x: bx, z: bz };
}
const retreatPoint = (team, h, fromX, fromZ) => safestPoint(team, h, fromX, fromZ, 9, baseX(team));
/* 막타 판단: 아군 미니언의 투사체·근접 DPS를 감안해 '내 공격이 닿을 때 체력'을 예측한다 */
function botLastHit(h) {
  const dmgBase = h.ad * (h.adMul || 1), melee = h.def.melee, res = { kill: null, soon: null };
  let ks = 1e9, ss = 1e9;
  for (const u of G.units) {
    if (u.dead || u.team === h.team || u.type !== 'minion' || !targetable(u)) continue;
    const d = dist(h, u) - u.r * 0.6; if (d > h.range + 7) continue;
    const mult = 100 / (100 + Math.max(0, u.armor)), my = dmgBase * mult;
    let inc = 0; for (const p of G.projs) if (p.target === u && !p.line) inc += p.dmg * mult;
    let dps = 0; for (const a of G.units) if (!a.dead && a.team === h.team && a.type === 'minion' && a.tgt === u) dps += a.dmg * a.as * mult;
    const eta = 0.3 + (melee ? 0 : Math.max(0, d) / h.def.pspeed), pred = u.hp - inc - dps * eta;
    if (towerThreat(u.x, u.z, h.team, 0) && allyMinionsNear(h.team, u, 9) < 2) continue;   // 포탑 밑 미니언은 아군 없이 건드리지 않음
    if (pred > 0 && pred <= my * 1.0) { if (d <= h.range) { const sc = pred - (u.siege ? 400 : u.ranged ? 80 : 0); if (sc < ks) { ks = sc; res.kill = u; } } else if (pred < ss) { ss = pred; res.soon = u; } }
    else if (pred > my && pred <= my * 2.3 && pred < ss) { ss = pred; res.soon = u; }
  }
  return res;
}
/* 교전 승산: 서로의 초당 피해로 '상대/나를 잡는 데 걸리는 시간'을 비교 (CC 있는 영웅은 보너스) */
const heroDps = (a, vs) => a.ad * (a.adMul || 1) * a.as * 100 / (100 + Math.max(0, vs.armor));
function engageOdds(h, foe) {
  const myD = heroDps(h, foe) * (h.def.melee ? 1.5 : 1.2) + 30, foeD = heroDps(foe, h) * (foe.def.melee ? 1 : 1.1) + 20;
  return (h.hp + h.shield) / foeD / (foe.hp / myD);     // >1 이면 내가 유리
}
function botMove(h, tx, tz, stop = 0.5) {
  const dx = tx - h.x, dz = tz - h.z, d = Math.hypot(dx, dz);
  if (d < stop) { h.in.mx = h.in.mz = 0; return; }
  const m = Math.min(1, d / 1.5); let ux = dx / d, uz = dz / d;
  // 지역 조향: 포탑·미니언·영웅 같은 장애물 앞에서 비켜 간다 (직선으로 박히지 않도록)
  const L = 2.6, obs = [];
  for (const o of G.units) {
    if (o === h || o.dead || o.dash || o.type === 'nexus' && false) continue;
    const ox = o.x - h.x, oz = o.z - h.z; if (ox * ux + oz * uz < -0.3 || ox * ox + oz * oz > (L + o.r + 1.5) * (L + o.r + 1.5)) continue;
    if (Math.hypot(o.x - tx, o.z - tz) < o.r + stop + 0.9) continue;   // 목적지(공격 대상 등) 자체는 피하지 않음
    obs.push(o);
  }
  const hb = h.bot && h.bot.mode !== 'engage' ? h.bot : null, hs = hb ? Math.max(40, h.hp + h.shield) : 0, tHere = hb ? threatAt(h.team, h.x, h.z) : 0, tDst = hb ? threatAt(h.team, tx, tz) : 0;   // 위협 지도: 목적지보다 더 위험한 길목은 돌아간다
  if (obs.length || hb) {
    const prev = h._sa || 0; let best = -9, ba = 0;
    for (let k = -6; k <= 6; k++) {
      const a = k * 0.42, c = Math.cos(a), s = Math.sin(a), vx = ux * c - uz * s, vz = ux * s + uz * c; let pen = 0;
      for (const o of obs) {
        const px = o.x - h.x, pz = o.z - h.z, t = px * vx + pz * vz; if (t < -o.r) continue;
        const perp = Math.abs(px * vz - pz * vx), cl = o.r + h.r + (o.structure ? 0.55 : o.type === 'hero' ? 0.35 : 0.2);
        if (perp < cl && t < L + o.r) pen += (1 - perp / cl) * (1 - Math.max(0, t) / (L + o.r)) * (o.structure ? 3.5 : 1.2);
      }
      if (hb) { const q = threatAt(h.team, h.x + vx * L, h.z + vz * L) - Math.max(tHere, tDst); if (q > 0) pen += Math.min(1.5, q * 3 / hs); }
      const sc = c - pen + (obs.length && k !== 0 && Math.sign(k) === Math.sign(prev) ? 0.3 : 0) - Math.abs(a) * 0.05;
      if (sc > best) { best = sc; ba = a; }
    }
    h._sa = ba; const c = Math.cos(ba), s = Math.sin(ba), nx = ux * c - uz * s, nz = ux * s + uz * c; ux = nx; uz = nz;
  } else h._sa = 0;
  h.in.mx = ux * m; h.in.mz = uz * m;
}
function botPickSkill(h) {
  if (canLearn(h, 3)) return 3;
  let best = -1, bs = 1e9;
  h.def.lw.forEach((w, i) => { if (w > 0 && canLearn(h, i)) { const sc = h.rank[i] / w; if (sc < bs) { bs = sc; best = i; } } });
  return best;
}
/** 봇 쇼핑: h.def.build(아이템 id 순서)를 차례로 구매. 목표가 비싸면 재료(구성품)를 먼저 사고, 인벤토리가 가득 차면 가치가 가장 낮은 아이템을 판다 */
function botPlan(h) {
  const b = h.bot, path = h.def.build;
  let id;
  for (let g = 0; g < 40; g++) {
    id = b.queue.length ? b.queue[0] : path[b.buyIdx];
    if (id === undefined) return null;
    const have = h.inv.includes(id) || (ITEM[id].tier === 'boots2' && h.inv.some((x) => ITEM[x].tier === 'boots2'));
    if (!have) break;
    if (b.queue.length) b.queue.shift(); else b.buyIdx++;
  }
  const q = buyQuote(h, id);
  if (q.price <= h.gold) return { id, adv: true };
  const pool = h.inv.slice(), missing = [];
  for (const c of ITEM[id].from) { const i = pool.indexOf(c); if (i >= 0) pool.splice(i, 1); else missing.push(c); }
  missing.sort((x, y) => ITEM[y].cost - ITEM[x].cost);
  for (const c of missing) { const cq = buyQuote(h, c); if (h.inv.length < INV_MAX - 1 && cq.price >= 100 && cq.price <= h.gold) return { id: c, adv: false }; }
  return null;
}
function botBuy(h) {
  const b = h.bot; if (!b) return;
  // 자주 죽으면(킬보다 데스가 2 이상 많음) 방어 아이템을 우선 끼워 넣는다 (최대 2회)
  if (h.deaths > h.kills + 1 && b.adaptN < 2 && G.t > 200) { b.queue.unshift(['chain', 'giant'][b.adaptN]); b.adaptN++; }
  for (let guard = 0; guard < 8; guard++) {
    const plan = botPlan(h); if (!plan) return;
    let q = buyQuote(h, plan.id);
    if (q.price > h.gold) return;
    if (q.slotsAfter > INV_MAX) {   // 가득 참 → 소모되지 않는 아이템 중 가장 싼 것을 판매
      let bi = -1; h.inv.forEach((x, i) => { if (!q.consumes.includes(x) && (bi < 0 || ITEM[x].cost < ITEM[h.inv[bi]].cost)) bi = i; });
      if (bi < 0) return;
      sellItem(h, bi); q = buyQuote(h, plan.id); if (!q.ok) return;
    }
    if (!buyItem(h, plan.id)) return;
    if (plan.adv) { if (b.queue.length) b.queue.shift(); else b.buyIdx++; }
  }
}
/* ================= 행동 트리 (Behavior Tree) 코어 =================
   노드는 (s) => 상태 함수. s = 블랙보드(botSense가 매 틱 만든다). 상태: OK(성공) / FAIL(실패) / RUN(진행 중)
   Sel(a,b,..)   : 앞에서부터 FAIL이 아닌 첫 자식의 상태를 돌려준다 (우선순위 선택)
   Seq(a,b,..)   : 모두 OK여야 OK. 중간에 FAIL/RUN이면 그 상태에서 멈춘다
   Par(a,b,..)   : 모든 자식을 실행(채널 병행: 이동/공격/스킬). 하나라도 FAIL이 아니면 OK(RUN이 있으면 RUN)
   Cond(fn)      : fn(s)가 참이면 OK 아니면 FAIL          Act(fn): fn(s) 실행 후 항상 OK
   Run(fn)       : fn(s)가 직접 OK/FAIL/RUN을 돌려준다   Not(n) / Succeed(n): 결과 반전 / 항상 OK
   Cooldown(key,sec,n): n이 FAIL이 아닐 때 sec초 동안 재실행 막음
   Delay(key,lo,hi,n) : 사람 같은 반응 지연. 조건이 처음 도달한 뒤 lo~hi초 후에야 n 실행(그동안 RUN)
   Mode(name,enter,keep,minT,cool,act): '의지' 행동. 진입하면 minT 동안은 흔들리지 않고, 이후엔 keep 조건이 참인 동안만 RUN 유지 */
const OK = 1, FAIL = 0, RUN = 2;
const Sel = (...c) => (s) => { for (const f of c) { const r = f(s); if (r !== FAIL) return r; } return FAIL; };
const Seq = (...c) => (s) => { for (const f of c) { const r = f(s); if (r !== OK) return r; } return OK; };
const Par = (...c) => (s) => { let any = FAIL; for (const f of c) { const r = f(s); if (r === RUN) any = RUN; else if (r === OK && any === FAIL) any = OK; } return any; };
const Cond = (fn) => (s) => (fn(s) ? OK : FAIL);
const Act = (fn) => (s) => { fn(s); return OK; };
const Run = (fn) => (s) => fn(s);
const Not = (n) => (s) => { const r = n(s); return r === OK ? FAIL : r === FAIL ? OK : r; };
const Succeed = (n) => (s) => { n(s); return OK; };
const Cooldown = (key, sec, n) => (s) => { const B = s.B; if ((B.cdn[key] || 0) > G.t) return FAIL; const r = n(s); if (r !== FAIL) B.cdn[key] = G.t + sec; return r; };
const Delay = (key, lo, hi, n) => (s) => {
  const B = s.B, d = B.dly[key]; s.seen[key] = 1;
  if (!d) { B.dly[key] = { at: G.t + rnd(lo, hi) }; return RUN; }
  if (G.t < d.at) return RUN;
  return n(s);
};
const Mode = (name, enter, keep, minT, cool, act) => (s) => {
  const B = s.B;
  if (B.mode === name) {
    if ((G.t - B.modeT < minT && !s.abort) || keep(s)) { s.ran = name; act(s); return RUN; }
    B.mode = null; B.cd[name] = G.t + cool; return FAIL;
  }
  if ((B.cd[name] || 0) <= G.t && enter(s)) { B.mode = name; B.modeT = G.t; s.ran = name; act(s); return RUN; }
  return FAIL;
};
/* ------------------------------ 영웅별 행동 트리 ------------------------------
   HERO_DEFS[k].tree = { override, skills, push, escape }  (각각 (s)=>OK|FAIL|RUN)
   읽는 블랙보드: s.h s.B s.dir s.foe s.fd s.fp s.has s.hpP s.hpAbs s.danger s.underTower s.pushStance
                  s.roll s.dx s.dz s.ang s.missileLive  /  쓰는 필드: s.ignoreFoe (Harin 오버라이드) */
const NEVER = () => FAIL;
// 스킬 k를 쓸 수 있고 조건 cond(s)가 참이면 시전한다. args(s) → [dx,dz,power,...] (없으면 인자 없이 시전)
const CastIf = (k, cond, args, after) => (s) => {
  if (!canCast(s.h, k) || (cond && !cond(s))) return FAIL;
  castSkill(s.h, k, ...(args ? args(s) : [])); if (after) after(s); return OK;
};
const AIM = (pw) => (s) => [s.dx, s.dz, pw === undefined ? 1 : typeof pw === 'function' ? pw(s) : pw];
const BACK = (pw) => (s) => [-s.dx, -s.dz, pw === undefined ? 1 : pw];
// 투척(포물선) 조준: 적의 이동을 비행시간(거리/11)만큼 앞질러 겨냥, 난이도별 리드/오차 적용. [dx,dz,power]
const AIMLOB = (s) => {
  const f = s.foe, h = s.h, t = s.fd / 11 * s.D.lead, px = f.x + (f.vx || 0) * t, pz = f.z + (f.vz || 0) * t, d = Math.hypot(px - h.x, pz - h.z) || 1;
  const a = Math.atan2(px - h.x, pz - h.z) + rnd(-s.D.aimErr, s.D.aimErr); return [Math.sin(a), Math.cos(a), Math.min(1, d / 8)];
};
// 구석이면 뒤가 아니라 중앙 쪽 옆으로 도약해 근접의 몸통 박치기를 피한다
const PEEL = (s) => { if (!s.cornered) return [-s.dx, -s.dz, 1]; const sg = (-s.dz * -s.h.z) >= 0 ? 1 : -1; return [-s.dz * sg, s.dx * sg, 1]; };
const wavePack = (h, r) => {   // 사거리(8) 안의 적 미니언 중 r 반경에 가장 많이 몰린 지점 → {u, n}
  let best = null, bn = 0;
  for (const u of G.units) { if (u.dead || u.team === h.team || u.type !== 'minion' || Math.hypot(u.x - h.x, u.z - h.z) > 8) continue;
    let n = 0; for (const v of G.units) if (!v.dead && v.team === u.team && v.type === 'minion' && Math.hypot(v.x - u.x, v.z - u.z) < r) n++;
    if (n > bn) { bn = n; best = u; } }
  return { u: best, n: bn };
};
HERO_DEFS.vanguard.tree = {
  override: NEVER,
  skills: Sel(
    // 날아가는 미사일: 적 영웅이 폭발 범위에 들면 재시전으로 기폭 (매 틱 실행)
    Seq(Cond((s) => s.missileLive), Run((s) => {
      const m = s.h.missile; for (const e of G.heroes) if (e.team !== s.h.team && !e.dead && Math.hypot(e.x - m.x, e.z - m.z) < 2.7) { castSkill(s.h, 3, null, null, null); break; }
      return OK; })),
    Par(
      Sel(
        CastIf(3, (s) => s.roll && s.fd < 16 && (s.fp < 0.65 || s.foe.hp < 380 || s.killable), AIM(1)),        // Execute/Poke: 미사일
        CastIf(1, (s) => s.roll && s.fd < 9.5 && s.fd > 1.2, AIMLOB)),                                       // 유탄: 이동 예측 + 접근하는 근접 견제(zoning)
      CastIf(0, (s) => s.roll && s.fd < s.h.range + 1),                                                       // 공속 버프
      CastIf(2, (s) => s.roll && s.fd < 3.2 && !s.killable, PEEL))),                                         // Peel: 근접이 붙으면 도약 (구석이면 옆으로)
  push: Seq(     // 웨이브 푸시: 적 영웅이 멀고 마나가 넉넉하면 뭉친 미니언 위에 유탄
    Cond((s) => canCast(s.h, 1) && s.pushStance && !s.underTower && s.hpP > 0.6 && s.h.mp > s.h.maxmp * 0.45 && (!s.has || s.fd > 14)),
    Run((s) => { const w = wavePack(s.h, 2.4); if (w.n < 3) return FAIL; const d = Math.hypot(w.u.x - s.h.x, w.u.z - s.h.z) || 1;
      castSkill(s.h, 1, (w.u.x - s.h.x) / d, (w.u.z - s.h.z) / d, Math.min(1, d / 8)); return OK; })),
  escape: CastIf(2, null, (s) => [s.dir, -s.h.z * 0.1, 1]),
};
HERO_DEFS.beta.tree = {
  override: NEVER,
  skills: Par(
    Sel(
      CastIf(3, (s) => s.roll && s.fd < 9.5 && (s.fp < 0.75 || s.killable) && !(s.foeRanged && s.fd < 3), AIM(1)),   // R: 끌어당김
      CastIf(0, (s) => s.roll && s.fd > 3.4 && s.fd < (s.foeFleeing || s.killable ? 8 : 7) && foeHeroDanger(s) < s.hpAbs * 0.5, AIM(1))),   // Q: 간격 좁히기 (도망/확정킬이면 더 멀리)
    CastIf(2, (s) => s.roll && s.fd < 3.4, AIM(1)),                                                          // E: 근접 타격
    CastIf(1, (s) => s.roll && G.t - s.h.lastHeroHitT < 1.2 && s.fd < 5)),                                   // W: 맞는 중 방어
  push: NEVER,
  escape: CastIf(1),
};
{
  const dangerAt = (s) => s.danger(s.foe.x, s.foe.z);
  const inSwamp = (s) => s.h.swamps.some((w) => Math.hypot(s.foe.x - w.x, s.foe.z - w.z) < w.r + 0.5);
  const safe = (s) => !s.underTower && dangerAt(s) < s.hpAbs * 0.45;   // 탱커: 위험 지대가 아니면 붙는다
  const toFoe = (s) => { const a = Math.atan2(s.foe.x - s.h.x, s.foe.z - s.h.z); return [Math.sin(a), Math.cos(a)]; };
  HERO_DEFS.harin.tree = {
    override: NEVER,
    skills: Par(
      // R 해제: 위험하거나(타워 밑) 치명적인 상황에서 적이 아직 건재하면 밧줄을 놓는다
      Seq(Cond((s) => s.h.link && (s.underTower || (s.lethal && s.fp > 0.5))), Act((s) => castSkill(s.h, 3, null, null, null))),
      Sel(
        // R: 도망/확킬 상황이나 교전 개시에서 연결(마나 여유 필요: 유지비)
        CastIf(3, (s) => s.roll && !s.h.link && s.fd < 8.3 && s.h.mp > 150 && s.foe.sl < SL_MAX && safe(s) && s.hpP > 0.4
          && (s.foeFleeing || s.killable || s.fp < 0.4), AIM(1)),
        // Q: 원거리 적을 끌어와 근접전으로 (위험하지 않을 때 견제 겸용)
        CastIf(0, (s) => s.roll && s.fd > 3.2 && s.fd < 5.4 && safe(s) && s.hpP > 0.45 && !s.lethal, AIM(1)),
        // E: 먼저 적 위로 도약해 늪을 깐다 (이후 W를 늪 안에서)
        CastIf(2, (s) => s.roll && s.fd > 1.5 && s.fd < 6.2 && s.hpP > 0.4 && safe(s) && (s.foeFleeing || s.killable || s.foe.sl >= 1 || s.B.mode === 'engage' || s.fd < 5), (s) => [...toFoe(s), Math.min(1, s.fd / 6.5)]),
        // W: 붙어서 속박 + 흡혈 (끌려온 직후 / 도망 방지 / 교전 중)
        CastIf(1, (s) => s.roll && s.fd < 4 && safe(s) && s.hpP > 0.35 && (inSwamp(s) || s.h.cd[2] > 3 || s.h.rank[2] === 0) && (s.B.mode === 'engage' || s.foe.sl >= 2 || s.foeFleeing || s.killable || s.retaliate), AIM(1))),
      Cond(() => false)),
    push: NEVER,
    escape: CastIf(2, (s) => s.has && s.fd < 6.5, (s) => { const [x, z] = toFoe(s); return [-x, -z, 1]; }),   // 후퇴 중 E: 뒤로 도약해 늪으로 추격 둔화
  };
}
/* ==================================================================
   웨이브 클리어 스킬 (Wave-Clear Skills)  -  근접 영웅이 스킬로 미니언 웨이브를 정리해 웨이브 균형을 맞춘다
   HERO_DEFS[k].tree.clear = waveClearSkills  (nodePushSkill 이 평타 중에도 매 틱 호출; 0.25초 단위로 판단)
   조건: 적 영웅이 멀다(>13) · 타워 밑 아님 · 체력 50%+ · 시전 후에도 마나 예비분 유지(적 영웅이 가까우면 교전용으로 더 남긴다)
   Beta: 돌진(Q)/대지 강타(E)/강제 소환(R)을 미니언 3+(포격 미니언 가중)가 일직선·사각형 안에 있을 때
   Harin: 점액 도약(E) 3+ 뭉친 미니언 위로 · 점액 낚아채기(Q) 포격/원거리 미니언을 끌어와 막타 · 점액 포옹(W) 체력이 깎였을 때 큰 미니언에 붙어 회복
   ================================================================== */
const clearHits = (h, dx, dz, len, hw) => foesRect(h, dx, dz, len, hw, 0.2).filter((o) => o.u.type === 'minion');
const clearVal = (hits) => { let v = 0; for (const o of hits) v += o.u.siege ? 3 : o.u.ranged ? 1.3 : 1; return v; };   // 포격(siege)/원거리 가중
// 가장 많이(가중) 맞는 방향 탐색: 적 미니언 쪽을 향한 후보 방향 중 최선 → {dx,dz,n,v}
function clearBestDir(h, len, hw, reach) {
  let best = null;
  for (const u of G.units) {
    if (u.dead || u.team === h.team || u.type !== 'minion' || !targetable(u)) continue;
    const d = Math.hypot(u.x - h.x, u.z - h.z); if (d > reach || d < 0.3) continue;
    const dx = (u.x - h.x) / d, dz = (u.z - h.z) / d, hits = clearHits(h, dx, dz, len, hw), v = clearVal(hits);
    if (!best || v > best.v) best = { dx, dz, n: hits.length, v };
  }
  return best;
}
function waveClearSkills(s) {
  const h = s.h, B = s.B, id = h.def.id; if (!h.def.melee) return FAIL;
  if (G.t < (B.clearT || 0)) return FAIL; B.clearT = G.t + 0.25;
  if (h.dash || h.cast || h.stunT > 0 || s.underTower || s.hpP < 0.5 || (s.has && s.fd < 13) || s.dangerHere > s.hpAbs * 0.5) return FAIL;
  const resv = (s.has && s.fd < 28 ? 0.3 : 0.1) * h.maxmp, can = (k) => canCast(h, k) && h.mp - skMana(h, k) >= resv, cast = (k, d, pw) => { castSkill(h, k, d.dx, d.dz, pw === undefined ? 1 : pw); return OK; };
  if (id === 'beta') {
    if (can(3) && s.hpP > 0.7 && (!s.has || s.fd > 20)) { const d = clearBestDir(h, 10, 2.1, 9); if (d && d.n >= 5) return cast(3, d); }   // R: 큰 웨이브를 끌어당겨 한 번에 (적 영웅은 멀 때만)
    if (can(2)) { const d = clearBestDir(h, 3.8, 1.7, 4); if (d && d.v >= 3) return cast(2, d); }                                  // E: 앞의 뭉친 미니언 띄우기
    if (can(0)) { const d = clearBestDir(h, 6.5, 1.2, 7); if (d && d.v >= 3.5 && s.danger(h.x + d.dx * 6, h.z + d.dz * 6) < s.hpAbs * 0.3) return cast(0, d); }   // Q: 일직선으로 휩쓸기
  } else if (id === 'harin') {
    const mins = G.units.filter((u) => !u.dead && u.team !== h.team && u.type === 'minion' && targetable(u));
    const dd = (u) => Math.hypot(u.x - h.x, u.z - h.z);
    // E: 뭉친 미니언 위로 도약해 늪 (웨이브 정리 · 푸시)
    if (can(2) && s.hpP >= 0.6) { const w = wavePack(h, 2.6); if (w.n >= 3 && s.danger(w.u.x, w.u.z) < s.hpAbs * 0.5) { const d = dd(w.u) || 1; return cast(2, { dx: (w.u.x - h.x) / d, dz: (w.u.z - h.z) / d }, Math.min(1, d / 6.5)); } }
    // Q: 포격/원거리 미니언(또는 막타 가능한 미니언)을 근접 사거리로 끌어온다
    if (can(0) && s.hpP >= 0.5) {
      const qd = rk([22, 34, 46, 58, 70], h.rank[0]) + 0.04 * h.maxhp + 0.2 * h.ap; let tg = null, ts = -1e9;
      for (const u of mins) { const d = dd(u); if (d < 3 || d > 5.4) continue; const kill = u.hp <= qd * 0.7 * 100 / (100 + (u.armor || 0)); if (!(u.siege || u.ranged || kill)) continue; const sc = (u.siege ? 3000 : u.ranged ? 1500 : 0) + (kill ? 1000 : 0) - d * 10; if (sc > ts) { ts = sc; tg = u; } }
      if (tg) { const d = dd(tg); return cast(0, { dx: (tg.x - h.x) / d, dz: (tg.z - h.z) / d }); }
    }
    // W: 체력이 깎였을 때 몸집 큰 미니언에 붙어 회복 (원거리/포격 우선)
    if (can(1) && s.hpP < 0.85) {
      let tg = null, ts = -1e9; for (const u of mins) { const d = dd(u); if (d > 3.8 || u.hp < 150) continue; const sc = (u.siege ? 3000 : u.ranged ? 1500 : 0) + u.hp - d * 10; if (sc > ts) { ts = sc; tg = u; } }
      if (tg) { const d = dd(tg) || 1; return cast(1, { dx: (tg.x - h.x) / d, dz: (tg.z - h.z) / d }); }
    }
  }
  return FAIL;
}
HERO_DEFS.beta.tree.clear = waveClearSkills;
HERO_DEFS.harin.tree.clear = waveClearSkills;
function botSense(h, foe, fd, hpP) {
  const B = h.bot, D = DIFF[G.diff], dir = teamDir(h.team), melee = !!h.def.melee;
  const has = !!foe && !foe.dead;
  let front = null;
  for (const u of G.units) { if (u.dead || u.type !== 'minion' || u.team !== h.team) continue; if (front === null || u.x * dir > front * dir) front = u.x; }
  const ot = G.towers[h.team][0];
  const stand = front !== null ? front - dir * (melee ? (h.level < 3 ? 2.0 : 0.8) : 2.6) : (ot.dead ? baseX(h.team) + dir * 14 : ot.x + dir * 3);
  let enemyMin = null, bms = 1e9, anyEnemyMin = null, mind = 1e9, enN = 0, alN = 0, enD = 0;
  for (const u of G.units) {
    if (u.dead || u.type !== 'minion') continue;
    const d = dist(h, u);
    if (d < 9) { if (u.team === h.team) alN++; else enN++; }
    if (u.team !== h.team && d < 7.5) enD++;   // 어그로 반경 안의 적 미니언 (영웅을 때리면 이들이 나를 노린다)
    if (u.team === h.team) continue;
    const sc = u.hp + d * 8; if (d - u.r * 0.6 <= h.range && sc < bms) { bms = sc; enemyMin = u; }
    if (d < mind) { mind = d; anyEnemyMin = u; }
  }
  if (G.t >= (B.hrT || 0)) { B.hrT = G.t + 1; B.hr = Math.random() < D.harass * 0.9 + 0.1; }   // 견제 의지: 매 프레임이 아니라 1초 단위로 갱신
  const S = { h, B, D, dir, foe, fd, hpP, melee, has, front, stand, enemyMin, anyEnemyMin, enN, alN, enD, tx: stand, tz: B.lane * 0.4, ran: null, abort: false, seen: {} };
  S.underTower = towerThreat(h.x, h.z, h.team, 0.5);
  S.LH = botLastHit(h);
  S.pushStance = hpP > 0.45 && (!has || fd > 20 || !!foe.recall);
  S.pushing = hpP > 0.5 && (!has || fd > 22);
  S.ready = melee ? !!h.def.ready(h) : true;
  // 근접 초반 교리: 진입 스킬이 없거나 레벨이 낮으면(<4) 사거리 긴 적에게 얻어맞기만 하므로 몸을 사리며 미니언 뒤에서 파밍한다
  S.idle = G.t - (B.actT || 0);   // 아무것도 안 하고(이동·공격 없이) 버틴 시간
  S.early = melee && (h.level < 3 || (h.level < 5 && !S.ready)) && S.idle < 5;   // 5초 이상 교착되면 몸사리기 해제 (라인 정지 방지)
  // 초반 체력 관리(sustain): 55% 이하로 떨어지면 70% 회복할 때까지 귀환 대신 웨이브 뒤/타워 쪽에서 버틴다 (히스테리시스)
  S.sustain = false;   // 유틸리티 계층(botUtility)이 botSense 끝에서 결정한다
  if (has) {
    S.fp = foe.hp / foe.maxhp;
    S.foeSafe = !towerThreat(foe.x, foe.z, h.team, 0.8) && !S.underTower;
    S.foeRanged = !foe.def.melee;
    S.inFoeRange = fd < foe.range + (S.early && !foe.def.melee ? 1.6 : 0.8);
    S.foeBeyondWave = front === null ? (G.t > 30) : (foe.x - front) * dir > 5.5;   // 적이 우리 웨이브 앞쪽 깊숙이 있음 → 쫓아가면 적 웨이브에 노출
    S.odds = engageOdds(h, foe);
    S.foeNearMin = 0; for (const u of G.units) if (!u.dead && u.type === 'minion' && u.team !== h.team && Math.hypot(u.x - foe.x, u.z - foe.z) < 7.5) S.foeNearMin++;
    S.foeReady = 0; for (let i = 0; i < 4; i++) if (foe.rank[i] > 0 && foe.cd[i] <= 0.5 && foe.mp >= skMana(foe, i)) S.foeReady++;   // 적의 사용 가능한 스킬 수 (상대 쿨타임 추적)
    if (B.pReady !== undefined && S.foeReady < B.pReady) B.foeCastT = G.t;                                                       // 적이 스킬을 방금 썼다 → 그 직후가 파고들 틈
    B.pReady = S.foeReady;
    S.foeWindow = G.t - (B.foeCastT || -99) < 2.5 && S.foeReady <= 1;
    // 치명 피해 예측: 적의 3초 평타 + 보유 스킬 폭딜 추정이 내 체력(보호막 포함)의 1/1.2 이상이면 사거리에 들기 전부터 간격을 벌린다
    S.burst = heroDps(foe, h) * 3 + S.foeReady * (45 + foe.level * 14);
    S.lethal = h.hp + h.shield <= S.burst * 1.2;
    // ---- 전투 블랙보드 (콤뱃 서브트리가 읽는다) ----
    // 접근/이탈 속도: 적과의 거리 변화율(+ = 다가옴), 틱 잡음을 줄이려고 지수 평활
    { const dtt = Math.max(1e-3, G.t - (B.pfdT === undefined ? G.t - 0.033 : B.pfdT)); let raw = B.pfd === undefined ? 0 : (B.pfd - fd) / dtt; raw = clamp(raw, -15, 15); B.cr = (B.cr || 0) * 0.8 + raw * 0.2; B.pfd = fd; B.pfdT = G.t; }
    S.closeRate = B.cr;
    S.foeFleeing = S.fp < 0.45 && B.cr < -1.2 && fd > 2.2 && (D.skillProb >= 0.7 || !!B.aggr);                       // 체력 낮은 적이 멀어지는 중 → 추격 후보
    S.foeCC = isRooted(foe) || foe.stunT > 0;
    // 내 즉발 폭딜 추정: 평타 2초 + 쓸 수 있는 스킬(레벨/랭크 기반 대략치) × 방어력 보정
    { const mult = 100 / (100 + Math.max(0, h.defKey === 'harin' ? foe.mr : foe.armor)); let sk = 0;   // 하린 스킬은 마법 피해
      for (let i = 0; i < 4; i++) if (h.rank[i] > 0 && h.cd[i] <= 0.4 && h.mp >= skMana(h, i)) sk += i === 3 ? 100 + 100 * h.rank[3] + h.ad * 0.8 : 40 + h.level * 12 + h.ad * 0.3;
      S.myBurst = heroDps(h, foe) * 2 + sk * mult; }
    S.killable = foe.hp + foe.shield <= S.myBurst * 0.9 && (D.skillProb >= 0.7 || !!B.aggr);   // 쉬움 난이도는 콤보 킬 판단을 공격성 롤이 켜진 때만 한다                           // 지금 콤보로 잡을 수 있다
    // 열세 판단: 적이 레벨/승산/스킬 준비에서 앞서면 무리한 교환 대신 안전하게 파밍한다
    { let my = 0; for (let i = 0; i < 4; i++) if (h.rank[i] > 0 && h.cd[i] <= 0.5 && h.mp >= skMana(h, i)) my++;
      S.disadv = h.level < 8 && !S.killable && (foe.level > h.level || S.odds < 0.8 || S.foeReady > my + 1); }
    // 후퇴 공간: 내 기지 쪽/측면 벽까지의 여유 → 카이팅 중 구석에 몰리는지 판단
    S.wallZ = HALF_W - Math.abs(h.z); S.backRoom = Math.abs(h.x - baseX(h.team)) - 6;
    S.cornered = S.wallZ < 2.2 || S.backRoom < 5;
    // 아군 타워 방어: 적 영웅이 우리 타워 사거리 안(= 타워가 같이 때려 준다)이면 근접도 과감히 붙을 수 있다
    S.foeAtOwnTower = false; for (const tw of G.towers[h.team]) if (!tw.dead && Math.hypot(foe.x - tw.x, foe.z - tw.z) < tw.range + 1.2) { S.foeAtOwnTower = true; break; }
  }
  // 주변 위협 평가: 지점 (x,z)에서 3초간 적 미니언·포탑에게 받을 예상 피해
  S.danger = (x, z) => {
    let dps = 0;
    for (const u of G.units) { if (u.dead || u.team === h.team || u.type !== 'minion') continue; const dd = Math.hypot(u.x - x, u.z - z), rr = u.range + 1.0, w = dd < rr ? 1 : dd < rr + 4 ? 0.4 : 0; if (w) dps += w * u.dmg * u.as * 100 / (100 + Math.max(0, h.armor)); }   // 곧 도착할 미니언(진행 중)도 위험에 반영
    if (towerThreat(x, z, h.team, 0.3)) dps += 110;
    return dps * 3;
  };
  S.hpAbs = h.hp + h.shield;
  S.dangerHere = S.danger(h.x, h.z);
  S.threatHere = threatAt(h.team, h.x, h.z) * 3;   // 위협 지도 기준 3초 예상 피해 (영웅 도달범위·타워 어그로·아군 엄호 반영)
  S.W = laneWaveEval(S);                                                     // 웨이브 상태 (라인 전략 계층이 읽는다)
  S.quick = laneQuickKill(S);                                                 // 거의 부서진 적 타워 (미니언 없이 달려가 마무리)
  S.finish = laneFinish(S);                                                  // 적 넥서스를 곧 부술 수 있다 (라인 관리 트리의 마무리 판단, 후퇴 억제)
  S.retaliate = G.t - (h.lastHeroHitT || -99) < 2.5;                      // 최근 적 영웅에게 맞았다
  S.minHeat = !S.retaliate && G.t - (h.lastMinHitT || -99) < 1.5;           // 미니언/포탑에게만 맞고 있다
  S.abort = !has || (S.underTower && hpP < 0.5) || S.dangerHere > S.hpAbs * 0.55;        // 위급하면 의지를 끊는다 (타워 밑 + 저체력)
  botUtility(S);
  S.cau = h.level < 9 && (S.sustain || !!S.disadv || hpP < 0.7);   // 신중 모드: 체력이 깎였거나 열세일 때만 라인 피해 회피 규칙을 켠다 (평소엔 공세 유지)
  return S;
}
/* ==================================================================
   유틸리티 모드 계층 (Utility AI picks the MODE, BT executes inside it — Dota 봇 API 의 Mode GetDesire 방식)
   매 틱 라인전 모드별 욕구 U[m] ∈ [0,1] 을 계산하고 히스테리시스 argmax 로 B.um 을 고른다. 선택된 모드가 기존 BT 의
   불리언 게이트(s.lowHp / s.sustain / canTrade / harassOK)를 대신하고, 실행은 여전히 BT(생존/라인/전투 서브트리)가 한다.
   즉시 반응(사망·루트 교전·회피·치명타 Evade)은 root 상단 노드가 가로채므로 이 계층을 거치지 않는다.
   디버그: B.dbg = { scores, mode, fav, danger, t }  (window.__aos.G.heroes[i].bot.dbg)
   곡선: lin(x,a,b)=clamp((x-a)/(b-a),0,1)   sig(x)=1/(1+e^-x)
     hpLow  = 1-lin(hp,.3,.9)        manaLow = 1-lin(mp,.1,.4)        danger = clamp(dangerHere/hpAbs,0,1)
     fav    = sig(1.6*(.7*Δlevel + 1.4*(odds-1) + .5*(내 준비 스킬 - 적 준비 스킬)))   (적 없음 .5)  → 상대 레벨/킷 대비 교환 유리도
     tripV  = lin(gold/tripGold,.8,1.6)  sinceR = lin(now-lastRecall,15,45)
     farm    = .5 + .1*(사거리 내 적 미니언) - .1*(1-fav)                              (기본 모드: CS/XP)
     trade   = (.4 확정킬) + 1.1*fav*lin(hp,.4,.8)*(1-1.6*danger)*(미니언 어그로 중 .7)*(.7+.3*D.harass)   (적 안전 위치일 때만)
     sustain = (1-retreat)*(lv<10)*(.85*hpLow + .15*manaLow*(1-lin(hp,.5,.9)) + .3*danger(hp<.7))   → hp≈55% 에서 farm 을 역전, ≈65% 에서 복귀
     retreat = max(1-lin(hp,r0,r1), 치명 위협, 마나 고갈)  r0,r1 = (.16+.04*tripV, .32+.06*tripV)*(D.retreat/.34)*(.7+.3*sinceR) + 눌림(적 12 이내 .04, 적이 더 건강하면 .1) + 적 부재/원거리 .1
               (귀환 골드가 있으면 문턱이 올라가고, 방금 귀환했으면 내려간다 → 40% 대 반복 귀환 방지)
     push    = .9*lin(적 영웅 부재 초,3,9)*lin(hp,.4,.7)      defend = .8*lin(hp,.35,.6) (웨이브 공세/구조물 공략 중)
   선택: argmax(U[m] + (m==현재 ? .15 : 0)), 최소 유지 1.5초 (retreat>.85 는 하드 인터럽트로 즉시 전환)
   매핑: retreat→s.lowHp(귀환/후퇴 서브트리) · sustain→s.sustain(웨이브 뒤 회복) · trade→(기록/경쟁용: canTrade/harassOK 는 기존 술어가 이미 승산·체력·어그로를 보므로 게이트하지 않는다 — 벤치에서 게이트는 근접 마법사 승률을 깎았다) · push/defend→라인 Strat
   ================================================================== */
const lin = (x, a, b) => clamp((x - a) / (b - a), 0, 1), sig = (x) => 1 / (1 + Math.exp(-x));
function botUtility(S) {
  const { h, B, D, hpP, has, foe } = S, mpP = h.mp / h.maxmp, early = h.level < 10;
  const hpLow = 1 - lin(hpP, 0.3, 0.9), manaLow = 1 - lin(mpP, 0.1, 0.4);
  const danger = clamp(S.dangerHere / Math.max(1, S.hpAbs), 0, 1);
  let myReady = 0; for (let i = 0; i < 4; i++) if (h.rank[i] > 0 && h.cd[i] <= 0.5 && h.mp >= skMana(h, i)) myReady++;
  const fav = has ? sig(1.6 * (0.7 * (h.level - foe.level) + 1.4 * (S.odds - 1) + 0.5 * (myReady - S.foeReady))) : 0.5;
  const foeDownT = enemyHeroDownT(h.team), tripG = (foeDownT > 0 || (has && foe.recall)) ? 600 : 360 * 2.4;
  const tripV = lin(h.gold / tripG, 0.8, 1.6), sinceR = lin(G.t - B.lastRecall, 15, 45);
  const U = {};
  U.farm = 0.5 + (S.enemyMin ? 0.1 : 0) - 0.1 * (1 - fav);
  U.trade = has && S.foeSafe ? (S.killable ? 0.4 : 0) + 1.1 * fav * lin(hpP, 0.4, 0.8) * (1 - 1.6 * danger) * (S.enD > 0 ? 0.7 : 1) * (0.7 + 0.3 * D.harass) : 0;
  const rs = D.retreat / 0.34, k = 0.7 + 0.3 * sinceR, press = (has && S.fd < 12 ? (S.fp > hpP + 0.15 ? 0.1 : 0.04) : 0) + (has && S.fd < 28 ? 0 : 0.1);   // 눌리는 중이거나, 적이 멀어 안전히 귀환 가능하면 문턱 상승 (적과 대치 중엔 귀환 대신 sustain)
  const r0 = (0.16 + 0.04 * tripV) * rs * k + press, r1 = (0.32 + 0.06 * tripV) * rs * k + press;
  const lethalNear = has && S.lethal && S.fd < foe.range + 6 ? 1 - lin(hpP, 0.3, 0.55) : 0;
  U.retreat = Math.max(1 - lin(hpP, r0, r1), lethalNear, h.mp < 25 ? 0.9 * (1 - lin(hpP, 0.3, 0.6)) : 0);
  U.sustain = early ? (1 - U.retreat) * (0.85 * hpLow + 0.15 * manaLow * (1 - lin(hpP, 0.5, 0.9)) + (hpP < 0.7 ? 0.3 * danger : 0)) : 0;
  U.push = 0.9 * lin(foeDownT, 3, 9) * lin(hpP, 0.4, 0.7);
  U.defend = (S.W.assault || laneSieged(h.team)) ? 0.8 * lin(hpP, 0.35, 0.6) : 0;
  const cur = B.um || 'farm';
  let best = cur, bs = -1;
  for (const m in U) { const v = U[m] + (m === cur ? 0.15 : 0); if (v > bs) { bs = v; best = m; } }
  if (best !== cur && G.t - (B.umT || 0) < 1.5 && !(U.retreat > 0.85)) best = cur;
  if (best !== cur) { B.um = best; B.umT = G.t; }
  B.um = B.um || 'farm';
  S.U = U; S.um = B.um;
  S.sustain = early && B.um === 'sustain';
  B.dbg = { scores: U, mode: B.um, fav, danger, t: G.t };
}
/* ==================================================================
   전투 행동 트리 (Combat BT)  -  이동 우선순위:  Kite > Evade > Strafe > Engage(Trade/Chase) > Fallback > LaneMove
   공격 우선순위:  Retaliate > Harass(견제) > LaneAttack
   읽는 블랙보드: has foe fd fp hpP hpAbs melee foeRanged foeSafe foeBeyondWave odds danger dangerHere underTower early ready
                  LH retaliate minHeat lethal foeReady foeWindow  +  closeRate foeFleeing foeCC myBurst killable wallZ backRoom cornered
   ================================================================== */
// ---- 공용 술어 ----
const kiteRadius = (s) => Math.min(4.2, s.h.range * 0.66);
const tooClose = (s) => s.has && !s.melee && !s.underTower && s.fd < kiteRadius(s);                      // 원거리: 적이 너무 붙음
const lethalThreat = (s) => s.has && s.lethal && s.fd < s.foe.range + 3.5 && !s.LH.kill && !(s.fp < 0.25 && !s.foeCC) && !(s.killable && s.odds > 1.3 && s.hpP > 0.6);   // 내가 먼저 잡을 수 있으면 도망 대신 맞교환
const foeHeroDanger = (s) => s.danger(s.foe.x, s.foe.z);
const trading = (s) => s.B.mode === 'engage';
/* 교전 가능 판단: 위치(안전/웨이브 앞쪽 아님) + 승산(odds/스킬 쿨 추적) + 체력. 확정 킬이면 승산 문턱을 낮춘다 */
const oddsOK = (s) => {
  const need = 0.9 + 0.12 * Math.max(0, s.foeReady - 1) - (s.foeReady === 0 ? 0.3 : 0) - (s.foeWindow ? 0.25 : 0) - (s.foeAtOwnTower ? 0.35 : 0);
  return s.odds > need || s.fp < 0.35 || (s.killable && s.odds > 0.55);
};
/* 어그로 판단: 적 미니언이 가까울 때 영웅을 때리면 그 미니언들이 약 2.2초간 나를 때린다. 확정 킬이거나 압도적 승산일 때만 감수한다 */
const drawOK = (s) => s.enD === 0 || !(s.disadv || s.hpP < 0.65) || s.killable || (s.odds > 1.6 && s.hpP > 0.7 && s.foeReady === 0);
const canTrade = (s) => s.has && s.foeSafe && drawOK(s) && !(s.disadv && !s.retaliate) && (!s.foeBeyondWave || (s.killable && s.hpP > 0.6))
  && foeHeroDanger(s) < s.hpAbs * (s.melee ? 0.25 : 0.35) * (s.h.level <= 4 ? 0.6 : 1)
  && (s.melee
    ? s.fd < (s.foeFleeing || s.killable ? 11 : 10) && s.hpP > (s.killable ? 0.4 : 0.55) && (!s.early || s.foeAtOwnTower || (s.ready && (s.retaliate || (s.hpP > 0.8 && s.fp < 0.6 && s.h.level >= 3)))) && (s.ready || s.fp < 0.5) && oddsOK(s)
    : s.fd < 15 && s.hpP > 0.5 && (s.fp < 0.55 || (s.B.aggr && s.hpP >= s.fp - 0.1) || (s.killable && s.hpP > 0.4)));
const keepTrade = (s) => s.has && s.foeSafe && (s.enD < 2 || s.killable || s.odds > 1.2) && !(s.foeBeyondWave && s.hpP < 0.8 && !s.killable) && s.fd < 16 && s.hpP > (s.killable ? 0.25 : s.foeAtOwnTower ? 0.28 : 0.35)
  && foeHeroDanger(s) < s.hpAbs * 0.45 && s.dangerHere < s.hpAbs * 0.45
  && (s.melee ? s.odds > 0.7 || s.killable || s.foeFleeing : s.fp < 0.6 || s.hpP >= s.fp - 0.25 || s.killable);
const mustFallBack = (s) => s.has && s.melee && s.foeRanged && s.inFoeRange && !s.underTower && !s.LH.kill && !s.killable && !(s.foeAtOwnTower && s.hpP > 0.4) && (s.hpP < 0.6 || !s.ready || s.early);
const keepFallBack = (s) => s.has && s.melee && s.foeRanged && (s.fd < s.foe.range + 2.2) && (s.hpP < 0.9 || !s.ready || s.early) && !s.killable && !(s.foeAtOwnTower && s.hpP > 0.4);
const strafeOK = (s) => s.has && !s.melee && !s.underTower && s.fd < s.h.range + 0.5 && s.fd > kiteRadius(s) && s.h.atkCd > 0 && s.danger(s.h.x, s.h.z) < s.hpAbs * 0.2;
// 사람 같은 반응 지연: 조건이 처음 참이 된 뒤 D.react*(lo~hi)초가 지나야 true (난이도가 낮을수록 굼뜸). Mode enter에서 사용
const reacted = (key, lo, hi) => (s) => { const B = s.B; s.seen[key] = 1; let d = B.dly[key]; if (!d) d = B.dly[key] = { at: G.t + s.D.react * rnd(lo, hi) }; return G.t >= d.at; };
const reactEvade = reacted('rEvade', 0.2, 0.7), reactTrade = reacted('rTrade', 0.15, 0.6);
// ---- 서브트리 ----
/* Kite: 원거리가 근접에게 붙잡히면 뒤로 빠진다. 벽/기지에 몰리면 후퇴 대신 중앙 쪽으로 비껴 빠져나온다 */
const Kite = Seq(Cond(tooClose), Act((s) => {
  const { h, foe, fd } = s; let ax = (h.x - foe.x) / fd, az = (h.z - foe.z) / fd;
  if (s.cornered) {   // 구석: 뒤로 더 물러나지 않고 중앙 쪽으로 옆으로 비껴 빠진다
    const px = -(foe.z - h.z) / fd, pz = (foe.x - h.x) / fd, sg = pz * -h.z >= 0 ? 1 : -1;
    ax = px * sg + ax * 0.3; az = pz * sg + az * 0.3;
  }
  else if (s.wallZ < 3.2 && az * h.z > 0) az = -Math.sign(h.z) * 0.4;                 // 벽 쪽으로 도망치지 않는다
  { let l = Math.hypot(ax, az) || 1, best = threatAt(h.team, h.x + ax / l * 5, h.z + az / l * 5) - 10, ba = 0;   // 위협 지도: 더 안전한 쪽으로 비껴 빠진다
    for (const a of [-0.7, 0.7]) { const c = Math.cos(a), sn = Math.sin(a), vx = ax * c - az * sn, vz = ax * sn + az * c, q = threatAt(h.team, h.x + vx / l * 5, clamp(h.z + vz / l * 5, -HALF_W + 1, HALF_W - 1)); if (q < best) { best = q; ba = a; } }
    if (ba) { const c = Math.cos(ba), sn = Math.sin(ba), vx = ax * c - az * sn; az = ax * sn + az * c; ax = vx; }
    l = Math.hypot(ax, az) || 1; s.tx = h.x + ax / l * 5; s.tz = h.z + az / l * 5; }
}));
/* Evade(Mode): 치명 피해 예측 → 사거리에 들어가기 전부터 간격을 벌린다 (체력 30% 도주가 아님). 반응 지연 적용 */
const Evade = Mode('evade', (s) => lethalThreat(s) && reactEvade(s), (s) => s.has && s.lethal && s.fd < s.foe.range + 5, 1.0, 0.6,
  (s) => { s.tx = s.h.x - s.dir * 4; s.tz = s.B.lane * 0.4; if (s.fd < s.foe.range + 1.5) s.esc = true; });
/* Strafe: 원거리가 평타 후딜 중 적 진행 방향과 수직으로 움직여 투사체·평타를 흘린다 */
const Strafe = Seq(Cond(strafeOK), Act((s) => {
  const B = s.B; if (G.t >= (B.strT || 0)) { B.strT = G.t + rnd(0.7, 1.4); B.strS = Math.random() < 0.5 ? 1 : -1; } if (Math.abs(s.h.z) > 6) B.strS = s.h.z > 0 ? -1 : 1;
  const px = -(s.foe.z - s.h.z) / s.fd, pz = (s.foe.x - s.h.x) / s.fd; s.tx = s.h.x + px * B.strS * 3; s.tz = s.h.z + pz * B.strS * 3;
}));
/* Engage(Mode) = Trade / All-in / Chase: canTrade 이면 붙는다. 확정 킬(killable)·도망가는 저체력 적은 승산이 낮아도 끝까지 추격 */
const Engage = Mode('engage', (s) => canTrade(s) && (s.killable || s.foeFleeing || s.retaliate || s.D.react < 0.3 ? true : reactTrade(s)), keepTrade, 1.8, 1.2, (s) => {
  const k = s.h.range * 0.85, f = s.foe; s.tx = f.x + (s.h.x - f.x) / s.fd * k; s.tz = f.z + (s.h.z - f.z) / s.fd * k;
  if (s.foeFleeing && s.killable) { s.tx = f.x + (f.vx || 0) * 0.35; s.tz = f.z + (f.vz || 0) * 0.35; }     // 도망 방향 앞을 겨냥해 따라잡는다
});
/* Fallback(Mode): 근접이 원거리에게 사거리 안에서 계속 맞는 상황 → 사거리 밖으로 완전히 빠져서 회복/재진입 대기 */
const Fallback = Mode('fallback', mustFallBack, keepFallBack, 1.5, 0.8, (s) => { s.tx = s.h.x - s.dir * 4; s.tz = s.B.lane * 0.4; });
const botCombatMove = Sel(Kite, Evade, Strafe, Engage, Fallback);
/* 이동 트리: 전투 이동 → 없으면 라인 관리 */
const botMoveTree = Sel(
  botCombatMove,
  Act((s) => { LaneMove(s); }),   // LANE-WIRE
);
/* 공격 서브트리 술어 */
const canHitFoe = (s) => s.has && s.fd - s.foe.r * 0.6 <= s.h.range && !towerThreat(s.h.x, s.h.z, s.h.team, 0.3);
const harassRetaliate = (s) => s.retaliate && (s.enD === 0 || s.odds > 0.9 || s.killable);                                                          // 영웅에게 맞으면 반격이 최우선
const harassOK = (s) => !s.early && !s.minHeat && drawOK(s) && !(s.sustain && !s.killable && s.enD > 0) && s.dangerHere < s.hpAbs * (s.melee ? 0.35 : 0.15)       // 미니언에게 맞는 중엔 영웅 견제로 어그로를 더 끌지 않는다
  && (s.fp < s.hpP + 0.25 || s.B.hr || trading(s) || s.killable)
  && !(s.LH.kill && s.fp > 0.3 && !(s.foe.atkCd > 0.3 || dist(s.foe, s.LH.kill) < s.foe.range + 1));   // 적이 막타를 먹으러 접근하면 미니언 대신 적을 견제
const AttackFoe = Act((s) => { s.h.in.atk = true; s.h.in.prefer = s.foe; });
/* 공격 대상 트리 */
const botAttackTree = Sel(
  // 적 영웅 반격(Retaliate) / 견제(Harass)
  Seq(Cond(canHitFoe), Sel(Seq(Cond(harassRetaliate), AttackFoe), Seq(Cond(harassOK), AttackFoe))),
  // 미니언/구조물 공격 (막타/웨이브 정리/타워 철거)  // LANE-WIRE
  (s) => LaneAttack(s),
  // 교착 방지: 막타 대기 등으로 3초 넘게 아무 공격도 못 했고 위험이 낮으면 사거리 안 적 미니언을 그냥 친다
  Seq(Cond((s) => s.idle > 3 && s.enemyMin && s.dangerHere < s.hpAbs * 0.3), Act((s) => { s.h.in.atk = true; s.h.in.prefer = s.enemyMin; })),
);
/* ======================================================================
   라인 관리 행동 트리 (Lane Management BT)  -  LaneMove / TowerSafety / LaneAttack
   블랙보드 필드 (R = 읽기, W = 쓰기)
     LaneMove    R: h foe fd has melee dir front stand hpP hpAbs LH anyEnemyMin enN alN pushStance pushing underTower
                    dangerHere minHeat early ready foeRanged B        W: tx tz, laneGo(푸시/방어 중), pushT(적 영웅 복귀까지 초), nexusOpen(적 타워 전멸), defending/sieged(방어), B.backT
     TowerSafety R: h dir pushing underTower tx tz laneGo                          W: tx tz
     LaneAttack  R: h melee pushing pushT pushStance LH enemyMin                  W: h.in.atk h.in.prefer, st(공격할 구조물)
     라인 전략 계층(Strat)  R: W(웨이브 상태, laneWaveEval 참고) pushT finish quick nexusOpen hpP has foe tripWant(생존 쪽)   W: lstrat(이번 틱 전략), B.lm/B.lmT(전략 슬롯), tx tz laneGo
     트리:  Sel( Siege/Finish > Defend(laneDefend: 공략당하는 구조물) > Intercept(밀려오는 웨이브 선제 요격) > Convert(적 영웅 부재 창에서 웨이브 밀기·타워 철거)
              > Crash(귀환 전 웨이브를 적 타워에 박기) > Ride(웨이브와 동행 전진) > Push(기존 푸시 창) > Par(Freeze, Farm) )  →  Par(Backoff, Hold, FreezeClamp)
     생존 연동(survPrep): Convert/Intercept 중이거나 적 웨이브가 타워에 붙었으면 상점 귀환 금지, 웨이브가 박혔거나(crashed) 안전할 때만 귀환
   ====================================================================== */
const laneEnemyStruct = (team) => G.units.find((q) => q.structure && q.team !== team && !q.dead && !q.protected);   // 지금 부술 수 있는 가장 가까운 적 구조물
/* 적 영웅(들)이 전선에 돌아오기까지 남은 시간(초). 살아있는 적이 있으면 0. 부활 + 기지에서 라인까지 이동 시간 포함 */
function enemyHeroDownT(team) {
  let t = 1e9;
  for (const e of G.heroes) { if (e.team === team) continue; if (!e.dead) return 0; t = Math.min(t, Math.max(0, e.respawn) + 7); }
  return t === 1e9 ? 0 : t;
}
/* 마무리 판단: 적 타워가 모두 무너졌고 넥서스를 부수는 데 걸리는 시간(이동+공격)이 내가 버틸 시간보다 짧으면 후퇴하지 않고 끝낸다 */
function laneFinish(s) {
  const h = s.h, n = G.nexus[1 - h.team];
  if (n.dead || n.protected || !G.towers[1 - h.team].every((t) => t.dead)) return false;
  const dps = heroDps(h, n) + allyMinionsNear(h.team, n, n.range + 2) * 12 + 1;
  const ttk = Math.max(0, dist(h, n) - n.r - h.range) / (h.baseMs || 6) + n.hp / dps;
  const foeDps = s.has ? heroDps(s.foe, h) * 1.4 : 0, surv = s.hpAbs / (foeDps + s.dangerHere / 3 + 1);
  return ttk < Math.max(30, enemyHeroDownT(h.team) * 0.9) && ttk < surv * 0.85 && ttk < s.W.tLose * 0.8;     // 적 영웅 부재 시간이 길면 그 동안은 더 오래 매달린다
}
/* 거의 부서진 적 타워: 몇 초 안에 부술 수 있고 그 시간 동안 버틸 수 있으면 미니언 없이도 달려들어 끝낸다 (타워가 웨이브를 계속 갉아먹는 교착 방지) */
function laneQuickKill(s) {
  const h = s.h, down = enemyHeroDownT(h.team), tmax = down > 0 ? clamp(down * 0.85, 7, 30) : 7;   // 적 영웅이 죽어 있으면 그 시간만큼 매달려 타워를 끝낸다 (전환 계획)
  for (const q of G.towers[1 - h.team]) {
    if (q.dead || q.protected || (q.hp > q.maxhp * 0.4 && down <= 0)) continue;
    const dps = heroDps(h, q) + allyMinionsNear(h.team, q, q.range + 1) * 8 + 1;
    const ttk = Math.max(0, dist(h, q) - q.r - h.range) / (h.baseMs || 6) + q.hp / dps;
    const incoming = 100 + (s.has && dist(s.foe, q) < q.range + 8 ? heroDps(s.foe, h) * 1.4 : 0);
    if (ttk < tmax && s.hpAbs > ttk * incoming * 1.5 + 200) return q;
  }
  return null;
}
/* ---- 웨이브 상태 평가 (라인 전략 계층의 입력) ----
   좌표는 모두 '팀 상대 x' (rx = x*dir):  자기 넥서스 -56 … 적 넥서스 +56, 자기 타워 -21/-39, 적 타워 +21/+39.
   S.W = { aN eN        : 아군/적 미니언 수          aHp eHp : 체력 가중 규모(시즈=2.5, 체력비율 반영)   adv = aHp-eHp
           aFront eFront: 가장 전진한 아군 rx / 가장 전진한(= rx 최소) 적 rx (없으면 null)    clash: 웨이브 충돌 지점 rx
           oTw eTw      : 가장 바깥의 살아 있는 아군/적 구조물(타워 → 넥서스)   oRx eRx : 그 rx
           eNear aNear  : 우리 타워 앞(rx < oRx+9, 타워 사거리 부근)의 적/아군 미니언 수 (= 타워를 압박하는 웨이브)   eNear14 aNear14: 같은 값, 경계 rx < oRx+14 (접근 중)
           aAtE eAtE    : 적 타워 근처(rx > eRx-9)의 아군 미니언 수 / 우리 타워 사거리 안의 적 미니언 수
           eAssault aAssault: 공세 구역(우리 첫 구조물 앞 26/넥서스면 40) 안 적/아군 규모  eDps: 그 적들의 구조물 DPS  eta: 적 선두 도착까지  tLose: 우리 구조물 전멸까지(대략)
           assault: 마지막 방어선(넥서스)에 적 공세가 압도적   heroTravel: 영웅이 방어선까지 돌아가는 시간
           foeRx        : 적 영웅 rx (없으면 null)   crashed: 아군 웨이브가 적 타워에 박혔다(≥3)  dEnemyTower: clash 에서 적 타워까지 거리 } */
function laneWaveEval(s) {
  const h = s.h, dir = s.dir, t = h.team;
  const oTw = G.towers[t].find((q) => !q.dead) || G.nexus[t], eTw = G.towers[1 - t].find((q) => !q.dead) || G.nexus[1 - t];
  const W = { aN: 0, eN: 0, aHp: 0, eHp: 0, aFront: null, eFront: null, eNear: 0, aNear: 0, eNear14: 0, aNear14: 0, aAtE: 0, eAtE: 0, oTw, eTw, oRx: oTw.x * dir, eRx: eTw.x * dir, foeRx: s.has ? s.foe.x * dir : null, eAssault: 0, aAssault: 0, eDps: 0 };
  W.zone = W.oRx + (oTw.type === 'nexus' ? 40 : 26);   // 우리 방어선 앞쪽 '공세 구역' (rx < zone 인 미니언이 곧 우리 구조물을 때린다)
  for (const u of G.units) {
    if (u.dead || u.type !== 'minion') continue;
    const rx = u.x * dir, v = (u.siege ? 2.5 : 1) * u.hp / u.maxhp;
    if (u.team === t) { W.aN++; W.aHp += v; if (W.aFront === null || rx > W.aFront) W.aFront = rx; if (rx < W.zone) W.aAssault += v; if (rx < W.oRx + 9) W.aNear++; if (rx < W.oRx + 14) W.aNear14++; if (rx > W.eRx - 9) W.aAtE++; }
    else { W.eN++; W.eHp += v; if (W.eFront === null || rx < W.eFront) W.eFront = rx; if (rx < W.zone) { W.eAssault += v; W.eDps += u.dmg * u.as * (u.siege ? 2.4 : 1) * 100 / (100 + oTw.armor); } if (rx < W.oRx + 9) W.eNear++; if (rx < W.oRx + 14) W.eNear14++; if (Math.hypot(u.x - oTw.x, u.z - oTw.z) < oTw.range + 1) W.eAtE++; }
  }
  W.adv = W.aHp - W.eHp;
  const chain = [...G.towers[t], G.nexus[t]].reduce((a, q) => a + (q.dead ? 0 : q.hp), 0);
  W.eta = W.eFront === null ? 99 : Math.max(0, W.eFront - W.oRx) / 3.1;                       // 적 선두가 우리 방어선에 닿기까지(초)
  W.tLose = W.eFront === null ? 999 : W.eta + chain / Math.max(5, W.eDps * 0.7);              // 적 공세가 우리 구조물을 모두 부수는 데 걸리는 대략 시간
  W.assault = oTw.type === 'nexus' && W.eAssault - W.aAssault >= 3;                     // 적 웨이브가 압도적으로 밀려온다 (선제 방어 필요)
  W.heroTravel = Math.max(0, h.x * dir - W.oRx) / (h.baseMs || 6);                           // 영웅이 방어선까지 돌아가는 시간
  W.clash = W.aFront !== null && W.eFront !== null ? (W.aFront + W.eFront) / 2 : (W.aFront !== null ? W.aFront : W.eFront !== null ? W.eFront : 0);
  W.dEnemyTower = W.eRx - W.clash; W.crashed = W.aAtE >= 3;
  return W;
}
/* Strat: Mode 와 같은 히스테리시스 노드(최소 유지시간/쿨다운)이지만 전투 Mode(B.mode)와 별개 슬롯(B.lm)을 쓴다.
   전투/생존 노드가 이동을 가져가도 라인 전략은 유지되어 교전 후 곧바로 복귀한다. act 가 FAIL 이면 실행되지 않은 것으로 본다. */
const Strat = (name, enter, keep, minT, cool, act) => (s) => {
  const B = s.B, key = 'L' + name;
  if (B.lm === name) {
    if (((G.t - B.lmT < minT && !s.abort) || keep(s)) && act(s) !== FAIL) { s.lstrat = name; return RUN; }
    B.lm = null; B.cd[key] = G.t + cool; return FAIL;
  }
  if ((B.cd[key] || 0) <= G.t && enter(s) && act(s) !== FAIL) { B.lm = name; B.lmT = G.t; s.lstrat = name; return RUN; }
  return FAIL;
};
/* ---- LaneMove 하위 트리 ---- */
// (a) 푸시: 적 영웅이 죽었거나(리스폰 대기) 귀환 중/멀리 있을 때, 아군 웨이브와 함께 적 구조물까지 전진한다
const laneNexusOpen = (team) => G.towers[1 - team].every((t) => t.dead) && !G.nexus[1 - team].dead;   // 적 타워가 모두 파괴 → 넥서스 직행 가능 (넥서스는 공격하지 않는다)
const laneIsPushWindow = (s) => s.pushing || s.pushT > 0 || (s.has && s.foe.recall && s.hpP > 0.5) || (s.nexusOpen && s.hpP > 0.4) || s.finish || s.quick || (s.siege && s.hpP > 0.55);
/* 공성(siege) 판단: 적 타워가 모두 무너졌거나, 킬/레벨 우위이거나, 적 영웅이 오래 죽어 있으면 기지 공략에 전념한다. 아군 구조물이 위태로우면(방어 우선) 하지 않는다 */
function laneSiegeEval(s) {
  const h = s.h, foe = s.foe, ownLow = G.towers[h.team].filter((t) => t.dead).length >= 2 || G.nexus[h.team].hp < G.nexus[h.team].maxhp * 0.7;
  const lead = foe ? (h.kills - h.deaths) - (foe.kills - foe.deaths) + (h.level - foe.level) * 0.7 : 0;
  return s.nexusOpen || (!ownLow && (lead >= 2 || s.pushT > 6));
}
/* 전진 동작(공용 리프): 타워/넥서스 철거 위치 → 앞을 막는 적 미니언 정리 → 웨이브 맨 앞 추종 */
const laneAdvance = Run((s) => {
  const { h, dir } = s, st = laneEnemyStruct(h.team);
  s.laneGo = true;
  if (s.quick) { s.tx = s.quick.x - dir * (h.range - 0.8); s.tz = s.quick.z; return OK; }
  // 타워가 다 무너졌으면 주변 적 미니언만 정리하고 넥서스로 직행 (웨이브 교착에서 벗어나는 핵심)
  if (s.nexusOpen && st && (!s.anyEnemyMin || dist(h, s.anyEnemyMin) > 5 || s.hpP > 0.6 || s.finish)) { s.tx = st.x - dir * (h.range - 0.8); s.tz = st.z; return OK; }
  // 구조물이 아군 미니언 사거리 안에 있으면: 타워 앞에 서서 철거 (미니언이 탱킹)
  if (st && allyMinionsNear(h.team, st, st.range + 2) >= 1) { s.tx = st.x - dir * (h.range - 0.8); s.tz = st.z; return OK; }
  // 적 미니언이 앞을 막고 있으면: 가장 가까운 적 미니언을 정리하며 전진 (막타는 LaneAttack가 처리)
  const f = s.LH.kill || s.LH.soon || s.anyEnemyMin;
  if (f) { const dd = dist(h, f) || 1, k = Math.max(0.6, h.range - 0.9); s.tx = f.x + (h.x - f.x) / dd * k; s.tz = f.z + (h.z - f.z) / dd * k; return OK; }
  // 적 미니언이 없으면: 웨이브 맨 앞을 따라 전진 (미니언 없이 홀로 가지 않는다)
  if (s.front !== null) { s.tx = s.front + dir * 1.0; s.tz = s.B.lane * 0.4; return OK; }
  s.laneGo = false; return FAIL;
});
const lanePush = Seq(Cond((s) => laneIsPushWindow(s) && s.hpP > 0.4), laneAdvance);
// (a2) 방어: 아군 구조물(특히 넥서스)을 적 미니언이 공략 중이면 뒤로 빠지지 않고 가까운 적 미니언부터 정리한다
function laneSieged(team) {
  let best = null, bn = 0;
  for (const q of [...G.towers[team], G.nexus[team]]) {
    if (q.dead) continue;
    let n = 0; for (const u of G.units) if (!u.dead && u.type === 'minion' && u.team !== team && Math.hypot(u.x - q.x, u.z - q.z) < q.range + 2) n++;
    if (n > bn) { bn = n; best = q; }
  }
  return best;
}
const laneDefend = Seq(
  Cond((s) => { if (s.hpP < 0.45 || (s.nexusOpen && s.pushT > 12) || s.finish || s.quick) return false; const q = laneSieged(s.h.team); if (!q) return false; s.sieged = q; return q.type === 'nexus' || (q.hp < q.maxhp * 0.6 && allyMinionsNear(s.h.team, q, q.range + 2) < 2); }),
  Run((s) => {
    const { h, sieged: q } = s; let f = null, bd = 1e9;
    for (const u of G.units) { if (u.dead || u.type !== 'minion' || u.team === h.team) continue; const d = Math.hypot(u.x - q.x, u.z - q.z); if (d < q.range + 3 && d < bd) { bd = d; f = u; } }
    if (!f) return FAIL;
    s.defending = true; s.laneGo = true;
    const dd = dist(h, f) || 1, k = Math.max(0.6, h.range - 0.9); s.tx = f.x + (h.x - f.x) / dd * k; s.tz = f.z + (h.z - f.z) / dd * k; return OK;
  }));
// (b) 막타/파밍 위치: 사거리까지만 접근, 사거리 안이면 제자리
const laneFarmPos = Act((s) => {
  const { h, foe, LH } = s;
  const focus = LH.kill || LH.soon || ((s.pushStance || s.melee) ? s.anyEnemyMin : null);
  if (!focus || s.underTower || (s.has && s.fd < 6 && !s.melee && s.hpP < 0.5)) return;
  const dd = dist(h, focus) || 1;
  // 아군 미니언 없이(또는 위험이 큰 곳으로) 적 웨이브 안에 혼자 들어가 맞지 않는다. 막타 직전 목표만 예외
  if (s.cau && !LH.kill && dd - focus.r * 0.6 > h.range - 0.6 && (allyMinionsNear(h.team, focus, 6) === 0 || s.danger(focus.x - (focus.x - h.x) / dd * (h.range - 0.9), focus.z - (focus.z - h.z) / dd * (h.range - 0.9)) > s.hpAbs * (s.early ? 0.12 : 0.2))) return;
  // 위협 지도: 목표를 칠 수 있는 칸(사거리 안) 중 위협이 가장 낮은 칸에 선다. 현 위치보다 확실히 안전할 때만 옮긴다
  const spot = (maxR) => {
    const T = h.team, cur = threatAt(T, h.x, h.z); if (cur < 12 || !s.cau) return null;
    let bx = 0, bz = 0, bc = cur - 6;
    for (let ix = -3; ix <= 3; ix++) for (let jz = -1; jz <= 1; jz++) {
      const x = h.x + ix, z = clamp(h.z + jz * 2.2, -HALF_W + 1, HALF_W - 1); if (Math.hypot(x - focus.x, z - focus.z) - focus.r * 0.6 > maxR) continue;
      const c = threatAt(T, x, z) + Math.hypot(ix, jz * 2.2) * 1.5; if (c < bc) { bc = c; bx = x; bz = z; }
    }
    return bc < cur - 6 ? { x: bx, z: bz } : null;
  };
  if (dd - focus.r * 0.6 <= h.range - 0.6) { const sp = spot(h.range - 0.6); if (sp) { s.tx = sp.x; s.tz = sp.z; } else { s.tx = h.x; s.tz = h.z; } return; }          // 이미 사거리 안: 제자리 (들락날락 방지)
  const k = Math.max(0.6, h.range - 0.9); let px = focus.x + (h.x - focus.x) / dd * k, pz = focus.z + (h.z - focus.z) / dd * k;
  { const T = h.team, base = threatAt(T, px, pz); if (base >= 12) for (const a of [-0.5, 0.5, -1, 1]) { const c = Math.cos(a), sn = Math.sin(a), ux = (h.x - focus.x) / dd, uz = (h.z - focus.z) / dd, qx = focus.x + (ux * c - uz * sn) * k, qz = clamp(focus.z + (ux * sn + uz * c) * k, -HALF_W + 1, HALF_W - 1); if (threatAt(T, qx, qz) < base - 8) { px = qx; pz = qz; break; } } }
  // 근접 영웅이 사거리 긴 적의 견제 범위 안으로 미니언을 따라 들어가지 않는다 (체력/진입기 충분할 때만 예외)
  const poked = s.has && s.melee && s.foeRanged && Math.hypot(px - foe.x, pz - foe.z) < foe.range + (s.early ? 1.6 : 0.8);
  if (!(poked && (s.early || !(s.hpP > 0.85 && s.ready)))) { s.tx = px; s.tz = pz; }
});
// (c) 후퇴: 미니언에게 맞는 중이거나 수적으로 밀리면 뒤로 빠진다. 일단 물러나면 0.8초 유지(전선 앞뒤 들락날락 방지)
const laneBackoff = Act((s) => {
  const { h, B } = s;
  const hot = s.minHeat && s.dangerHere > s.hpAbs * (s.cau ? (s.melee ? 0.3 : 0.12) : (s.melee ? 0.5 : 0.2)) && B.mode !== 'engage' && !s.underTower;
  const out = s.enN >= s.alN + 2 && !s.pushStance && !s.underTower;
  if (hot || out) B.backT = G.t + 0.8;
  if (G.t < (B.backT || 0) && !s.laneGo && !s.underTower) { s.tx = h.x - s.dir * (out ? 5 : 4); s.tz = B.lane * 0.4; }
});
// (c2) 체력 관리(sustain): 초반 55% 이하 → 귀환하지 않고 아군 웨이브 뒤에서 미니언 사거리 밖으로 물러나 회복. 막타는 제자리에서 계속 먹는다
const laneSustain = Act((s) => {
  if (!s.sustain || s.pushT > 0 || s.finish || s.quick || s.defending || s.lstrat === 'siege' || s.lstrat === 'convert' || s.B.mode === 'engage') return;
  if (s.front !== null) { const lim = s.front - s.dir * (s.melee ? 1.5 : 3); if ((s.tx - lim) * s.dir > 0) s.tx = lim; }
  if (s.enD > 0 && !s.LH.kill) { const bx = s.h.x - s.dir * 3; if ((s.tx - bx) * s.dir > 0) s.tx = bx; }
  if (threatAt(s.h.team, s.tx, s.tz) > 12 && !s.LH.kill) { const p = safestPoint(s.h.team, s.h, s.tx, s.tz, 4, baseX(s.h.team)); s.tx = p.x; s.tz = p.z; }   // 회복 중엔 위협이 가장 낮은 칸에서 버틴다
});
// (c3) 전선 제한: 초반 라인전엔 아군 웨이브 선두보다 크게 앞서 서 있지 않는다 (앞에서 적 미니언·타워에게 맞는 피해의 주원인). 막타/웨이브 밀기 창은 예외
const laneFrontClamp = Act((s) => {
  if (!s.cau || s.front === null || s.laneGo || s.pushT > 0 || s.finish || s.quick || s.LH.kill) return;
  const lim = s.front + s.dir * (s.melee ? 1.3 : -0.3); if ((s.tx - lim) * s.dir > 0) s.tx = lim;
});
// (d) 웨이브 홀드: 적 영웅이 살아 있고 근접이 불리(초반/저체력)하면 아군 웨이브 앞으로 나서지 않는다
const laneHold = Act((s) => {
  if (!s.has || !s.melee || !s.foeRanged || s.laneGo || !(s.early || s.hpP < 0.6)) return;
  if (s.front !== null && (s.tx - s.front) * s.dir > -0.2) s.tx = s.front - s.dir * 0.8;
});
/* ---- 라인 전략 계층 (Lane Strategy): 웨이브 상태 S.W + 적 영웅 부재 타이머(pushT)로 거시 모드를 고른다 ----
   Sel( Siege/Finish > Defend(구조물 공략 중) > Intercept(밀고 오는 웨이브 선제 정리) > Convert(킬/부재 창 전환) > Push > Freeze+Farm )
   B.lm = 현재 전략 모드(Strat 슬롯)  s.lstrat = 이번 틱 실행된 전략 이름 */
const laneBehind = (s) => (s.W.adv <= -2.5 && s.W.clash < 6) || (s.has && s.foe.level >= s.h.level + 2);
const stratSiege = Seq(Cond((s) => s.finish || (s.quick && !s.W.assault) || (s.nexusOpen && s.hpP > 0.4 && !s.W.assault)), laneAdvance, Act((s) => { s.lstrat = 'siege'; }));
// Intercept: 적 웨이브가 우리 타워 쪽으로 밀고 올 때(아군보다 많음) 도착 전에 타워 아래에서 맞아 정리한다. 이미 사거리 안이면 가장 가까운 적부터.
const stratIntercept = Strat('intercept',
  (s) => !s.finish && !s.quick && s.hpP >= 0.5 && !(s.nexusOpen && s.pushT > 12)
    && ((s.W.eNear >= 3 && s.W.eNear >= s.W.aNear + 2) || (s.W.eNear14 >= 4 && s.W.aNear14 <= 1) || (s.W.assault && s.W.heroTravel + 4 >= s.W.eta)),
  (s) => !s.finish && !s.quick && s.hpP > 0.4 && ((s.W.eNear14 >= 2 && s.W.aNear14 < s.W.eNear14 + 3) || (s.W.assault && s.W.heroTravel + 4 >= s.W.eta)),
  1.5, 1.0,
  (s) => {
    const { h, dir, W } = s, q = W.oTw; let f = null, bd = 1e9;
    for (const u of G.units) { if (u.dead || u.type !== 'minion' || u.team === h.team) continue; const d = Math.hypot(u.x - q.x, u.z - q.z); if (d < bd) { bd = d; f = u; } }
    if (!f) return FAIL;
    s.laneGo = true; s.defending = true;
    if (bd < q.range + 4) { const dd = dist(h, f) || 1, k = Math.max(0.6, h.range - 0.9); s.tx = f.x + (h.x - f.x) / dd * k; s.tz = f.z + (h.z - f.z) / dd * k; }
    else { s.tx = q.x + dir * 3.0; s.tz = s.B.lane * 0.4; }     // 도착 전: 타워 사거리 안쪽에서 대기
    return OK;
  });
// Convert: 적 영웅이 죽었거나 부재(부활 타이머 pushT)인 동안 웨이브를 밀어 타워를 철거한다. 타이머가 끝날 때까지 유지하고 그 사이 귀환하지 않는다(생존 쪽 trip 차단)
const stratConvert = Strat('convert',
  (s) => s.pushT >= 4 && s.hpP > 0.45,
  (s) => s.pushT > 0 && s.hpP > 0.3,
  2.0, 0.5,
  (s) => laneAdvance(s));
// Ride: 웨이브 규모가 열세가 아니고 체력이 충분하면 웨이브와 함께 전진해 타워를 친다 (센터에서 멍하니 파밍하지 않는다)
const stratRide = Strat('ride',
  (s) => s.hpP > 0.6 && s.W.aN >= 3 && s.W.adv >= (s.cau ? 2 : -0.5) && !laneBehind(s) && !s.sustain,   // 초반엔 웨이브가 확실히 앞설 때만 (타워·미니언 어그로를 홀로 떠안지 않는다)
  (s) => s.hpP > 0.45 && s.W.aN >= 2 && s.W.adv >= -2.5 && !laneBehind(s),
  3.0, 1.0, (s) => {
    const r = laneAdvance(s);
    // 적 영웅이 살아 있는 동안엔 아군 웨이브 선두보다 3 이상 앞서 나가지 않는다 (미니언 없이 홀로 전진/추격 금지)
    if (r !== FAIL && s.front !== null && s.has && s.pushT <= 0 && !s.nexusOpen && !s.quick && (s.tx - s.front) * s.dir > 3) s.tx = s.front + s.dir * (s.cau ? 1.5 : 3);
    return r;
  });
// Crash: 귀환(상점)할 골드가 모였는데 아직 웨이브가 적 타워에 박히지 않았다면, 웨이브를 타워까지 밀어 넣은 뒤(crashed) 귀환한다 (survPrep 의 recallGood)
const stratCrash = Strat('crash',
  (s) => s.tripWant && !s.W.crashed && s.W.aN >= 3 && s.hpP > 0.6 && !laneBehind(s),
  (s) => s.tripWant && !s.W.crashed && s.W.aN >= 2 && s.hpP > 0.5,
  3.0, 5.0, (s) => laneAdvance(s));
const stratPush = Seq(lanePush, Act((s) => { s.lstrat = 'push'; }));
// Freeze: 웨이브/영웅 열세일 때 웨이브 앞으로 나서지 않고 우리 타워 쪽에서 파밍 (laneFarmClamp 가 목표 위치를 제한)
const stratFreeze = Strat('freeze', (s) => s.pushT <= 0 && laneBehind(s), (s) => s.pushT <= 0 && (s.W.adv <= -1 || laneBehind(s)), 4.0, 2.0, () => OK);
const laneFreezeClamp = Act((s) => {
  if (s.B.lm !== 'freeze' || s.laneGo) return;
  const lim = (s.W.oRx + 7) * s.dir; if (s.tx * s.dir > lim * s.dir) s.tx = lim;
});
const LaneMove = Seq(
  Act((s) => { s.laneGo = false; s.defending = false; s.lstrat = null; s.pushT = enemyHeroDownT(s.h.team); s.nexusOpen = laneNexusOpen(s.h.team); s.siege = laneSiegeEval(s); }),
  Sel(stratSiege, laneDefend, stratIntercept, stratConvert, stratCrash, stratRide, stratPush, Par(stratFreeze, laneFarmPos)),
  Par(laneBackoff, laneSustain, laneFrontClamp, laneHold, laneFreezeClamp),
);
/* ---- TowerSafety: 타워 접근 제한 (tx,tz 후처리 필터). 아군 미니언 없이 적 타워 사거리에 들어가지 않는다 ---- */
const TowerSafety = Act((s) => {
  const { h, dir } = s, go = s.laneGo || s.pushing, need = go ? 1 : 2, th = towerThreat(s.tx, s.tz, h.team, 0.4);
  if (th && th !== s.quick && allyMinionsNear(h.team, th, th.range + 1) < need) s.tx = th.x - dir * (th.range + 1.2);
  if (s.underTower && s.underTower !== s.quick && allyMinionsNear(h.team, s.underTower, s.underTower.range + 1) < need) s.tx = h.x - dir * 4;
});
/* ---- LaneAttack: 미니언/구조물 공격 대상 선택 (영웅 대상은 다른 브랜치) ---- */
const laneLastHit = Seq(Cond((s) => s.LH.kill), Act((s) => { s.h.in.atk = true; s.h.in.prefer = s.LH.kill; }));
const laneWaveClear = Seq(Cond((s) => s.enemyMin && (s.pushStance || s.melee || allyMinionsNear(s.h.team, s.enemyMin, 9) === 0)),
  Act((s) => { s.h.in.atk = true; s.h.in.prefer = s.enemyMin; }));
const laneTowerDemo = Seq(Cond((s) => { const h = s.h, need = s.pushing || s.pushT > 0 ? 1 : 2; s.st = G.units.find((q) => q.structure && q.team !== h.team && !q.dead && !q.protected && dist(h, q) - q.r * 0.6 <= h.range);
    return s.st && (s.st.type === 'nexus' || s.st === s.quick || allyMinionsNear(h.team, s.st, s.st.range + 1) >= need); }),
  Act((s) => { s.h.in.atk = true; s.h.in.prefer = s.st; }));
const laneNexusHit = Seq(Cond((s) => { const n = G.nexus[1 - s.h.team]; s.st = n; return !n.dead && !n.protected && dist(s.h, n) - n.r * 0.6 <= s.h.range; }),
  Act((s) => { s.h.in.atk = true; s.h.in.prefer = s.st; }));
const LaneAttack = Sel(laneLastHit, laneNexusHit, laneWaveClear, laneTowerDemo);
/* ====================== / 라인 관리 BT ====================== */
/* ================= 루트 트리 =================
   우선순위(위가 높음):
   1 사망 → 구매만            2 스킬 회피
   3 영웅 전용 오버라이드
   5 생존 상태(후퇴·귀환·베이스)  6 라인 전투 = Par( 이동 · 안전필터 · 공격 · 스킬 · 마무리 ) */
const nodeDead = Seq(Cond((s) => s.h.dead), Act((s) => { s.B.state = 'base'; s.B.mode = null; s.h.in.mx = s.h.in.mz = 0; botBuy(s.h); }));
const nodeDodge = Run((s) => {
  const { h, B, D, dir, foe, fd } = s, I = h.in;
  if (D.dodge > 0 && B.dodgeT <= 0) {   // 직선형 스킬
    for (const p of G.projs) {
      if (!p.line || p.team === h.team) continue;
      const rx = h.x - p.x, rz = h.z - p.z, along = rx * p.dx + rz * p.dz, perp = rx * -p.dz + rz * p.dx;
      if (along > 0.5 && along < 9 && Math.abs(perp) < p.width + 0.8 && Math.random() < D.dodge) { B.dodgeT = 0.35; const sg = perp >= 0 ? 1 : -1; B.dodgeDir = [-p.dz * sg, p.dx * sg]; break; }
    }
  }
  if (D.dodge > 0 && B.dodgeT <= 0) {   // 투척형(유탄) 착탄 지점
    for (const p of G.projs) {
      if (!p.lob || p.team === h.team) continue;
      const dd = Math.hypot(h.x - p.tx, h.z - p.tz);
      if (dd < p.radius + 0.9 && p.dur - p.tt < 0.9 && Math.random() < D.dodge) { B.dodgeT = 0.5; const l = dd || 1; B.dodgeDir = dd < 0.05 ? [-dir, 0] : [(h.x - p.tx) / l, (h.z - p.tz) / l]; break; }
    }
  }
  if (B.dodgeT > 0) { I.mx = B.dodgeDir[0]; I.mz = B.dodgeDir[1]; if (s.has && fd < h.range + 1) { I.atk = true; I.prefer = foe; } return OK; }
  return FAIL;
});
/* 영웅 전용 오버라이드: def.tree.override (없으면 FAIL) */
const nodeHeroOverride = Run((s) => {
  const { h, foe, fd, hpP } = s, I = h.in, t = h.def.tree;
  if (t && t.override) { const rr = t.override(s); if (rr === FAIL && s.ignoreFoe) botResense(s); return rr; }
  return FAIL;
});
function botResense(s) { const n = botSense(s.h, null, 1e9, s.hpP); n.seen = s.seen; n.dt = s.dt; n.ignoreFoe = true; for (const k of Object.keys(s)) delete s[k]; Object.assign(s, n); }   // 적을 없는 것으로 보고 블랙보드 재계산
/* ============ 생존 서브트리 (Survival BT) ============
   숨은 상태기계 없이 Mode 노드로만 구성한다. 우선순위: 상점(분수) > 귀환(채널) > 후퇴 > (FAIL → 라인 브랜치)
   블랙보드 (survPrep 이 매 틱 계산)   R: h B D has foe fd fp hpP lethal underTower dangerHere hpAbs
     W: inB mpP baseD foeDownT recentHit hunted trip lowHp wantHome needHeal siegeQ sieged canBuy
   B.state ('lane'|'retreat'|'base') 는 B.mode 에서 파생한다(테스트/외부 읽기용): shop→base, recall·retreat→retreat, 그 외 lane */
const SURV_STATE = { shop: 'base', recall: 'retreat', retreat: 'retreat' };
const survTripGold = (s) => ((s.foeDownT > 0 || (s.has && s.foe.recall)) ? 600 : 360 * 2.4);
const survPrep = Act((s) => {
  const { h, B, D, foe, fd, hpP } = s;
  s.inB = inFountain(h, h.team); s.mpP = h.mp / h.maxmp;
  s.baseD = Math.abs(h.x - baseX(h.team));
  s.foeDownT = enemyHeroDownT(h.team);
  s.recentHit = G.t - h.lastDmgT < 2.5;
  s.hunted = s.has && fd < 15 && !foe.recall;
  // 상점 방문 사유: 골드가 쌓였고 안전하며, 푸시 창(적 영웅 오래 사망)이 아니고, 직전 방문 후 시간이 지났다
  // 라인 전략 연동: 전환(convert)/요격(intercept) 중이거나 적 웨이브가 타워에 붙었으면 귀환하지 않는다. 크래시(웨이브가 적 타워에 박힘) 또는 안전할 때가 귀환 적기
  const laneBusy = B.lm === 'convert' || B.lm === 'intercept' || s.W.eAtE >= 2 || s.W.eNear14 >= 4;
  const recallGood = s.W.crashed || s.W.eNear14 === 0 || h.gold >= survTripGold(s) * 1.8;
  s.tripWant = h.gold >= survTripGold(s) && (!s.has || fd > 18) && G.t - B.lastRecall > 45 && s.baseD > 14 && !(s.foeDownT > 8 && hpP > 0.5 && h.gold < 1500);   // 귀환 의사 (라인 전략 'crash' 가 읽는다)
  s.trip = s.tripWant && !laneBusy && recallGood;
  const pushWin = s.foeDownT > 5 && s.dangerHere < s.hpAbs * 0.4;   // 적 영웅이 한참 못 돌아옴 → 웬만하면 라인 유지
  s.lowHp = s.um === 'retreat' && !(pushWin && hpP > D.retreat * 0.6);   // 유틸리티 retreat 모드 (botUtility)
  s.wantHome = (s.lowHp && !s.finish) || s.trip;
  if (B.dbg) B.dbg.home = s.lowHp ? (s.trip ? 'low+trip' : 'low') : s.trip ? 'trip' : '';   // 넥서스를 먼저 부술 수 있으면(finish) 저체력이어도 귀환하지 않는다
  s.needHeal = hpP < 0.7 || s.mpP < 0.3;
  s.siegeQ = laneSieged(h.team);
  s.sieged = !!s.siegeQ && hpP > 0.45 && !(s.has && s.lethal);     // 우리 구조물이 공략받는 중 → 회복보다 방어
  s.canBuy = !!botPlan(h);   // 다음 빌드 아이템(또는 그 재료)을 살 수 있다
});
// (1) 상점: 분수 안에서 구매하며 회복. 웨이브 공략/푸시 창이면 일찍 나간다
const survLeaveEarly = (s) => (s.sieged && s.hpP > 0.6 && s.mpP > 0.3) || (s.foeDownT > 6 && s.hpP > 0.7 && s.mpP > 0.4) || (!!s.siegeQ && s.siegeQ.type === 'nexus' && s.hpP > 0.5);
const survShop = Mode('shop',
  (s) => s.inB && (s.hpP < 0.93 || s.mpP < 0.75 || s.canBuy) && !survLeaveEarly(s),
  (s) => s.inB && (s.hpP < 0.93 || s.mpP < 0.75) && !survLeaveEarly(s),
  0, 3,
  (s) => { const { h, dir } = s; botBuy(h); h.bot.lastRecall = G.t; botMove(h, baseX(h.team) + dir * 6, 0, 0.5); });
// (2) 귀환 채널: 안전할 때만 시작, 맞으면 취소되고 한동안 재시도하지 않는다. 채널 중엔 제자리 고정
const survSafeRecall = (s) => !s.hunted && !s.recentHit && !s.underTower && s.dangerHere < 20 && (!s.has || s.fd > 12);
const survRecall = Mode('recall',
  (s) => !s.inB && s.baseD > 20 && (s.wantHome || s.B.mode === 'retreat') && survSafeRecall(s) && (!s.has || s.fd > 18),
  (s) => !!s.h.recall && survSafeRecall(s),
  0, 5,
  (s) => { const h = s.h; h.in.mx = h.in.mz = 0; if (!h.recall) startRecall(h); });
// (3) 후퇴: 아군 타워/기지 쪽으로 걷고, 위험하면 탈출기, 사거리 안 적에겐 반격
const survEscape = Cooldown('esc', 0.5, Act((s) => botEscape(s)));
const survRetreat = Mode('retreat',
  (s) => !s.inB && s.wantHome && !s.sieged,
  (s) => !s.inB && (s.um === 'retreat' || s.trip) && !s.sieged && !(s.foeDownT > 8 && s.hpP > 0.55 && s.mpP > 0.3 && !s.trip),
  0, 1.5,
  (s) => {
    const { h, dir, foe, fd } = s, I = h.in;
    let tx = baseX(h.team) + dir * 6, tz = 0;
    if (s.hunted) { // 추격당하면 귀환 방향의 가장 가까운 아군 타워 뒤로 붙는다
      let bt = null; for (const t of G.towers[h.team]) if (!t.dead && (t.x - h.x) * dir < 0 && (!bt || Math.abs(t.x - h.x) < Math.abs(bt.x - h.x))) bt = t;
      if (bt && Math.abs(bt.x - h.x) > 3) { tx = bt.x - dir * 2.5; tz = bt.z * 0.5; }
    }
    if (!s.hunted && s.baseD > 12) tz = retreatPoint(h.team, h, h.x, h.z).z;   // 귀환 길목 중 위협이 낮은 쪽 줄로
    botMove(h, tx, tz, 0.5);
    if (s.has && fd < 9 && (s.hpP < 0.5 || s.lethal)) survEscape(s);
    if (s.has && fd < h.range + 0.5 && (!h.def.melee || s.fp < 0.35 || fd < 3)) { I.atk = true; I.prefer = foe; }
  });
const nodeSurvival = Seq(survPrep, Sel(survShop, survRecall, survRetreat));
function botEscape(s) { const t = s.h.def.tree; if (t && t.escape) t.escape(s); else if (s.foe && s.h.def.esc) s.h.def.esc(s.h, s.foe, s.dir); }
/* 라인 전투 채널 */
const nodeSafetyFilter = Act((s) => {   // 타워 접근 제한 + 근접 금지 구역 (모든 모드 공통)
  const { h, B, dir, foe, hpP } = s; let { tx, tz } = s;
  s.tx = tx; s.tz = tz; TowerSafety(s); tx = s.tx; tz = s.tz;
  if (s.has && s.melee && s.foeRanged && B.mode !== 'engage' && (s.early || hpP < 0.6)) {   // 금지 구역
    const zr = foe.range + (s.early ? 1.4 : 0.8), zx = tx - foe.x, zz = tz - foe.z, zd = Math.hypot(zx, zz) || 1;
    if (zd < zr) { tx = foe.x + zx / zd * zr; tz = foe.z + zz / zd * zr; }
  }
  if (s.has && s.sustain && B.mode !== 'engage' && !s.killable) {   // 열세/저체력: 적 사거리(+스킬 사거리 여유) 안으로 들어가지 않는다
    const zr = foe.range + 1.0 + (s.foeReady > 0 ? 1.8 : 0.3), zx = tx - foe.x, zz = tz - foe.z, zd = Math.hypot(zx, zz) || 1;
    if (zd < zr) { tx = foe.x + zx / zd * zr; tz = foe.z + zz / zd * zr; }
  }
  s.tx = tx; s.tz = tz;
});
const nodeSkills = Run((s) => {   // 스킬: 결정 주기마다(+사람 같은 반응 지연), 미사일 비행 중엔 매 틱
  const { h, B, D, foe, fd } = s, t = h.def.tree;
  s.missileLive = !!(h.missile && !h.missile.finished) ;   // 재시전 가능한 스킬(미사일 기폭)은 매 틱 판단
  if (!s.has) return FAIL;
  const decide = B.think <= 0;
  if (!decide && !s.missileLive) return FAIL;
  s.roll = decide ? Math.random() < D.skillProb : true;
  const lead = fd / 26 * D.lead, px = foe.x + (foe.vx || 0) * lead, pz = foe.z + (foe.vz || 0) * lead;
  s.ang = decide ? Math.atan2(px - h.x, pz - h.z) + rnd(-D.aimErr, D.aimErr) : 0; s.dx = Math.sin(s.ang); s.dz = Math.cos(s.ang);
  if (decide) B.think = D.react + rnd(0.1, 0.3);
  if (decide && towerThreat(h.x, h.z, h.team, 0) && !h.def.melee) return FAIL;
  if (t && t.skills) return t.skills(s);
  h.def.bot(h, { foe, fd, fp: s.fp, roll: s.roll, ang: s.ang, hpP: s.hpP, S: s }); return OK;
});
const nodePushSkill = Run((s) => { const t = s.h.def.tree; if (t && t.clear && t.clear(s) === OK) return OK; if (s.h.in.atk) return FAIL; if (t && t.push) return t.push(s); if (s.h.def.pushSkill) { s.h.def.pushSkill(s.h, s); return OK; } return FAIL; });
const nodeFinalize = Act((s) => { if (s.esc) botEscape(s); botMove(s.h, s.tx, s.tz, 0.7); });
const botLane = Par(botMoveTree, nodeSafetyFilter, nodeSkills, botAttackTree, nodePushSkill, nodeFinalize);
const botRoot = Sel(nodeDead, nodeDodge, nodeHeroOverride, nodeSurvival, botLane);
function botUpdate(h, dt) {
  const B = h.bot, D = DIFF[G.diff], I = h.in;
  I.atk = false; I.prefer = null; B.t += dt; B.think -= dt; B.dodgeT -= dt; B.aggrT = (B.aggrT || 0) - dt;
  if (B.aggrT <= 0) { B.aggrT = 2; B.aggr = Math.random() < D.aggro; }
  while (h.sp > 0) { const k = botPickSkill(h); if (k < 0 || !learnSkill(h, k)) break; }
  if (!B.cd) { B.cd = {}; B.cdn = {}; B.dly = {}; }
  let foe = null, fd = 1e9;
  for (const e of G.heroes) { if (e.team === h.team || e.dead) continue; const d = dist(h, e); if (d < fd) { fd = d; foe = e; } }
  const hpP = h.hp / h.maxhp;
  if (B.px === undefined || Math.hypot(h.x - B.px, h.z - B.pz) > 0.03 || B.atkPrev) B.actT = G.t;
  B.px = h.x; B.pz = h.z;
  const S = botSense(h, foe, fd, hpP); S.dt = dt;
  botRoot(S);
  B.atkPrev = !!I.atk;
  if (B.mode !== S.ran && !SURV_STATE[B.mode]) B.mode = null;         // 이번 틱에 실행되지 않은 모드는 해제 (생존 모드는 회피 등에 잠깐 밀려도 유지)
  if (!h.dead) B.state = SURV_STATE[B.mode] || 'lane';
  for (const k in B.dly) if (!S.seen[k]) delete B.dly[k];
}

/* ------------------------------ 메인 갱신 ------------------------------ */
function update(dt) {
  if (G.over) { dt = dt * 0.4; }
  G.t += dt;
  // 웨이브
  G.waveT -= dt;
  if (G.waveT <= 0 && !G.over) { G.waveT = 28; spawnWave(BLUE); spawnWave(RED); G.waveN++; }
  for (let i = G.queue.length - 1; i >= 0; i--) { const q = G.queue[i]; if (G.t >= q.t) { makeMinion(q.team, q.kind); G.queue.splice(i, 1); } }
  for (const u of G.units) {
    if (u.dead) { if (u.type !== 'hero') u.deadT += dt; continue; }
    if (!u.structure) tickStatus(u, dt);
    if (u.type === 'hero') { if (u.bot) botUpdate(u, dt); updateHero(u, dt); }
    else if (u.type === 'minion') updateMinion(u, dt);
    else updateStructure(u, dt);
  }
  for (const h of G.heroes) if (h.def.gtick) h.def.gtick(h, dt);
  // 죽은 영웅도 갱신
  for (const h of G.heroes) if (h.dead) { if (h.bot) botUpdate(h, dt); updateHero(h, dt); }
  separate(dt);
  updateProjs(dt);
  // 골드 패시브는 영웅 갱신에 포함. 정리
  for (let i = G.units.length - 1; i >= 0; i--) {
    const u = G.units[i];
    if (u.type === 'minion' && u.dead && u.deadT > 1.1) { scene.remove(u.obj); G.units.splice(i, 1); }
  }
  updateFx(dt);
  G.shake = Math.max(0, G.shake - dt * 1.4);
}

/* ------------------------------ 시각 동기화 ------------------------------ */
function syncVisual(dt) {
  for (const u of G.units) {
    if (!u.obj) continue;
    if (u.rig) {
      const rg = u.rig;
      // 방향 보간
      const tf = u.faceT !== undefined ? u.faceT : u.face;
      u.face += angDiff(u.face, tf) * Math.min(1, dt * 16);
      rg.grp.position.set(u.x, u.airY || 0, u.z); rg.grp.rotation.y = u.face;
      if (u.dead) {
        rg.mixer.update(0);
        const k = Math.min(1, u.deadT / 0.5);
        rg.obj.rotation.x = -k * Math.PI / 2 * 0.97; rg.obj.position.y = (-MODELS[u.type === 'hero' ? u.def.model : (u.team === BLUE ? 'soldier' : 'xbot')].minY * rg.scale) * (1 - k) + 0.15 * k;
        if (u.type === 'minion') { const s = clamp(1.1 - u.deadT, 0.0001, 1); rg.grp.scale.setScalar(s * 0 + (u.deadT > 0.7 ? clamp((1.1 - u.deadT) / 0.4, 0.01, 1) : 1)); }
        if (u.type === 'hero' && u.deadT > 1.6) rg.grp.visible = false;
      } else {
        if (Math.abs(u.x - G.cam.x) < 46) { setRigAnim(u, u.spd, dt); poseOverlay(u); }
      }
      if (rg.vrm) rg.vrm.update(dt);
    } else { u.obj.position.set(u.x, 0, u.z); }
  }
}

/* ------------------------------ 카메라 ------------------------------ */
const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), _v = new THREE.Vector3();
function updateCamera(dt) {
  const f = G.player || G.heroes[0]; if (!f) return;
  const k = 1 - Math.exp(-dt * 7);
  G.cam.x += (f.x - G.cam.x) * k; G.cam.z += (f.z * 0.55 - G.cam.z) * k;
  const sh = G.shake * 0.5, sx = (Math.random() - 0.5) * sh, sz = (Math.random() - 0.5) * sh;
  const cx = clamp(G.cam.x, -LANE_HALF + 14, LANE_HALF - 14);
  if (G.camOverride) return;
  camera.position.set(cx + sx, 15.5, G.cam.z + 11.5 + sz);
  camera.lookAt(cx + sx, 0.3, G.cam.z - 0.3 + sz);
  sun.position.set(cx - 14, 30, G.cam.z + 12); sun.target.position.set(cx, 0, G.cam.z); sun.target.updateMatrixWorld();
}
function screenToGround(cx, cy) {
  ray.setFromCamera({ x: ((cx - UI.vx) / UI.vw) * 2 - 1, y: -((cy - UI.vy) / UI.vh) * 2 + 1 }, camera);
  return ray.ray.intersectPlane(ground, _v) ? { x: _v.x, z: _v.z } : null;
}

/* ------------------------------ 입력 ------------------------------ */
const keys = {}, mouse = { x: 0, z: 0, down: false, has: false };
const joy = { id: null, ox: 0, oy: 0, x: 0, z: 0 };
const aim = { i: -1, id: null, sx: 0, sy: 0, dx: null, dz: null, power: null, drag: false };
const atkBtn = { id: null };
let uMul = 1;
function pxu() { return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--u')) || 1; }
function setupInput() {
  const jz = $('joyzone'), jb = $('joybase'), jk = $('joyknob');
  jz.addEventListener('pointerdown', (e) => {
    if (joy.id !== null) return; ac(); AC && AC.resume && AC.resume();
    joy.id = e.pointerId; jz.setPointerCapture(e.pointerId); joy.ox = e.clientX; joy.oy = e.clientY;
    const r = jz.getBoundingClientRect(); jb.style.display = 'block'; jb.style.left = (e.clientX - r.left) + 'px'; jb.style.top = (e.clientY - r.top) + 'px'; jk.style.transform = 'translate(0,0)';
    $('joyhint').style.display = 'none';
  });
  jz.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joy.id) return;
    const R = 58 * pxu() * 1.0; let dx = e.clientX - joy.ox, dz = e.clientY - joy.oy; const l = Math.hypot(dx, dz);
    if (l > R) { dx = dx / l * R; dz = dz / l * R; }
    jk.style.transform = `translate(${dx}px,${dz}px)`;
    let mx = dx / R, mz = dz / R; const m = Math.hypot(mx, mz); if (m < 0.14) { mx = mz = 0; } joy.x = mx; joy.z = mz;
  });
  const jend = (e) => { if (e.pointerId !== joy.id) return; joy.id = null; joy.x = joy.z = 0; jb.style.display = 'none'; $('joyhint').style.display = 'grid'; };
  jz.addEventListener('pointerup', jend); jz.addEventListener('pointercancel', jend);

  // 공격 버튼
  const ab = $('atk');
  ab.addEventListener('pointerdown', (e) => { ac(); AC && AC.resume && AC.resume(); atkBtn.id = e.pointerId; ab.setPointerCapture(e.pointerId); ab.classList.add('press'); });
  const aend = (e) => { if (e.pointerId === atkBtn.id) { atkBtn.id = null; ab.classList.remove('press'); } };
  ab.addEventListener('pointerup', aend); ab.addEventListener('pointercancel', aend);

  // 스킬 버튼 (탭 = 자동 조준, 드래그 = 직접 조준, 우측 상단 취소 버튼 위에서 놓으면 취소)
  const overCancel = (e) => { const r = $('skcancel').getBoundingClientRect(), p = 12; return e.clientX >= r.left - p && e.clientX <= r.right + p && e.clientY >= r.top - p && e.clientY <= r.bottom + p; };
  for (let i = 0; i < 4; i++) {
    const b = $('b' + i);
    b.addEventListener('pointerdown', (e) => { ac(); AC && AC.resume && AC.resume(); if (e.target.classList && e.target.classList.contains('up')) return; if (aim.id !== null) return; aim.i = i; aim.id = e.pointerId; b.setPointerCapture(e.pointerId); aim.sx = e.clientX; aim.sy = e.clientY; aim.dx = aim.dz = null; aim.power = null; aim.drag = false; b.classList.add('press'); $('skcancel').classList.add('show'); });
    b.addEventListener('pointermove', (e) => {
      if (e.pointerId !== aim.id || aim.i !== i) return;
      const ox = e.clientX - aim.sx, oz = e.clientY - aim.sy, l = Math.hypot(ox, oz), u = pxu();
      if (l > 14) { aim.drag = true; aim.dx = ox / l; aim.dz = oz / l; aim.power = Math.min(1, l / (90 * u)); }
      $('skcancel').classList.toggle('hot', overCancel(e));
    });
    const end = (e) => {
      if (e.pointerId !== aim.id || aim.i !== i) return; b.classList.remove('press');
      const cx = overCancel(e); $('skcancel').classList.remove('show', 'hot');
      const h = G.player; if (cx) { /* 취소 */ } else if (h && !G.paused) { if (aim.drag && skS(h, i).aim !== 'self') castSkill(h, i, aim.dx, aim.dz, aim.power); else castSkill(h, i, null, null, null); }
      aim.i = -1; aim.id = null; aim.drag = false;
    };
    b.addEventListener('pointerup', end); b.addEventListener('pointercancel', (e) => { if (e.pointerId === aim.id) { aim.i = -1; aim.id = null; aim.drag = false; b.classList.remove('press'); $('skcancel').classList.remove('show', 'hot'); } });
  }
  for (let i = 0; i < 4; i++) {
    const up = $('b' + i).querySelector('.up');
    up.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); const h = G.player; if (h && !G.paused) learnSkill(h, i); });
  }
  $('rcl').addEventListener('pointerdown', () => { ac(); AC && AC.resume && AC.resume(); const h = G.player; if (h && !G.paused) { if (h.recall) cancelRecall(h); else startRecall(h); } });

  // 키보드/마우스 (PC)
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return; const k = e.key.toLowerCase(); keys[k] = true; ac(); AC && AC.resume && AC.resume();
    const h = G.player; if (!h || G.paused) { if (k === 'escape' && G.running && !G.over) togglePause(true); return; }
    const sk = { q: 0, w: 1, e: 2, r: 3 }[k];
    if (sk !== undefined && (e.ctrlKey || e.shiftKey)) { learnSkill(h, sk); e.preventDefault(); return; }
    if (sk !== undefined) {
      if (mouse.has && skS(h, sk).aim !== 'self') { const dx = mouse.x - h.x, dz = mouse.z - h.z, l = Math.hypot(dx, dz) || 1; castSkill(h, sk, dx / l, dz / l, Math.min(1, l / (skRange(h, sk) || 10))); } else castSkill(h, sk, null, null, null);
    }
    if (k === 'b') { if (h.recall) cancelRecall(h); else startRecall(h); }
    if (k === 'p') toggleShop();
    if (k === 'escape') togglePause(true);
  });
  window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
  canvas.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; const g = screenToGround(e.clientX, e.clientY); if (g) { mouse.x = g.x; mouse.z = g.z; mouse.has = true; } });
  canvas.addEventListener('pointerdown', (e) => {
    const h = G.player, g = h && !h.dead && !G.paused ? screenToGround(e.clientX, e.clientY) : null; if (!g) return;
    let best = null, bd = 1e9; for (const u of G.units) { if (u.team === h.team || !targetable(u)) continue; const d = Math.hypot(u.x - g.x, u.z - g.z) - u.r; if (d < 1.4 && d < bd) { bd = d; best = u; } }
    h.lock = best;                                 // 적 탭 = 고정, 빈 곳 탭 = 해제
  });
  canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') { mouse.down = true; ac(); AC && AC.resume && AC.resume(); } });
  window.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') mouse.down = false; });
  window.addEventListener('contextmenu', (e) => e.preventDefault());
}
function playerInput() {
  const h = G.player; if (!h) return;
  let mx = joy.x, mz = joy.z;
  if (keys['a'] || keys['arrowleft']) mx -= 1; if (keys['d'] || keys['arrowright']) mx += 1;
  if (keys['w'] || keys['arrowup']) mz -= 1; if (keys['s'] || keys['arrowdown']) mz += 1;
  const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
  h.in.mx = mx; h.in.mz = mz; h.in.atk = atkBtn.id !== null || keys[' '] || mouse.down; h.in.prefer = null;
}

/* ------------------------------ 상점/메뉴 ------------------------------ */
/* ---- 상점 / 아이템 슬롯 UI (계약: ITEMS, ITEM, itemUpgrades, itemDesc, buyQuote, buyItem, sellItem, sellValue, startItemsFor, h.inv) ---- */
const TIER_KO = { start: '시작', basic: '기본', epic: '상위', legend: '최상위', boots1: '신발', boots2: '신발' };
const SHOP_TABS = [['rec', '★ 추천'], ['start', '시작'], ['basic', '기본'], ['epic', '상위'], ['legend', '최상위'], ['boots', '신발']];
const SHOP_FILTERS = [['all', '전체'], ['atk', '공격'], ['mag', '주문'], ['def', '방어']];
const FILTER_KEYS = { atk: ['ad', 'as', 'lifesteal', 'armorPen', 'onHit', 'onHitSlow'], mag: ['ap', 'mp', 'mpRegen', 'hsp', 'apMul', 'omni'], def: ['hp', 'armor', 'hpRegen', 'slowRes', 'thorns', 'lowShield'] };
let shopSel = null, shopTab = 'rec', shopFilter = 'all', slotFlashIdx = -1;
const canShopNow = (h) => !!h && (inFountain(h, h.team) || h.dead);
const goldTxt = (n) => '● ' + Math.floor(n);
function itemRec(h) {
  const out = [];
  const add = (id) => { if (ITEM[id] && !out.includes(id)) out.push(id); };
  if (!h.inv.length) startItemsFor(h).forEach(add);
  h.inv.forEach((o) => itemUpgrades(o).forEach(add));
  ITEMS.filter((i) => i.tier !== 'start' && i.tier !== 'boots2' && buyQuote(h, i.id).ok).sort((a, b) => b.cost - a.cost).forEach((i) => add(i.id));
  ITEMS.filter((i) => i.tier === 'basic').forEach((i) => add(i.id));
  return out.slice(0, 12);
}
function shopList(h) {
  let L;
  if (shopTab === 'rec') L = itemRec(h).map((id) => ITEM[id]);
  else L = ITEMS.filter((i) => shopTab === 'boots' ? (i.tier === 'boots1' || i.tier === 'boots2') : i.tier === shopTab);
  if (shopFilter !== 'all' && shopTab !== 'rec') { const ks = FILTER_KEYS[shopFilter]; L = L.filter((i) => Object.keys(i.stats).some((k) => ks.includes(k))); }
  return L;
}
function slotHtml(h, i) {
  const id = h.inv[i];
  if (!id) return `<div class="slot empty" data-i="${i}"></div>`;
  return `<div class="slot t-${ITEM[id].tier}${i === slotFlashIdx ? ' flash' : ''}" data-i="${i}" title="${ITEM[id].name}">${ITEM[id].ic}</div>`;
}
function renderSlots() {
  const h = G.player, bar = $('slots');
  bar.style.display = h ? 'grid' : 'none'; if (!h) return;
  let s = ''; for (let i = 0; i < 6; i++) s += slotHtml(h, i);
  bar.innerHTML = s;
  const sb = $('shinv'); if (sb) sb.innerHTML = s;
}
function closeSlotPop() { $('slotpop').classList.remove('show'); $('slotbd').classList.remove('show'); }
function openSlotPop(i, anchor) {
  const h = G.player; const id = h && h.inv[i]; if (!id) { closeSlotPop(); return; }
  const it = ITEM[id], can = canShopNow(h);
  const pop = $('slotpop');
  pop.innerHTML = `<div class="pn">${it.ic} ${it.name}</div>` + itemDesc(id).map((l) => `<div class="pl">${l}</div>`).join('')
    + `<button class="sell${can ? '' : ' no'}" data-i="${i}">${can ? `판매 +${sellValue(id)}골드 (수수료 30%)` : '기지(우물)에서만 판매할 수 있어요'}</button>`;
  pop.classList.add('show'); $('slotbd').classList.add('show');
  const r = anchor.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight, W = innerWidth, H = innerHeight;
  let x = Math.max(4, Math.min(W - pw - 4, r.left + r.width / 2 - pw / 2)), y = r.top - ph - 6;
  if (y < 4) y = r.bottom + 6;
  if (y + ph > H - 4) y = Math.max(4, H - ph - 4);
  pop.style.left = x + 'px'; pop.style.top = y + 'px';
}
function refreshItemUI() { hudCache.invKey = null; updateItemUI(); if ($('shop').classList.contains('show')) renderShop(); }
function updateItemUI() {
  const h = G.player; if (!h) { renderSlots(); return; }
  const key = h.inv.join(',') + '|' + slotFlashIdx;
  if (hudCache.invKey !== key) { hudCache.invKey = key; renderSlots(); }
  if ($('shop').classList.contains('show')) { const g = Math.floor(h.gold); if (hudCache.shopGold !== g) { hudCache.shopGold = g; renderShop(); } }
}
function recipeNode(h, id, top, consumed) {
  const it = ITEM[id];
  const used = !top && consumed.includes(id); if (used) consumed.splice(consumed.indexOf(id), 1);
  const kids = it.from.length && !used ? `<div class="rkids">${it.from.map((c) => recipeNode(h, c, false, consumed)).join('')}</div>` : '';
  const chip = `<div class="rchip${top ? ' top' : ''}${used ? ' own' : ''}" data-go="${id}"><span class="ri">${it.ic}</span><span class="rn">${it.name}</span><span class="rc">${used ? '보유' : goldTxt(it.cost)}</span></div>`;
  return `<div class="rnode">${chip}${kids}</div>`;
}
function renderShop() {
  const h = G.player; if (!h) return;
  const can = canShopNow(h);
  $('shopgold').textContent = goldTxt(h.gold);
  $('shophint').textContent = h.inv.length ? (can ? '' : '기지(우물)에서만 구매할 수 있어요') : '시작 아이템: ' + startItemsFor(h).map((id) => ITEM[id].name).join(' / ');
  $('shtabs').innerHTML = SHOP_TABS.map(([k, n]) => `<button data-tab="${k}" class="${shopTab === k ? 'on' : ''}">${n}</button>`).join('');
  $('shflt').innerHTML = SHOP_FILTERS.map(([k, n]) => `<button data-flt="${k}" class="${shopFilter === k ? 'on' : ''}">${n}</button>`).join('');
  $('shflt').style.visibility = shopTab === 'rec' ? 'hidden' : 'visible';
  const L = shopList(h);
  if (!shopSel || !ITEM[shopSel]) shopSel = (L[0] || ITEMS[0]).id;
  $('shgrid').innerHTML = L.length ? L.map((it) => {
    const q = buyQuote(h, it.id), own = h.inv.filter((x) => x === it.id).length, disc = q.price < it.cost;
    return `<div class="gi t-${it.tier}${q.ok ? '' : ' no'}${shopSel === it.id ? ' sel' : ''}" data-id="${it.id}">${own ? `<i class="own">x${own}</i>` : ''}<div class="gic">${it.ic}</div><div class="gn">${it.name}</div><div class="gp">${disc ? `<s>${it.cost}</s> ` : ''}${goldTxt(q.price)}</div></div>`;
  }).join('') : '<div class="gempty">해당하는 아이템이 없어요</div>';
  const id = shopSel, it = ITEM[id], q = buyQuote(h, id);
  const ups = itemUpgrades(id);
  const rec = it.from.length ? `<div class="dsec">조합식</div><div class="rtree">${recipeNode(h, id, true, q.consumes.slice())}</div>` : '';
  const up = ups.length ? `<div class="dsec">만들 수 있는 아이템</div><div class="ups">${ups.map((u) => `<div class="rchip" data-go="${u}"><span class="ri">${ITEM[u].ic}</span><span class="rn">${ITEM[u].name}</span></div>`).join('')}</div>` : '';
  $('shdet').innerHTML = `<div class="dscroll"><div class="dhead"><span class="dic t-${it.tier}">${it.ic}</span><div><div class="dname">${it.name}</div><div class="dtier">${TIER_KO[it.tier]}</div></div></div>`
    + `<div class="dlines">${itemDesc(id).map((l) => `<div>${l}</div>`).join('')}</div>`
    + `<div class="dcost">총 가격 ${goldTxt(it.cost)}${q.price < it.cost ? ` <span>→ 필요 ${goldTxt(q.price)}</span>` : ''}</div>${rec}${up}</div>`
    + `<button id="shbuy" class="${q.ok && can ? 'ok' : 'no'}" data-id="${id}">${!can ? '기지(우물)에서만 구매 가능' : q.ok ? `구매 ${goldTxt(q.price)}` : (q.reason || '구매 불가')}</button>`;
  renderSlots();
}
function doBuy(id) {
  const h = G.player; if (!h || !canShopNow(h)) return;
  if (buyItem(h, id)) { SND.buy(); slotFlashIdx = h.inv.lastIndexOf(id); refreshItemUI(); setTimeout(() => { slotFlashIdx = -1; hudCache.invKey = null; }, 700); }
}
function shopClick(e) {
  const h = G.player; if (!h) return;
  const t = e.target.closest('[data-tab],[data-flt],[data-id],[data-go],#shbuy,.slot'); if (!t) return;
  if (t.dataset.tab) { shopTab = t.dataset.tab; shopSel = null; renderShop(); $('shgrid').scrollTop = 0; }
  else if (t.dataset.flt) { shopFilter = t.dataset.flt; shopSel = null; renderShop(); }
  else if (t.dataset.go) { const id = t.dataset.go, tier = ITEM[id].tier; shopSel = id; if (!shopList(h).some((i) => i.id === id)) { shopTab = tier === 'boots1' || tier === 'boots2' ? 'boots' : tier; shopFilter = 'all'; } renderShop(); const s = $('shgrid').querySelector('.sel'); if (s) s.scrollIntoView({ block: 'nearest' }); }
  else if (t.id === 'shbuy') { if (t.classList.contains('ok')) doBuy(t.dataset.id); }
  else if (t.dataset.id) { shopSel = t.dataset.id; renderShop(); }
  else if (t.classList.contains('slot')) { const i = +t.dataset.i; if (h.inv[i]) openSlotPop(i, t); }
}
function toggleShop(force) {
  const h = G.player; if (!h || G.over) return;
  const show = force !== undefined ? force : !$('shop').classList.contains('show');
  if (show && !canShopNow(h)) { banner('상점은 기지(우물)에서만 열려요 (사망 중에는 어디서나)', '#ffd0a0'); return; }
  $('shop').classList.toggle('show', show); closeSlotPop();
  if (show) { $('shopnudge').classList.remove('show'); hudCache.shopGold = null; renderShop(); }
}
function initItemUI() {
  $('shop').addEventListener('click', shopClick);
  $('slots').addEventListener('click', shopClick);
  $('slotbd').addEventListener('pointerdown', (e) => { e.preventDefault(); closeSlotPop(); });
  $('slotpop').addEventListener('click', (e) => {
    const b = e.target.closest('.sell'); if (!b || b.classList.contains('no')) return;
    const h = G.player; if (h && canShopNow(h) && sellItem(h, +b.dataset.i)) { SND.buy(); closeSlotPop(); refreshItemUI(); }
  });
}
function togglePause(on) {
  if (!G.running || G.over) return;
  $('pause').classList.toggle('show', on); G.paused = on || $('shop').classList.contains('show');
}
let bannerT = 0;
function banner(text, color = '#fff') {
  const b = $('banner'); b.textContent = text; b.style.color = color; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
}

/* ------------------------------ HUD ------------------------------ */
const hudCache = {};
function setTxt(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
function updateHud() {
  const h = G.player || G.heroes[0]; if (!h) return;
  setTxt('lv', h.level); setTxt('hname', h.name + (G.player ? '' : ' (관전)'));
  const hb = $('hpbar'); hb.firstChild.style.width = (h.hp / h.maxhp * 100) + '%'; hb.classList.toggle('low', h.hp / h.maxhp < 0.3);
  hb.lastChild.textContent = Math.ceil(h.hp) + (h.shield > 0 ? ' +' + Math.ceil(h.shield) : '') + ' / ' + h.maxhp;
  const mb = $('mpbar'); mb.firstChild.style.width = (h.mp / h.maxmp * 100) + '%'; mb.lastChild.textContent = Math.ceil(h.mp) + ' / ' + h.maxmp;
  $('xpbar').firstChild.style.width = (h.level >= MAX_LV ? 100 : h.xp / xpNeed(h.level) * 100) + '%';
  setTxt('gold', '● ' + Math.floor(h.gold)); updateItemUI();
  setTxt('tm', fmtT(G.t));
  const kb = G.heroes.filter((x) => x.team === BLUE).reduce((a, x) => a + x.kills, 0), kr = G.heroes.filter((x) => x.team === RED).reduce((a, x) => a + x.kills, 0);
  setTxt('sb', kb); setTxt('sr', kr);
  for (let i = 0; i < 4; i++) {
    const b = $('b' + i), cd = h.cd[i], rk = h.rank[i];
    b.querySelector('.cd').style.height = cd > 0 ? (cd / (h.cdMax[i] || 1) * 100) + '%' : '0';
    b.classList.toggle('locked', rk === 0);
    const lrn = canLearn(h, i); const up = b.querySelector('.up'); if (up) up.classList.toggle('show', !!G.player && lrn);
    const pips = '●'.repeat(rk) + '○'.repeat(skS(h, i).max - rk); if (b.__pv !== pips) { b.__pv = pips; b.querySelector('.rk').textContent = pips; }
    if (!b.__ct) b.__ct = b.querySelector('.ct');
    const ctxt = cd > 0 && !(i === 3 && h.link) ? (cd > 9.9 ? String(Math.ceil(cd)) : cd.toFixed(1)) : '';
    if (b.__ctv !== ctxt) { b.__ctv = ctxt; b.__ct.textContent = ctxt; }
    b.classList.toggle('nomana', rk > 0 && h.mp < skMana(h, i) && cd <= 0);
    const rc2 = (i === 3 && (!!h.missile || !!h.link)); b.classList.toggle('recast', rc2); const nmv = rc2 ? (i === 3 ? (h.missile ? '폭파!' : '연결 해제') : '') : skS(h, i).name; if (b.__nm !== nmv) { b.__nm = nmv; b.querySelector('.nm').textContent = nmv; }
  }
  const inF = inFountain(h, h.team); const canShop = inF || h.dead; $('shopb').classList.toggle('pulse', canShop && h.gold >= 300); if (h.inv.length) $('shopnudge').classList.remove('show'); $('shopb').classList.toggle('dim', !canShop);
  const dm = $('deadmsg'); if (h.dead) { dm.style.display = 'block'; dm.textContent = '부활까지 ' + Math.ceil(h.respawn) + '초'; } else dm.style.display = 'none';
  $('rcl').style.opacity = h.dead ? 0.4 : 1;
  updateFxBar(h); drawMini();
}
function fxList(u) {
  const a = [];
  if (u.stunT > 0) a.push([u.airDur > 0 ? '⬆' : '💫', 1, u.stunT]);
  if (isRooted(u)) a.push(['⛓', 1, u.rootT]);
  if (isSilenced(u)) a.push(['🤐', 1, u.silT]);
  if (u.sl > 0) a.push(['🟢' + u.sl, 1, 0]);
  if (u.sl >= SL_MAX) a.push(['🚫', 1, 0]);
  if (u.att) a.push(['🍯', 0, 0]);
  if (u.link) a.push(['🔗', 0, 0]);
  if (slowSum(u) > 0) a.push(['❄', 1, 0]);
  if (u.shield > 0) a.push(['🛡', 0, u.shieldT || 0]);
  if (u.drT > 0) a.push(['🔰', 0, u.drT]);
  if (u.asbT > 0) a.push(['⏩', 0, u.asbT]);
  if (u.msb.length) a.push(['👟', 0, 0]);
  return a;
}
function updateFxBar(h) {
  const l = h.dead ? [] : fxList(h), key = l.map((x) => x[0] + x[1] + (x[2] > 0 ? Math.ceil(x[2]) : '')).join('|');
  if (hudCache.fx === key) return; hudCache.fx = key;
  $('fxbar').innerHTML = l.map((x) => `<div class="fx ${x[1] ? 'bad' : 'good'}">${x[0]}${x[2] > 0 ? `<small style="font-size:.6em;margin-left:2px">${Math.ceil(x[2])}</small>` : ''}</div>`).join('');
}
const mini = $('mini'), mctx = mini.getContext('2d');
function drawMini() {
  const W = mini.width, H = mini.height; mctx.clearRect(0, 0, W, H);
  const X = (x) => (x + LANE_HALF) / (LANE_HALF * 2) * (W - 28) + 14, ZS = 5, Z = (z) => H / 2 + z * ZS;
  mctx.fillStyle = 'rgba(255,255,255,.16)'; mctx.fillRect(14, H / 2 - 8.2 * ZS, W - 28, 16.4 * ZS);
  mctx.strokeStyle = 'rgba(255,255,255,.12)'; mctx.strokeRect(1, 1, W - 2, H - 2);
  for (const u of G.units) {
    if (u.dead) continue;
    mctx.fillStyle = CSS[u.team];
    if (u.structure) { const s = u.type === 'nexus' ? 22 : 14; mctx.fillRect(X(u.x) - s / 2, Z(u.z) - s / 2, s, s); mctx.strokeStyle = u.protected ? 'rgba(255,255,255,.6)' : 'rgba(0,0,0,0)'; mctx.strokeRect(X(u.x) - s / 2, Z(u.z) - s / 2, s, s); }
    else if (u.type === 'minion') { mctx.beginPath(); mctx.arc(X(u.x), Z(u.z), 3, 0, 7); mctx.fill(); }
  }
  for (const h of G.heroes) { if (h.dead) continue; mctx.fillStyle = CSS[h.team]; mctx.beginPath(); mctx.arc(X(h.x), Z(h.z), h === G.player ? 9 : 7, 0, 7); mctx.fill(); mctx.lineWidth = 3; mctx.strokeStyle = h === G.player ? '#fff' : 'rgba(0,0,0,.6)'; mctx.stroke(); }
}
const _p = new THREE.Vector3();
function proj(x, y, z) { _p.set(x, y, z).project(camera); return _p.z > 1 ? null : { x: UI.vx + (_p.x * 0.5 + 0.5) * UI.vw, y: UI.vy + (-_p.y * 0.5 + 0.5) * UI.vh }; }
function drawLockRing(c, sc) {
  const h = G.player, t = h && !h.dead ? validLock(h) : null; if (!t) return;
  const p = proj(t.x, 0.06, t.z), px = proj(t.x + t.r + 0.5, 0.06, t.z), pz = proj(t.x, 0.06, t.z + t.r + 0.5); if (!p || !px || !pz) return;
  c.save(); c.strokeStyle = 'rgba(255,90,90,.9)'; c.lineWidth = 2 * sc; c.setLineDash([6 * sc, 4 * sc]); c.lineDashOffset = -G.t * 20;
  c.beginPath(); c.ellipse(p.x, p.y, Math.abs(px.x - p.x) || 6, Math.abs(pz.y - p.y) || 4, 0, 0, 7); c.stroke(); c.restore();
}
// 플레이어 본인의 시전 시간 바 (화면 하단 중앙, 롤 스타일)
function drawCastBar(c, sc) {
  const h = G.player; if (!h || h.dead) return;
  const cs = h.cast && h.cast.dur >= 0.15 ? h.cast : null, rc = !cs && h.recall ? { t: h.recall.t, dur: 4 } : null; if (!cs && !rc) return;
  const S = cs ? skS(h, cs.i) : { ic: '🏠', name: '귀환' }, ca = cs || rc, pr = clamp(ca.t / ca.dur, 0, 1);
  const w = 190 * sc, bh = 11 * sc, cx = UI.vx + UI.vw / 2, x = cx - w / 2, y = UI.vy + UI.vh - 74 * sc;
  c.save(); c.textBaseline = 'middle';
  c.fillStyle = 'rgba(8,12,22,.78)'; c.fillRect(x - 3, y - 3, w + 6, bh + 6);
  c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(x, y, w, bh);
  const g = c.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, '#ffb43a'); g.addColorStop(1, '#ffe27a'); c.fillStyle = g; c.fillRect(x, y, w * pr, bh);
  c.strokeStyle = 'rgba(255,226,122,.9)'; c.lineWidth = 1; c.strokeRect(x - 3.5, y - 3.5, w + 7, bh + 7);
  c.fillStyle = '#fff'; c.font = `bold ${11 * sc}px sans-serif`; c.textAlign = 'center'; c.strokeStyle = '#000'; c.lineWidth = 3;
  const label = `${S.ic} ${S.name}`; c.strokeText(label, cx, y - 11 * sc); c.fillText(label, cx, y - 11 * sc);
  c.textAlign = 'right'; c.font = `bold ${10 * sc}px sans-serif`; const tm = Math.max(0, ca.dur - ca.t).toFixed(1); c.strokeText(tm, x + w - 3, y + bh / 2); c.fillText(tm, x + w - 3, y + bh / 2);
  c.restore();
}
function drawUI() {
  const c = UI.ctx; c.setTransform(UI.dpr, 0, 0, UI.dpr, 0, 0); c.clearRect(0, 0, UI.w, UI.h);
  const sc = clamp(UI.h / 420, 0.8, 1.6);
  for (const u of G.units) {
    if (u.dead || (u.type === 'hero' && false)) continue;
    if (Math.abs(u.x - G.cam.x) > 36) continue;
    const p = proj(u.x, u.h + 0.35 + (u.airY || 0), u.z); if (!p) continue;
    const w = (u.type === 'hero' ? 74 : u.structure ? 82 : 38) * sc, hh = (u.type === 'hero' ? 9 : u.structure ? 10 : 5) * sc;
    const x = p.x - w / 2, y = p.y - hh;
    c.fillStyle = 'rgba(0,0,0,.65)'; c.fillRect(x - 1, y - 1, w + 2, hh + 2);
    c.fillStyle = u.protected ? '#888' : (u === G.player ? '#4de07a' : CSS[u.team]); c.fillRect(x, y, w * clamp(u.hp / u.maxhp, 0, 1), hh);
    if (u.shield > 0) { c.fillStyle = 'rgba(255,255,255,.85)'; c.fillRect(x, y, w * clamp(u.shield / u.maxhp, 0, 1), hh * 0.35); }
    if (u.type === 'hero') {
      c.fillStyle = 'rgba(0,0,0,.8)'; c.beginPath(); c.arc(x - 9 * sc, y + hh / 2, 9 * sc, 0, 7); c.fill();
      c.fillStyle = '#fff'; c.font = `bold ${11 * sc}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(u.level, x - 9 * sc, y + hh / 2 + 1);
      c.font = `bold ${11 * sc}px sans-serif`; c.fillStyle = CSS[u.team]; c.fillText(u.name, p.x, y - 8 * sc);
      if (u.sl > 0) {   // 하린: 점액 중첩 n/5
        const t = '🟢' + u.sl + '/' + SL_MAX + (u.sl >= SL_MAX ? ' 이동기 봉인' : '');
        c.font = `bold ${10 * sc}px sans-serif`; c.strokeStyle = '#000'; c.lineWidth = 3; c.strokeText(t, p.x, y - 21 * sc); c.fillStyle = u.sl >= SL_MAX ? '#6fe8b0' : '#c8f8e0'; c.fillText(t, p.x, y - 21 * sc);
      }
      const ic = []; if (u.stunT > 0) ic.push(u.airDur > 0 ? '⬆' : '💫'); if (isRooted(u)) ic.push('⛓'); if (isSilenced(u)) ic.push('🤐'); if (u.sl > 0) ic.push('🟢' + u.sl); if (slowSum(u) > 0) ic.push('❄'); if (u.shield > 0) ic.push('🛡'); if (u.drT > 0) ic.push('🔰');  if (u.asbT > 0) ic.push('⏩'); if (u.msb.length) ic.push('👟');
      c.font = `${12 * sc}px sans-serif`; if (ic.length && u !== G.player) c.fillText(ic.join(''), p.x, y + hh + 15 * sc);
      if (u === G.player && u.def.passive.text) { const t = u.def.passive.text(u); if (t) { c.font = `bold ${10 * sc}px sans-serif`; c.fillStyle = '#ffe27a'; c.strokeStyle = '#000'; c.lineWidth = 3; c.strokeText(t, p.x, y + hh + 28 * sc); c.fillText(t, p.x, y + hh + 28 * sc); } }
    }
    if (u.type === 'hero' || u.structure) { /* 마나/구분선 생략 */ }
  }
  for (const hh of G.heroes) {   // 점액 포옹(굵은 직선) / 점액 연결(구불구불한 점선 밧줄)
    if (hh.dead || (!hh.att && !hh.link)) continue;
    const tg = (hh.att || hh.link).tgt, a = proj(hh.x, 1.4, hh.z), b2 = proj(tg.x, 1.4, tg.z); if (!a || !b2) continue;
    c.strokeStyle = 'rgba(111,232,176,.9)'; c.lineWidth = (hh.att ? 6 : 4) * sc; c.setLineDash(hh.att ? [] : [8 * sc, 5 * sc]); c.lineDashOffset = -G.t * 40; c.beginPath(); c.moveTo(a.x, a.y);
    if (hh.att) c.lineTo(b2.x, b2.y); else { const n = 14, nx = -(b2.y - a.y), ny = b2.x - a.x, nl = Math.hypot(nx, ny) || 1; for (let k = 1; k <= n; k++) { const t = k / n, w = Math.sin(t * Math.PI) * Math.sin(t * 18 - G.t * 8) * 7 * sc; c.lineTo(a.x + (b2.x - a.x) * t + nx / nl * w, a.y + (b2.y - a.y) * t + ny / nl * w); } }
    c.stroke(); c.setLineDash([]);
  }
  drawLockRing(c, sc); drawCastBar(c, sc);
  // 대미지 숫자
  c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const f of FX.floaters) {
    const p = proj(f.x, f.y + f.t * 1.4, f.z); if (!p) continue; const a = 1 - f.t / 0.9;
    c.globalAlpha = Math.max(0, a); c.font = `900 ${(f.big ? 17 : 13) * sc}px sans-serif`; c.lineWidth = 3; c.strokeStyle = '#000'; c.strokeText(f.text, p.x, p.y); c.fillStyle = f.color; c.fillText(f.text, p.x, p.y);
  }
  c.globalAlpha = 1;
}

/* ---- 조준선 ---- */
const aimGeo = new THREE.PlaneGeometry(1, 1); aimGeo.rotateX(-Math.PI / 2);
const aimLine = new THREE.Mesh(aimGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
aimLine.visible = false; aimLine.renderOrder = 5;
const aimDisc = new THREE.Mesh(new THREE.CircleGeometry(1, 36), new THREE.MeshBasicMaterial({ color: 0xff5577, transparent: true, opacity: 0.3, depthWrite: false })); aimDisc.rotation.x = -Math.PI / 2; aimDisc.visible = false; aimDisc.renderOrder = 5;
scene.add(aimLine, aimDisc);
function updateAimIndicator() {
  const h = G.player; aimLine.visible = aimDisc.visible = false;
  if (!h || h.dead || aim.i < 0 || !aim.drag) return;
  const S = skS(h, aim.i), rng = skRange(h, aim.i);
  if (S.aim === 'line' || S.aim === 'dash') {
    const len = S.aim === 'dash' ? rng * clamp(0.35 + aim.power * 0.65, 0.35, 1) : rng, w = S.w || 1.2;
    aimLine.visible = true; aimLine.scale.set(w, 1, len);
    aimLine.position.set(h.x + aim.dx * len / 2, 0.08, h.z + aim.dz * len / 2); aimLine.rotation.y = Math.atan2(aim.dx, aim.dz);
    aimLine.material.color.setHex(S.aim === 'dash' ? 0xffffff : 0x7fdcff);
  } else if (S.aim === 'ground') {
    const d = rng * clamp(aim.power, 0.15, 1);
    aimDisc.visible = true; aimDisc.scale.set(S.radius, S.radius, 1); aimDisc.position.set(h.x + aim.dx * d, 0.08, h.z + aim.dz * d);
  }
}

/* ------------------------------ 게임 시작/종료 ------------------------------ */
function clearGame() {
  for (const u of G.units) { if (u.obj) scene.remove(u.obj); }
  for (const p of G.projs) scene.remove(p.mesh);
  for (const d of FX.decals) scene.remove(d.mesh);
  for (const p of FX.parts) { scene.remove(p.mesh); partPool.push(p); }
  FX.parts.length = 0; FX.decals.length = 0; FX.floaters.length = 0;
  G.units = []; G.heroes = []; G.projs = []; G.queue = []; G.pending = []; G.towers = [[], []]; G.nexus = [];
}
async function newGame(cfg) {
  G.running = false; G.lastCfg = cfg;
  const jobs = []; [[BLUE, cfg.blue], [RED, cfg.red]].forEach(([team, list]) => list.forEach((o) => { o.__rig = buildHeroRig(o.def, team); jobs.push(o.__rig); }));
  await Promise.all(jobs);
  clearGame();
  Object.assign(G, { t: 0, waveN: 0, waveT: 9, over: false, winner: null, shake: 0, cfg, diff: cfg.diff ?? G.diff });
  for (const t of [BLUE, RED]) {
    const d = teamDir(t);
    G.towers[t] = [makeStructure(t, 'tower', -d * TOWER_X[0]), makeStructure(t, 'tower', -d * TOWER_X[1])];
    G.nexus[t] = makeStructure(t, 'nexus', baseX(t));
  }
  refreshProtection();
  G.player = null;
  for (const [team, list] of [[BLUE, cfg.blue], [RED, cfg.red]]) {
    for (let i = 0; i < list.length; i++) { const o = list[i]; const h = makeHero(team, o.def, !!o.player && !cfg.auto, i, list.length, await o.__rig); if (o.player && !cfg.auto) G.player = h; }
  }
  const hero = G.player || G.heroes[0];
  for (let i = 0; i < 4; i++) { const b = $('b' + i); b.querySelector('.ic').textContent = hero.def.sk[i].ic; b.querySelector('.nm').textContent = hero.def.sk[i].name; }
  for (const h of G.heroes) if (!h.isPlayer) h.rank = [0, 0, 0, 0];
  G.cam.x = G.player ? G.player.x : baseX(BLUE); G.cam.z = 0;
  $('hud').classList.remove('off'); $('end').classList.remove('show'); $('shop').classList.remove('show'); $('pause').classList.remove('show'); $('menu').classList.remove('show');
  G.paused = false; G.running = true;
  closeSlotPop(); shopSel = null; shopTab = 'rec'; shopFilter = 'all'; hudCache.invKey = null; if (G.player) { $('shopnudge').textContent = '🛒 상점에서 시작 아이템을 사세요'; $('shopnudge').classList.add('show'); }
  banner('스킬 포인트가 있어요! 스킬의 ＋ 버튼을 눌러 배우세요', '#ffe27a');
}
const DEFAULT_CFG = { blue: [{ def: 'vanguard', player: true }], red: [{ def: 'beta' }] };

/* ------------------------------ 루프 ------------------------------ */
let last = performance.now(), fpsAcc = 0, fpsN = 0, lowFps = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (G.running) {
    if (!G.paused) { playerInput(); update(dt); }
    syncVisual(G.paused ? 0 : dt); updateCamera(dt); updateAimIndicator(); updateHud();
  } else { // 메뉴 배경: 카메라 천천히 이동
    G.cam.x = Math.sin(now / 6000) * 20; camera.position.set(G.cam.x, 15.5, 11.5); camera.lookAt(G.cam.x, 0.3, 0);
  }
  renderer.render(scene, camera); drawUI();
  fpsAcc += dt; fpsN++; if (fpsAcc > 1) { const f = Math.round(fpsN / fpsAcc); $('fps').textContent = f + ' fps'; if (f < 28 && Q.level > 0 && G.running) { lowFps++; if (lowFps >= 3) { Q.level--; lowFps = 0; applyQuality(); banner('성능을 위해 화질을 낮췄어요', '#ffd0a0'); } } else lowFps = 0; fpsAcc = 0; fpsN = 0; }
}
function stepSim(seconds, dt = 1 / 30) { const n = Math.round(seconds / dt); for (let i = 0; i < n && !G.over; i++) { playerInput(); update(dt); } syncVisual(dt); }

/* ------------------------------ 부트 ------------------------------ */
/* 선택 화면 썸네일: 임시 렌더러로 각 캐릭터를 한 장씩 찍는다 */
async function makeThumbs() {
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
const PICK = { me: 'vanguard', opp: 'beta' };
function showKit(k) {
  const d = HERO_DEFS[k], B = d.base, rows = [];
  rows.push(`<div class="m">체력 ${B.hp} · 공격력 ${B.ad} · 공격속도 ${B.as} · 이동속도 ${B.ms} · 사거리 ${Math.round(B.range * 100)}${B.ap ? ' · 주문력 ' + B.ap : ''}</div>`);
  rows.push(`<div class="r"><div class="k">P</div><div><b>${d.passive.name}</b><br>${d.passive.desc}</div></div>`);
  d.sk.forEach((s, i) => rows.push(`<div class="r"><div class="k">${'QWER'[i]}</div><div><b>${s.name}</b> <span class="m">쿨 ${s.cd.length > 1 && s.cd[0] !== s.cd[s.cd.length - 1] ? s.cd[0] + '→' + s.cd[s.cd.length - 1] : s.cd[0]}초 · 마나 ${s.mana[0]}</span><br>${s.desc}</div></div>`));
  $('kith').textContent = d.name + ' — ' + d.title; $('kitl').innerHTML = rows.join(''); $('kitm').classList.add('show');
}
function buildPickUI(thumbs) {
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
function makeCfg() {
  const opp = PICK.opp === 'random' ? HERO_KEYS[Math.floor(Math.random() * HERO_KEYS.length)] : PICK.opp;
  return { blue: [{ def: PICK.me, player: true }], red: [{ def: opp }], diff: G.diff };
}
async function boot() {
  buildWorld(); resize(); setupInput();
  G.pending = []; G.towers = [[], []]; G.nexus = [];
  await Promise.all([loadModel('soldier', soldierBin), loadModel('xbot', xbotBin)]);
  const touch = matchMedia('(pointer:coarse)').matches; Q.level = touch ? 1 : 2; applyQuality();
  requestAnimationFrame(frame);
  window.__aos = { damage, canCast, msMul, slowSum, addSlime, isSilenced, harinTick, landSwamp, SL_MAX, update, endGame, HERO_DEFS, G, newGame, stepSim, castSkill, startRecall, DIFF, skS, scene, camera, renderer, THREE, MODELS, makeRig, syncVisual, updateCamera, buildHeroRig, learnSkill, ITEMS, ITEM, itemUpgrades, itemDesc, itemFull, buyQuote, buyItem, sellItem, sellValue, startItemsFor, recalc, botBuy, botPlan };
  const qs = new URLSearchParams(location.search);
  if (qs.has('auto')) { G.diff = +(qs.get('d') ?? 1); await newGame({ blue: [{ def: qs.get('a') || 'vanguard' }], red: [{ def: qs.get('b') || 'beta' }], diff: G.diff, auto: true }); return; }
  // 메뉴
  document.querySelectorAll('#diff button').forEach((b) => b.addEventListener('click', () => { document.querySelectorAll('#diff button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); G.diff = +b.dataset.d; }));
  let busy = false;
  const start = async (cfg) => { if (busy) return; busy = true; const sb = $('startb'); sb.textContent = '불러오는 중…'; try { await newGame(cfg); } finally { busy = false; sb.textContent = '게임 시작'; } };
  $('startb').addEventListener('click', () => { ac(); AC && AC.resume && AC.resume(); start(makeCfg()); });
  $('again').addEventListener('click', () => { $('end').classList.remove('show'); const c = G.lastCfg; c.red[0].def = PICK.opp === 'random' ? HERO_KEYS[Math.floor(Math.random() * HERO_KEYS.length)] : c.red[0].def; start(c); });
  const toMenu = () => { G.running = false; G.paused = true; $('end').classList.remove('show'); $('pause').classList.remove('show'); $('shop').classList.remove('show'); $('hud').classList.add('off'); $('menu').classList.add('show'); clearGame(); };
  $('tomenu').addEventListener('click', toMenu); $('quit').addEventListener('click', toMenu);
  $('resume').addEventListener('click', () => togglePause(false));
  $('pausb').addEventListener('click', () => togglePause(true));
  initItemUI();
  $('shopb').addEventListener('click', () => toggleShop());
  $('shopclose').addEventListener('click', () => toggleShop(false));
  $('qual').addEventListener('click', () => { Q.level = (Q.level + 1) % 3; applyQuality(); banner('화질: ' + ['낮음', '보통', '높음'][Q.level], '#fff'); });
  $('startb').disabled = true; $('startb').textContent = '캐릭터 불러오는 중…';
  const thumbs = await makeThumbs(); buildPickUI(thumbs);
  $('startb').disabled = false; $('startb').textContent = '게임 시작';
}
boot().catch((e) => { console.error(e); document.body.insertAdjacentHTML('beforeend', '<pre style="position:fixed;left:8px;top:8px;color:#f88;z-index:99">' + (e && e.stack || e) + '</pre>'); });
