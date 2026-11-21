/**
 * 구조물(선박·잔해 몸체)끼리의 충돌.
 *
 * 한 몸체의 겉면 칸을 반지름 0.5 구로 보고, 다른 몸체의 고체 칸(상자)과 비교한다 (지형 접촉과 같은 방식).
 * 접촉마다 충격량(순차 충격량 + 위치 보정 + 약한 마찰)을 서로 반대로 가해서 밀어내고,
 * 빠르게 부딪히면 양쪽 칸에 충격 피해를 나눠 준다 (약한 재료가 더 상한다).
 * 잠든 몸체는 움직이지 않는 물체로 취급해서 그 위에 놓인 잔해가 계속 깨우지 않게 하고,
 * 세게 부딪힐 때만 깨운다.
 */
import { BLOCK_SOLID } from './blocks';
import { CONFIG } from './config';
import { MATERIAL, impactDamage } from './materials';
import type { Ship } from './ship';

interface Contact {
  p: Ship; // 구(겉면 칸)를 가진 쪽
  q: Ship; // 상자(고체 칸)를 가진 쪽
  px: number; py: number; pz: number; // 접촉점(월드)
  nx: number; ny: number; nz: number; // q 에서 p 쪽으로 향하는 법선(월드)
  pen: number;
  cp: number; cq: number; // 각 몸체의 칸 좌표 인덱스용 (피해 적용용): 로컬 x,y,z 를 풀어 쓴 배열 위치
  vn0: number; // 풀기 전 접근 속도(음수 = 다가옴)
  jn: number; // 누적 법선 충격량
}

const WAKE_SPEED = 0.45; // 잠든 몸체를 깨우는 접근 속도
const MAX_CONTACTS = 320;

/** 질량 단위 역수 (잠든 것은 0 = 움직이지 않음) */
const invMass = (s: Ship, frozen: Set<Ship>): number => (frozen.has(s) ? 0 : 1 / s.mass);

/** r × n 에 대한 회전 관성 효과: n · ((I⁻¹ (r×n)) × r) */
function angularTerm(s: Ship, rx: number, ry: number, rz: number, nx: number, ny: number, nz: number): number {
  const R = s.R, J = s.invInertia;
  const cx = ry * nz - rz * ny, cy = rz * nx - rx * nz, cz = rx * ny - ry * nx;
  const lx = R[0] * cx + R[3] * cy + R[6] * cz;
  const ly = R[1] * cx + R[4] * cy + R[7] * cz;
  const lz = R[2] * cx + R[5] * cy + R[8] * cz;
  const ax = J[0] * lx + J[1] * ly + J[2] * lz;
  const ay = J[3] * lx + J[4] * ly + J[5] * lz;
  const az = J[6] * lx + J[7] * ly + J[8] * lz;
  const wx = R[0] * ax + R[1] * ay + R[2] * az;
  const wy = R[3] * ax + R[4] * ay + R[5] * az;
  const wz = R[6] * ax + R[7] * ay + R[8] * az;
  return nx * (wy * rz - wz * ry) + ny * (wz * rx - wx * rz) + nz * (wx * ry - wy * rx);
}

function applyImpulse(s: Ship, rx: number, ry: number, rz: number, jx: number, jy: number, jz: number): void {
  const im = 1 / s.mass;
  s.vx += jx * im;
  s.vy += jy * im;
  s.vz += jz * im;
  const R = s.R, J = s.invInertia;
  const cx = ry * jz - rz * jy, cy = rz * jx - rx * jz, cz = rx * jy - ry * jx;
  const lx = R[0] * cx + R[3] * cy + R[6] * cz;
  const ly = R[1] * cx + R[4] * cy + R[7] * cz;
  const lz = R[2] * cx + R[5] * cy + R[8] * cz;
  const ax = J[0] * lx + J[1] * ly + J[2] * lz;
  const ay = J[3] * lx + J[4] * ly + J[5] * lz;
  const az = J[6] * lx + J[7] * ly + J[8] * lz;
  s.wx += R[0] * ax + R[1] * ay + R[2] * az;
  s.wy += R[3] * ax + R[4] * ay + R[5] * az;
  s.wz += R[6] * ax + R[7] * ay + R[8] * az;
}

const lp = { x: 0, y: 0, z: 0 };
const ln = { x: 0, y: 0, z: 0 };

/** p 의 겉면 칸 구들이 q 의 고체 칸과 겹치는 접촉을 모은다 */
function gather(p: Ship, q: Ship, out: Contact[], cells: number[]): void {
  const surf = p.surface;
  for (let i = 0; i < surf.length && out.length < MAX_CONTACTS; i += 3) {
    p.localToWorld(surf[i] + 0.5, surf[i + 1] + 0.5, surf[i + 2] + 0.5, lp);
    const wx = lp.x, wy = lp.y, wz = lp.z;
    q.worldToLocal(wx, wy, wz, lp);
    const cx = lp.x, cy = lp.y, cz = lp.z;
    if (cx < q.minX - 0.5 || cx > q.maxX + 1.5 || cy < q.minY - 0.5 || cy > q.maxY + 1.5 || cz < q.minZ - 0.5 || cz > q.maxZ + 1.5) continue;
    const fx0 = Math.floor(cx), fy0 = Math.floor(cy), fz0 = Math.floor(cz);
    const ox = cx - fx0 < 0.5 ? -1 : 1, oy = cy - fy0 < 0.5 ? -1 : 1, oz = cz - fz0 < 0.5 ? -1 : 1;
    // 가장 깊이 파고든 칸 하나만 접촉으로 쓴다 (칸마다 따로 밀면 모서리에서 과하게 튄다)
    let best = -1, bx = 0, by = 0, bz = 0, bnx = 0, bny = 0, bnz = 0, bpen = 0;
    for (let a = 0; a < 2; a++)
      for (let b = 0; b < 2; b++)
        for (let c = 0; c < 2; c++) {
          const vx = fx0 + a * ox, vy = fy0 + b * oy, vz = fz0 + c * oz;
          const id = q.body.getBlock(vx, vy, vz);
          if (id <= 0 || !BLOCK_SOLID[id]) continue;
          const qx = Math.min(Math.max(cx, vx), vx + 1);
          const qy = Math.min(Math.max(cy, vy), vy + 1);
          const qz = Math.min(Math.max(cz, vz), vz + 1);
          let nx = cx - qx, ny = cy - qy, nz = cz - qz;
          const d2 = nx * nx + ny * ny + nz * nz;
          if (d2 >= 0.25) continue;
          let pen: number;
          if (d2 < 1e-10) {
            // 구의 중심이 칸 안: 가장 가까운 면 쪽으로
            const dxm = cx - (vx + 0.5), dym = cy - (vy + 0.5), dzm = cz - (vz + 0.5);
            const ax = Math.abs(dxm), ay = Math.abs(dym), az = Math.abs(dzm);
            nx = ny = nz = 0;
            if (ax >= ay && ax >= az) nx = dxm >= 0 ? 1 : -1;
            else if (ay >= az) ny = dym >= 0 ? 1 : -1;
            else nz = dzm >= 0 ? 1 : -1;
            pen = 0.5 + (0.5 - Math.max(ax, ay, az));
          } else {
            const d = Math.sqrt(d2);
            nx /= d;
            ny /= d;
            nz /= d;
            pen = 0.5 - d;
          }
          if (pen > bpen) {
            bpen = pen;
            best = 1;
            bx = vx; by = vy; bz = vz;
            bnx = nx; bny = ny; bnz = nz;
          }
        }
    if (best < 0) continue;
    q.dirToWorld(bnx, bny, bnz, ln);
    const k = cells.length;
    cells.push(surf[i], surf[i + 1], surf[i + 2], bx, by, bz);
    out.push({ p, q, px: wx - ln.x * 0.5, py: wy - ln.y * 0.5, pz: wz - ln.z * 0.5, nx: ln.x, ny: ln.y, nz: ln.z, pen: bpen, cp: k, cq: k + 3, vn0: 0, jn: 0 });
  }
}

function relNormalSpeed(c: Contact): number {
  const { p, q } = c;
  const pvx = p.vx + (p.wy * (c.pz - p.z) - p.wz * (c.py - p.y));
  const pvy = p.vy + (p.wz * (c.px - p.x) - p.wx * (c.pz - p.z));
  const pvz = p.vz + (p.wx * (c.py - p.y) - p.wy * (c.px - p.x));
  const qvx = q.vx + (q.wy * (c.pz - q.z) - q.wz * (c.py - q.y));
  const qvy = q.vy + (q.wz * (c.px - q.x) - q.wx * (c.pz - q.z));
  const qvz = q.vz + (q.wx * (c.py - q.y) - q.wy * (c.px - q.x));
  return (pvx - qvx) * c.nx + (pvy - qvy) * c.ny + (pvz - qvz) * c.nz;
}

/**
 * 모든 몸체 쌍의 충돌을 풀고, 충격으로 칸이 부서진 몸체들을 돌려준다
 * (부서져 갈라졌을 수 있으니 호출한 쪽이 splitShip 을 해 준다).
 */
export function collideBodies(ships: Ship[], dt: number): Set<Ship> {
  const hurt = new Set<Ship>();
  const n = ships.length;
  if (n < 2) return hurt;
  for (let a = 0; a < n; a++) {
    const A = ships[a];
    if (A.mass <= 0 || A.solid.length === 0) continue;
    for (let b = a + 1; b < n; b++) {
      const B = ships[b];
      if (B.mass <= 0 || B.solid.length === 0) continue;
      if (A.asleep && B.asleep) continue;
      // 큰 틀의 거리 검사 (몸체 경계 중심 사이)
      A.localToWorld((A.minX + A.maxX + 1) / 2, (A.minY + A.maxY + 1) / 2, (A.minZ + A.maxZ + 1) / 2, lp);
      const ax = lp.x, ay = lp.y, az = lp.z;
      B.localToWorld((B.minX + B.maxX + 1) / 2, (B.minY + B.maxY + 1) / 2, (B.minZ + B.maxZ + 1) / 2, lp);
      if (Math.hypot(ax - lp.x, ay - lp.y, az - lp.z) > A.radius + B.radius) continue;

      const contacts: Contact[] = [];
      const cells: number[] = [];
      gather(A, B, contacts, cells);
      gather(B, A, contacts, cells);
      if (!contacts.length) continue;

      // 잠든 쪽은 고정. 세게 부딪히면 깨운다
      const frozen = new Set<Ship>();
      if (A.asleep) frozen.add(A);
      if (B.asleep) frozen.add(B);
      let fastest = 0;
      for (const c of contacts) {
        c.vn0 = relNormalSpeed(c);
        fastest = Math.min(fastest, c.vn0);
      }
      if (frozen.size && -fastest > WAKE_SPEED) {
        for (const s of frozen) s.wake();
        frozen.clear();
      }
      // 속도를 갖지 못한 채 서로 겹쳐 있는 정지 상태(둘 다 고정)는 건드리지 않는다
      if (frozen.has(A) && frozen.has(B)) continue;

      const beta = 0.2, slop = 0.015, maxBias = 2.5;
      for (let it = 0; it < 6; it++) {
        for (const c of contacts) {
          const { p, q } = c;
          const rpx = c.px - p.x, rpy = c.py - p.y, rpz = c.pz - p.z;
          const rqx = c.px - q.x, rqy = c.py - q.y, rqz = c.pz - q.z;
          const vn = relNormalSpeed(c);
          const bias = Math.min(maxBias, (beta * Math.max(0, c.pen - slop)) / dt);
          const imp = invMass(p, frozen), imq = invMass(q, frozen);
          const k =
            imp + imq +
            (frozen.has(p) ? 0 : angularTerm(p, rpx, rpy, rpz, c.nx, c.ny, c.nz)) +
            (frozen.has(q) ? 0 : angularTerm(q, rqx, rqy, rqz, c.nx, c.ny, c.nz));
          if (k <= 1e-12) continue;
          let dj = (-vn + bias) / k;
          const old = c.jn;
          c.jn = Math.max(0, old + dj);
          dj = c.jn - old;
          if (dj === 0) continue;
          const jx = c.nx * dj, jy = c.ny * dj, jz = c.nz * dj;
          if (!frozen.has(p)) applyImpulse(p, rpx, rpy, rpz, jx, jy, jz);
          if (!frozen.has(q)) applyImpulse(q, rqx, rqy, rqz, -jx, -jy, -jz);
        }
      }
      // 약한 마찰: 접촉면을 따라 미끄러지는 속도를 줄인다
      for (const c of contacts) {
        if (c.jn <= 0) continue;
        const { p, q } = c;
        const rpx = c.px - p.x, rpy = c.py - p.y, rpz = c.pz - p.z;
        const rqx = c.px - q.x, rqy = c.py - q.y, rqz = c.pz - q.z;
        const vnx = p.vx + (p.wy * rpz - p.wz * rpy) - (q.vx + (q.wy * rqz - q.wz * rqy));
        const vny = p.vy + (p.wz * rpx - p.wx * rpz) - (q.vy + (q.wz * rqx - q.wx * rqz));
        const vnz = p.vz + (p.wx * rpy - p.wy * rpx) - (q.vz + (q.wx * rqy - q.wy * rqx));
        const vn = vnx * c.nx + vny * c.ny + vnz * c.nz;
        const tx = vnx - vn * c.nx, ty = vny - vn * c.ny, tz = vnz - vn * c.nz;
        const tm = Math.hypot(tx, ty, tz);
        if (tm < 1e-5) continue;
        const im = invMass(p, frozen) + invMass(q, frozen);
        if (im <= 0) continue;
        const jt = Math.min(CONFIG.ship.friction * c.jn, tm / im) / tm;
        const jx = -tx * jt, jy = -ty * jt, jz = -tz * jt;
        if (!frozen.has(p)) applyImpulse(p, rpx, rpy, rpz, jx, jy, jz);
        if (!frozen.has(q)) applyImpulse(q, rqx, rqy, rqz, -jx, -jy, -jz);
      }

      // 충격 피해: 풀기 전에 빠르게 다가오던 접촉에만. 에너지는 접촉들에 나눠 준다
      const hits = contacts.filter((c) => c.vn0 < -CONFIG.work.impactMinSpeed);
      if (hits.length) {
        let any = false;
        for (const c of hits) {
          const { p, q } = c;
          const rp = Math.hypot(c.px - p.x, c.py - p.y, c.pz - p.z);
          const rq = Math.hypot(c.px - q.x, c.py - q.y, c.pz - q.z);
          const mp = frozen.has(p) ? Infinity : p.mass, mq = frozen.has(q) ? Infinity : q.mass;
          const meff = 1 / (1 / mp + 1 / mq);
          if (!isFinite(meff) || rp < 0 || rq < 0) continue;
          const e = (0.5 * meff * CONFIG.ship.massUnitKg * c.vn0 * c.vn0) / hits.length;
          const idp = p.body.getBlock(cells[c.cp], cells[c.cp + 1], cells[c.cp + 2]);
          const idq = q.body.getBlock(cells[c.cq], cells[c.cq + 1], cells[c.cq + 2]);
          if (idp <= 0 || idq <= 0) continue;
          const bp = MATERIAL[idp]?.brittle ?? 1, bq = MATERIAL[idq]?.brittle ?? 1;
          const sp = bp / (bp + bq);
          if (p.body.addDamage(cells[c.cp], cells[c.cp + 1], cells[c.cp + 2], impactDamage(idp, e * sp)) >= 1 && p.body.setBlock(cells[c.cp], cells[c.cp + 1], cells[c.cp + 2], 0)) {
            hurt.add(p);
            any = true;
          }
          if (q.body.addDamage(cells[c.cq], cells[c.cq + 1], cells[c.cq + 2], impactDamage(idq, e * (1 - sp))) >= 1 && q.body.setBlock(cells[c.cq], cells[c.cq + 1], cells[c.cq + 2], 0)) {
            hurt.add(q);
            any = true;
          }
        }
        if (any) break; // 몸체 모양이 바뀌었으니 이 틱의 나머지 쌍은 다음 틱에
      }
    }
  }
  return hurt;
}
