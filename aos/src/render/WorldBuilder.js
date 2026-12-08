import * as THREE from 'three';
import { ground } from '../systems/CameraSystem.js';
import { scene } from './Renderer.js';
import { BLUE, COL, FOUNTAIN_R, HALF_W, LANE_HALF, RED, baseX } from '../util/constants.js';
import { rnd } from '../util/math.js';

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
export function buildWorld() {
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
