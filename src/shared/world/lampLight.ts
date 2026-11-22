/**
 * 등불 빛: 광원 블록(BLOCK_INFO.emissive)이 주변 면을 밝힌다.
 * 메싱할 때 정점마다 가까운 광원까지의 거리로 밝기(glow 0~1)를 계산해 두고, 셰이더가 밤에 그만큼 밝게 보여 준다.
 * 막힌 벽은 보지 않는 단순한 거리 감쇠다 (싸고, 메시 안에 구워지므로 프레임 비용이 없다).
 * 청크마다 자기 광원 목록을 캐시하고, 광원 블록이 바뀌면 setBlock 이 캐시를 비우고 반경 안의 청크를 다시 그리게 한다.
 */
import { BLOCK_INFO } from './blocks';
import { chunkKey, type Chunk, type World } from './world';

/** 빛이 닿는 거리 (블록). 한 청크(16)보다 작아서 이웃 청크의 광원만 보면 된다 */
export const LAMP_RADIUS = 9;

const EMISSIVE = new Uint8Array(256);
BLOCK_INFO.forEach((b, i) => {
  if (b.emissive) EMISSIVE[i] = 1;
});
export const isLightSource = (id: number): boolean => EMISSIVE[id] === 1;

/** 청크 안의 광원 중심들 (월드 좌표, x,y,z 반복). 캐시한다 */
function ownLamps(c: Chunk): number[] {
  if (c.lamps) return c.lamps;
  const out: number[] = [];
  const d = c.data;
  for (let i = 0; i < d.length; i++) {
    if (EMISSIVE[d[i]]) out.push(c.cx * 16 + (i & 15) + 0.5, c.cy * 16 + (i >> 8) + 0.5, c.cz * 16 + ((i >> 4) & 15) + 0.5);
  }
  c.lamps = out;
  return out;
}

/** 이 청크를 비출 수 있는 광원들 (자기와 이웃 26개 청크의 것) */
export function lampsAround(world: World, c: Chunk): number[] {
  const out: number[] = [];
  for (let dy = -1; dy <= 1; dy++)
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const n = dx || dy || dz ? world.chunks.get(chunkKey(c.cx + dx, c.cy + dy, c.cz + dz)) : c;
        if (!n) continue;
        const l = ownLamps(n);
        for (let i = 0; i < l.length; i++) out.push(l[i]);
      }
  return out;
}

/** 정점마다 밝기(0~1)를 계산한다. positions 는 청크 로컬 좌표, 원점은 (ox,oy,oz) */
export function bakeGlow(positions: Float32Array, lamps: readonly number[], ox: number, oy: number, oz: number): Float32Array {
  const n = positions.length / 3;
  const glow = new Float32Array(n);
  if (!lamps.length) return glow;
  const R2 = LAMP_RADIUS * LAMP_RADIUS;
  for (let v = 0; v < n; v++) {
    const x = positions[v * 3] + ox, y = positions[v * 3 + 1] + oy, z = positions[v * 3 + 2] + oz;
    let g = 0;
    for (let i = 0; i < lamps.length; i += 3) {
      const dx = lamps[i] - x, dy = lamps[i + 1] - y, dz = lamps[i + 2] - z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= R2) continue;
      const t = 1 - Math.sqrt(d2) / LAMP_RADIUS;
      const l = t * t;
      if (l > g) g = l;
    }
    glow[v] = g;
  }
  return glow;
}
