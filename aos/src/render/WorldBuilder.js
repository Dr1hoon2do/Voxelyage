import * as THREE from 'three';
import { scene } from './Renderer.js';
import { BLUE, COL, FOUNTAIN_R, HALF_W, MAP_R, RED, baseX } from '../util/constants.js';
import { G } from '../core/state.js';
import { LANE_PATH, projectToLane } from '../world/Lane.js';
import { CAMP, CAMP_LAYOUT } from '../units/Monster.js';

/* ------------------------------ 월드 구성 ------------------------------ */
export function makeLaneTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#8b8470'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) { const v = 100 + Math.random() * 60; g.fillStyle = `rgba(${v + 25},${v + 15},${v - 5},.35)`; g.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 7, 2 + Math.random() * 7); }
  g.strokeStyle = 'rgba(50,44,32,.55)'; g.lineWidth = 3;
  for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(0, i * 64); g.lineTo(256, i * 64); g.stroke(); }
  for (let r = 0; r < 4; r++) for (let i = 0; i < 4; i++) { g.beginPath(); const x = i * 64 + (r % 2) * 32; g.moveTo(x, r * 64); g.lineTo(x, r * 64 + 64); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
export function makeGrassTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.fillStyle = '#5b8a45'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) { const v = Math.random(); g.fillStyle = v < .5 ? 'rgba(40,90,40,.25)' : 'rgba(150,190,80,.2)'; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 3 + Math.random() * 5); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
/* 고정 시드 난수: 맵 장식/장애물은 항상 같다 (벤치의 Math.random 시드와 무관) */
function prng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const segDist = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, k = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz))); return Math.hypot(px - ax - dx * k, pz - az - dz * k); };
/* 맵 전체를 하나의 그룹(wg)에 담아 반환한다: 아레나 모드가 통째로 숨길 수 있다 */
export function buildWorld() {
  const wg = new THREE.Group(); scene.add(wg);
  const R = prng(20240607), rr = (a, b) => a + R() * (b - a);
  const grass = makeGrassTexture(); grass.repeat.set(70, 70);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), new THREE.MeshLambertMaterial({ map: grass }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; wg.add(ground);
  // 라인(폴리라인): 구간마다 바닥판 + 양쪽 연석
  const lt = makeLaneTexture(), curbM = new THREE.MeshLambertMaterial({ color: 0x6c6a62 });
  for (let i = 0; i + 1 < LANE_PATH.length; i++) {
    const a = LANE_PATH[i], b = LANE_PATH[i + 1], len = Math.hypot(b.x - a.x, b.z - a.z), ang = Math.atan2(-(b.z - a.z), b.x - a.x), nx = -(b.z - a.z) / len, nz = (b.x - a.x) / len;
    const tex = lt.clone(); tex.needsUpdate = true; tex.repeat.set(len / 8, 2 * (HALF_W + 1.4) / 8);
    const lane = new THREE.Mesh(new THREE.PlaneGeometry(len + 14, 2 * (HALF_W + 1.4)), new THREE.MeshLambertMaterial({ map: tex }));
    lane.rotation.x = -Math.PI / 2; lane.rotation.z = ang; lane.position.set((a.x + b.x) / 2, 0.02, (a.z + b.z) / 2); lane.receiveShadow = true; wg.add(lane);
    for (const sg of [-1, 1]) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(len - 6, 0.5, 0.7), curbM);
      c.position.set((a.x + b.x) / 2 + nx * sg * (HALF_W + 1.5), 0.25, (a.z + b.z) / 2 + nz * sg * (HALF_W + 1.5)); c.rotation.y = ang; c.castShadow = c.receiveShadow = true; wg.add(c);
    }
  }
  // 기지 바닥 + 우물
  for (const t of [BLUE, RED]) {
    const x = baseX(t) + (t === BLUE ? 2 : -2);
    const plat = new THREE.Mesh(new THREE.CylinderGeometry(FOUNTAIN_R, FOUNTAIN_R + 0.6, 0.4, 40), new THREE.MeshLambertMaterial({ color: 0x77736a }));
    plat.position.set(x, 0.15, 0); plat.receiveShadow = true; wg.add(plat);
    const ring = new THREE.Mesh(new THREE.RingGeometry(FOUNTAIN_R - 0.9, FOUNTAIN_R - 0.4, 48), new THREE.MeshBasicMaterial({ color: COL[t], transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(x, 0.38, 0); wg.add(ring);
    const water = new THREE.Mesh(new THREE.CircleGeometry(FOUNTAIN_R - 1.2, 40), new THREE.MeshBasicMaterial({ color: COL[t], transparent: true, opacity: 0.18 }));
    water.rotation.x = -Math.PI / 2; water.position.set(x, 0.37, 0); wg.add(water);
  }
  // 중앙 표식
  const mark = new THREE.Mesh(new THREE.RingGeometry(3.2, 3.5, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, side: THREE.DoubleSide }));
  mark.rotation.x = -Math.PI / 2; mark.position.y = 0.04; wg.add(mark);
  // 정글: 캠프 공터(흙 원판 + 종류색 링) + 라인으로 이어지는 샛길
  const dirtM = new THREE.MeshLambertMaterial({ color: 0x9a8458 }), pathM = new THREE.MeshLambertMaterial({ color: 0x86744d });
  const paths = [];
  for (const d of CAMP_LAYOUT) {
    const rad = d.kind === 'boss' ? 6.5 : 4.4, col = new THREE.Color(CAMP[d.kind].ic);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(rad, 28), dirtM); disc.rotation.x = -Math.PI / 2; disc.position.set(d.x, 0.03, d.z); disc.receiveShadow = true; wg.add(disc);
    const ring = new THREE.Mesh(new THREE.RingGeometry(rad - 0.45, rad, 32), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(d.x, 0.05, d.z); wg.add(ring);
    const lp = projectToLane(d), ex = lp.x, ez = lp.z + Math.sign(d.z) * (HALF_W + 1.6), len = Math.hypot(d.x - ex, d.z - ez), ang = Math.atan2(-(d.z - ez), d.x - ex);
    const path = new THREE.Mesh(new THREE.PlaneGeometry(len, 2.6), pathM); path.rotation.x = -Math.PI / 2; path.rotation.z = ang; path.position.set((d.x + ex) / 2, 0.025, (d.z + ez) / 2); path.receiveShadow = true; wg.add(path);
    paths.push([d.x, d.z, ex, ez]);
  }
  // 외곽 암벽: 마름모 네 변을 따라 낮은 바위 담
  const wallM = new THREE.MeshLambertMaterial({ color: 0x77726a });
  for (const [ax, az, bx, bz] of [[MAP_R, 0, 0, MAP_R], [0, MAP_R, -MAP_R, 0], [-MAP_R, 0, 0, -MAP_R], [0, -MAP_R, MAP_R, 0]]) {
    const len = Math.hypot(bx - ax, bz - az), nx = (ax + bx) / 2, nz = (az + bz) / 2, nl = Math.hypot(nx, nz), w = new THREE.Mesh(new THREE.BoxGeometry(len + 3, 3.2, 2.2), wallM);
    w.position.set(nx + nx / nl * 1.1, 1.6, nz + nz / nl * 1.1); w.rotation.y = Math.atan2(-(bz - az), bx - ax); w.castShadow = w.receiveShadow = true; wg.add(w);
  }
  // 숲: 인스턴스 나무/바위. 외곽 띠(담 바깥) + 정글 안쪽 군락(라인/캠프/샛길/기지 주변은 비움)
  // 나무는 먼저 목록에 모은 뒤(난수 순서는 그대로) 공간 청크별 InstancedMesh 로 만든다: 청크마다 경계구가 있어 화면 밖 숲은 프러스텀 컬링된다
  const trunkG = new THREE.CylinderGeometry(0.22, 0.34, 1.6, 6), leafG = new THREE.ConeGeometry(1.5, 3.4, 7), leaf2G = new THREE.ConeGeometry(1.1, 2.6, 7);
  const trunkM = new THREE.MeshLambertMaterial({ color: 0x6b4a2b }), leafM = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  G.obstacles = [];
  const clear = (x, z, pad) => {
    if (Math.abs(z) < HALF_W + pad + 1.5) return false;
    if (Math.abs(x) > 44 && Math.abs(z) < 20) return false;
    for (const d of CAMP_LAYOUT) if (Math.hypot(x - d.x, z - d.z) < (d.kind === 'boss' ? 9 : 7) + pad) return false;
    for (const p of paths) if (segDist(x, z, p[0], p[1], p[2], p[3]) < 2.6 + pad) return false;
    return true;
  };
  const trees = [];
  const plant = (x, z, s, solid) => {
    sc.set(s, s * rr(0.9, 1.3), s); q.setFromAxisAngle(up, rr(0, 6.28));
    const t = { x, z, m: [] };
    for (const [k, hy] of [[0, 0.8], [1, 2.5], [2, 4.3]]) { pos.set(x, hy * s, z); t.m[k] = m4.compose(pos, q, sc).clone(); }
    col.setHSL(rr(0.27, 0.36), rr(0.35, 0.55), rr(0.2, 0.32)); t.col = col.clone(); trees.push(t);
    if (solid) G.obstacles.push({ x, z, r: 0.9 * s + 0.3 });
  };
  for (let tries = 0, b = 0; b < 470 && tries < 20000; tries++) {   // 외곽 띠
    const x = rr(-MAP_R - 24, MAP_R + 24), z = rr(-MAP_R - 24, MAP_R + 24), m = Math.abs(x) + Math.abs(z);
    if (m < MAP_R + 2.2 || m > MAP_R + 24) continue; plant(x, z, rr(1.0, 1.9), false); b++;
  }
  for (let tries = 0, b = 0; b < 290 && tries < 20000; tries++) {   // 정글 군락 (일부는 충돌 있는 나무 둥치)
    const x = rr(-MAP_R, MAP_R), z = rr(-MAP_R, MAP_R);
    if (Math.abs(x) + Math.abs(z) > MAP_R - 4 || !clear(x, z, 1.5)) continue; plant(x, z, rr(0.9, 1.6), b % 3 === 0); b++;
  }
  const CELL = 40, cells = new Map();
  for (const t of trees) { const k = Math.floor(t.x / CELL) + ',' + Math.floor(t.z / CELL); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t); }
  for (const list of cells.values()) {
    const meshes = [[trunkG, trunkM], [leafG, leafM], [leaf2G, leafM]].map(([g, m]) => new THREE.InstancedMesh(g, m, list.length));
    list.forEach((t, i) => { for (let k = 0; k < 3; k++) meshes[k].setMatrixAt(i, t.m[k]); meshes[1].setColorAt(i, t.col); meshes[2].setColorAt(i, t.col); });
    meshes.forEach((m) => { m.castShadow = false; wg.add(m); });
  }
  const NR = 90, rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: 0x8c8c86 }), NR);
  let k = 0;
  for (let tries = 0; k < NR && tries < 20000; tries++) {
    const x = rr(-MAP_R, MAP_R), z = rr(-MAP_R, MAP_R), s = rr(0.6, 1.9);
    if (Math.abs(x) + Math.abs(z) > MAP_R - 3 || !clear(x, z, s)) continue;
    pos.set(x, s * 0.4, z); sc.set(s, s * 0.7, s * rr(.8, 1.2)); q.setFromAxisAngle(up, rr(0, 6.28)); m4.compose(pos, q, sc); rocks.setMatrixAt(k, m4);
    if (s > 1.2) G.obstacles.push({ x, z, r: s * 0.9 });
    k++;
  }
  rocks.count = k;
  rocks.castShadow = true; wg.add(rocks);
  return wg;
}
