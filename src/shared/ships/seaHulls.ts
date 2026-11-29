/**
 * 바다 NPC 배의 선체 설계 9종 (소형, 중형, 대형 각 3종). 설계마다 길이와 폭의 모양, 돛대, 대포, 노가 다르다.
 * 선수는 -z, 갑판 윗면은 y 3 (시작 선박 buildSloop 과 같은 규칙): 바닥(y0)과 옆판(y1)은 빈 선창이고 갑판(y2) 위로 방현재가 둘린다.
 * 선원 수, 무기, 성향 비율 같은 사람 쪽 규칙은 seaFleet.ts 에 있다.
 */
import { Block } from '../world/blocks';
import type { Ship } from './ship';

export type HullSize = 'small' | 'medium' | 'large';

export interface HullMast {
  /** 돛대의 z. 돛은 한 칸 앞(z - 1)에 걸린다 */
  z: number;
  /** 돛대 맨 윗칸 y */
  top: number;
  /** 돛 반폭 (칸) */
  sw: number;
}

export interface HullDesign {
  id: string;
  name: string;
  size: HullSize;
  /** 행(z)마다 반폭. 길이 = half.length */
  half: number[];
  /** 갑판과 선체를 이루는 판자 블록 */
  planks: number;
  masts: HullMast[];
  /** 양현에 대포를 놓을 행 (z): 한 행에 좌우 한 문씩. 중형은 2문, 대형은 4문 이상 */
  cannonRows: number[];
  /** 양현에 노를 놓을 행 (z) */
  oarRows: number[];
  /** 방현재 높이 (칸) */
  bulwark: number;
  /** 선체가 둘인 쌍동선 */
  twin?: boolean;
}

const rows = (...runs: [number, number][]): number[] => runs.flatMap(([n, w]) => new Array<number>(n).fill(w));

export const HULLS: HullDesign[] = [
  // 소형: 선원 2~3명이 모는 배, 대포 없음
  { id: 'dugout', name: '쪽배', size: 'small', half: rows([1, 0], [7, 1], [1, 0]), planks: Block.BambooPlanks, masts: [{ z: 4, top: 7, sw: 1 }], cannonRows: [], oarRows: [3, 6], bulwark: 1 },
  { id: 'dinghy', name: '작은 돛배', size: 'small', half: rows([1, 0], [1, 1], [6, 2], [1, 1]), planks: Block.PinePlanks, masts: [{ z: 4, top: 8, sw: 2 }], cannonRows: [], oarRows: [4, 6], bulwark: 1 },
  { id: 'fisher', name: '어선', size: 'small', half: rows([1, 1], [1, 2], [7, 3], [1, 2]), planks: Block.Planks, masts: [{ z: 4, top: 8, sw: 2 }], cannonRows: [], oarRows: [5, 7], bulwark: 1 },
  // 중형: 선원 4~5명, 대포 2문
  { id: 'sloop', name: '슬루프', size: 'medium', half: rows([1, 0], [1, 1], [1, 2], [8, 3], [2, 2]), planks: Block.Planks, masts: [{ z: 6, top: 10, sw: 3 }], cannonRows: [8], oarRows: [5, 9], bulwark: 1 },
  { id: 'brigantine', name: '브리건틴', size: 'medium', half: rows([1, 0], [1, 1], [2, 2], [3, 3], [8, 4], [2, 3], [1, 2]), planks: Block.OakPlanks, masts: [{ z: 6, top: 11, sw: 3 }, { z: 12, top: 10, sw: 4 }], cannonRows: [9], oarRows: [8], bulwark: 2 },
  { id: 'catamaran', name: '쌍동선', size: 'medium', half: rows([1, 2], [1, 3], [2, 4], [8, 4], [1, 3], [1, 2]), planks: Block.PinePlanks, masts: [{ z: 6, top: 10, sw: 3 }], cannonRows: [8], oarRows: [6], bulwark: 1, twin: true },
  // 대형: 선원 8~12명, 대포 4문 이상
  { id: 'galleon', name: '갤리온', size: 'large', half: rows([1, 0], [1, 1], [2, 2], [3, 3], [3, 4], [8, 5], [2, 4], [1, 3]), planks: Block.OakPlanks, masts: [{ z: 6, top: 14, sw: 4 }, { z: 12, top: 16, sw: 5 }, { z: 16, top: 13, sw: 4 }], cannonRows: [9, 13, 16], oarRows: [], bulwark: 2 },
  { id: 'frigate', name: '프리깃', size: 'large', half: rows([1, 0], [1, 1], [2, 2], [14, 4], [3, 3], [2, 2], [1, 1]), planks: Block.Planks, masts: [{ z: 7, top: 13, sw: 3 }, { z: 13, top: 15, sw: 4 }, { z: 19, top: 12, sw: 3 }], cannonRows: [9, 13, 17], oarRows: [], bulwark: 2 },
  { id: 'galley', name: '전투 갤리', size: 'large', half: rows([1, 0], [1, 1], [2, 2], [14, 3], [2, 2], [1, 1]), planks: Block.PinePlanks, masts: [{ z: 8, top: 12, sw: 3 }, { z: 15, top: 11, sw: 3 }], cannonRows: [11, 15], oarRows: [6, 8, 10, 12, 14, 16, 18], bulwark: 1 },
];

export const HULL_BY_ID: Record<string, HullDesign> = Object.fromEntries(HULLS.map((h) => [h.id, h]));
export const hullsOf = (size: HullSize): HullDesign[] => HULLS.filter((h) => h.size === size);

/** 설계대로 선체와 돛대, 돛, 대포, 노, 닻, 조타륜, 방향타를 배에 놓는다 */
export function buildHull(ship: Ship, d: HullDesign): void {
  const set = (x: number, y: number, z: number, id: number) => ship.body.setBlock(x, y, z, id);
  const L = d.half.length;
  const cx = Math.max(...d.half);
  const ballastFrom = Math.round(L * 0.27);
  const gapRow = Math.round(L * 0.55);
  for (let z = 0; z < L; z++) {
    const w = d.half[z];
    for (let x = cx - w; x <= cx + w; x++) {
      const off = Math.abs(x - cx);
      const edge = x === cx - w || x === cx + w || z === 0 || z === L - 1;
      // 선체(쌍동선은 양쪽 폭 3칸짜리 선체 둘, 가운데는 물)
      const hullCell = !d.twin || off >= w - 2;
      if (hullCell && z > 0 && off <= Math.max(0, w - 1) + (d.twin ? 1 : 0)) {
        const ballast = d.twin ? off === w - 1 && z >= ballastFrom && z <= L - 2 : x === cx && z >= ballastFrom && z <= L - 2;
        set(x, 0, z, ballast ? Block.Stone : d.planks);
      }
      if (hullCell && (edge || (d.twin && (off === w || off === w - 2)))) set(x, 1, z, d.planks);
      set(x, 2, z, d.planks);
      const gap = z === gapRow && (x === cx - w || x === cx + w);
      if (edge && !gap) for (let k = 0; k < d.bulwark; k++) set(x, 3 + k, z, d.planks);
    }
  }
  // 돛대와 사각돛 (돛대마다 한 폭)
  d.masts.forEach((m, i) => {
    for (let y = 3; y <= m.top; y++) set(cx, y, m.z, Block.Log);
    const sw = Math.min(m.sw, d.half[m.z - 1]);
    for (let y = 5; y < m.top; y++) for (let x = cx - sw; x <= cx + sw; x++) set(x, y, m.z - 1, Block.Sail);
    set(cx, m.top + 1, m.z, Block.Lamp);
    if (i === 0) set(cx, m.top + 2, m.z, Block.Vane);
  });
  // 노
  for (const z of d.oarRows) for (const sgn of [-1, 1]) set(cx + sgn * d.half[z], 3, z, Block.Oar);
  // 대포: 양현 방현재 안쪽 갑판
  for (const z of d.cannonRows) for (const sgn of [-1, 1]) set(cx + sgn * Math.max(1, d.half[z] - 1), 3, z, Block.Cannon);
  // 뱃머리 닻, 선미 방향타와 조타륜, 등불
  set(cx, 3, 1, Block.Anchor);
  set(cx, 0, L, Block.Rudder);
  set(cx, 1, L, Block.Rudder);
  const helmZ = L - 3;
  set(d.half[helmZ] >= 2 ? cx + 1 : cx, 3, helmZ, Block.Helm);
  for (const sgn of [-1, 1]) set(cx + sgn * d.half[L - 1], 4, L - 1, Block.Lamp);
  ship.refresh();
}
