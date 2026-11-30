/**
 * 블록 아이템 아이콘: 블록을 등각(아이소메트릭)으로 보고 16x16 도트에 찍는다 (마인크래프트의 블록 아이콘처럼 위, 왼쪽, 오른쪽 세 면).
 * 일반 블록은 면 타일을, 모델 블록(수레 상자, 바퀴, 대포 …)은 모델의 상자와 상자 면 타일을 그대로 쓴다.
 * 광선(ray)을 픽셀마다 쏘는 방식이라 별도의 3D 엔진이 필요 없고 서버/테스트에서도 같은 그림이 나온다.
 */
import { Sprite } from '../gameplay/pixelArt';
import { BLOCK_MODEL } from './blockmodels';
import { faceTile } from './blockTiles';
import { TILE, TILES } from './tiles';

const R = [1 / Math.SQRT2, 0, -1 / Math.SQRT2];
const U = [-1 / Math.sqrt(6), 2 / Math.sqrt(6), -1 / Math.sqrt(6)];
const DIR = [-1 / Math.sqrt(3), -1 / Math.sqrt(3), -1 / Math.sqrt(3)];
/** 면 밝기: 오른쪽(+x) 어둡게, 왼쪽(+z) 중간, 위(+y) 밝게 */
const SHADE = [0.68, 0.7, 1.0, 0.5, 0.86, 0.6];
/** 아이콘에 그림이 차지하는 크기 (도트) */
const FIT = 14;

interface IconBox {
  lo: [number, number, number];
  hi: [number, number, number];
  /** 면(0 +x, 2 +y, 4 +z)마다 타일 */
  tiles: [number, number, number, number, number, number];
  /** 모델 상자면은 블록 안 좌표를, 일반 블록은 면 0~1 좌표를 그대로 쓴다 */
  model: boolean;
}

function boxesOf(id: number): IconBox[] {
  const model = BLOCK_MODEL[id];
  if (model) return model.map((b) => ({ lo: [b.x0 / 16, b.y0 / 16, b.z0 / 16], hi: [b.x1 / 16, b.y1 / 16, b.z1 / 16], tiles: b.tiles, model: true }));
  const t = (f: number) => faceTile(id, f, 0, 0, 0);
  return [{ lo: [0, 0, 0], hi: [1, 1, 1], tiles: [t(0), t(1), t(2), t(3), t(4), t(5)], model: false }];
}

const cache = new Map<number, Sprite>();

export function blockIcon(id: number): Sprite {
  const hit = cache.get(id);
  if (hit) return hit;
  const boxes = boxesOf(id);
  const s = new Sprite();
  // 그림이 작거나 칸 밖으로 나온 블록(손잡이, 바퀴 …)은 보이는 범위에 맞춰 크기와 가운데를 잡는다
  let rmin = Infinity, rmax = -Infinity, umin = Infinity, umax = -Infinity;
  for (const b of boxes)
    for (let k = 0; k < 8; k++) {
      const q = [k & 1 ? b.hi[0] : b.lo[0], k & 2 ? b.hi[1] : b.lo[1], k & 4 ? b.hi[2] : b.lo[2]];
      const rr = q[0] * R[0] + q[1] * R[1] + q[2] * R[2], uu = q[0] * U[0] + q[1] * U[1] + q[2] * U[2];
      rmin = Math.min(rmin, rr); rmax = Math.max(rmax, rr); umin = Math.min(umin, uu); umax = Math.max(umax, uu);
    }
  const STEP = Math.min(0.14, Math.max((rmax - rmin) / FIT, (umax - umin) / FIT, 0.06));
  const cr = (rmin + rmax) / 2 - (0.5 * (R[0] + R[1] + R[2])), cu = (umin + umax) / 2 - 0.5 * (U[0] + U[1] + U[2]);
  for (let py = 0; py < 16; py++)
    for (let px = 0; px < 16; px++) {
      const sx = (px + 0.5 - 8) * STEP + cr, sy = (8 - (py + 0.5)) * STEP + cu;
      const o = [0.5 + sx * R[0] + sy * U[0] - 4 * DIR[0], 0.5 + sx * R[1] + sy * U[1] - 4 * DIR[1], 0.5 + sx * R[2] + sy * U[2] - 4 * DIR[2]];
      let bestT = Infinity, bestColor = -1;
      for (const b of boxes) {
        let t0 = -Infinity, t1 = Infinity, axis = 0;
        for (let a = 0; a < 3; a++) {
          const ta = (b.lo[a] - o[a]) / DIR[a], tb = (b.hi[a] - o[a]) / DIR[a];
          const near = Math.min(ta, tb), far = Math.max(ta, tb);
          if (near > t0) { t0 = near; axis = a; }
          if (far < t1) t1 = far;
        }
        if (t0 > t1 || t0 >= bestT) continue;
        const p = [o[0] + DIR[0] * t0, o[1] + DIR[1] * t0, o[2] + DIR[2] * t0];
        const face = axis * 2; // 보이는 면: x → +x(0), y → +y(2), z → +z(4)
        let lu: number, lv: number;
        if (b.model) {
          lu = axis === 0 ? p[2] : p[0];
          lv = axis === 1 ? p[2] : p[1];
        } else {
          const w = [b.hi[0] - b.lo[0], b.hi[1] - b.lo[1], b.hi[2] - b.lo[2]];
          lu = (axis === 0 ? p[2] - b.lo[2] : p[0] - b.lo[0]) / (axis === 0 ? w[2] : w[0]);
          lv = (axis === 1 ? p[2] - b.lo[2] : p[1] - b.lo[1]) / (axis === 1 ? w[2] : w[1]);
        }
        const tx = Math.min(TILE - 1, Math.max(0, Math.floor(lu * TILE))), ty = Math.min(TILE - 1, Math.max(0, Math.floor((1 - lv) * TILE)));
        const tile = TILES[b.tiles[face]];
        const i = (ty * TILE + tx) * 4;
        if (!tile.data[i + 3]) continue;
        const k = SHADE[face];
        const f = (v: number) => Math.min(255, Math.round(v * k));
        bestT = t0;
        bestColor = (f(tile.data[i]) << 16) | (f(tile.data[i + 1]) << 8) | f(tile.data[i + 2]);
      }
      if (bestColor >= 0) s.set(px, py, bestColor);
    }
  cache.set(id, s);
  return s;
}
