/**
 * 선박 만들기
 *  - buildSloop: 시작 선박 설계도 (선수 = -z)
 *  - assembleShip: 월드에 지어 둔 구조물(조타륜에 이어진 craft 블록)을 하나의 선박으로 조립한다
 */
import { BLOCK_BASE, BLOCK_CRAFT, Block } from '../world/blocks';
import { isHelm } from '../world/blockmodels';
import { CONFIG } from '../core/config';
import { Ship } from './ship';
import type { World } from '../world/world';

/** 시작 선박의 주요 위치 (로컬 좌표) */
export const SLOOP = {
  width: 7,
  length: 11,
  /** 조타륜은 중심에서 우현 쪽으로 한 칸 비켜 놓아, 바퀴 뒤에 선 조타수의 정면을 돛대가 가리지 않는다. 선수(북)를 본다 */
  helm: [4, 3, 8] as const,
  /** 갑판에 설 자리 (발 위치): 조타륜 바로 뒤 */
  stand: [4.5, 3.02, 9.5] as const,
};

/**
 * 시작 선박: 폭 7 × 길이 11, 갑판 윗면 = y 3, 돛대 높이 y 10.
 * 선체 아래층(y0 바닥, y1 옆판)은 속이 빈 선창이라 부력을 만들고, 갑판(y2) 위로 방현재(y3)가 둘린다.
 * 용골 한가운데는 돌 밸러스트로 무게중심을 낮춰 돛을 펴도 뒤집히지 않게 했다.
 * 중앙 양현(z=6)은 방현재를 비워 물에서 기어오를 수 있게 했다.
 */
export function buildSloop(ship: Ship): void {
  const set = (x: number, y: number, z: number, id: number) => ship.body.setBlock(x, y, z, id);
  const L = SLOOP.length;
  const cx = 3;
  const half = [0, 1, 2, 3, 3, 3, 3, 3, 3, 3, 2]; // 행(z)별 반폭
  for (let z = 0; z < L; z++) {
    const w = half[z];
    for (let x = cx - w; x <= cx + w; x++) {
      const edge = x === cx - w || x === cx + w || z === 0 || z === L - 1;
      // 용골: 바닥은 한 칸 좁게. 가운데 줄(z 3~9)은 돌 밸러스트
      if (z > 0 && Math.abs(x - cx) <= Math.max(0, w - 1)) set(x, 0, z, x === cx && z >= 3 && z <= 9 ? Block.Stone : Block.Planks);
      if (edge) set(x, 1, z, Block.Planks); // 선창 옆판
      set(x, 2, z, Block.Planks); // 갑판
      const gap = z === 6 && (x === cx - w || x === cx + w);
      if (edge && !gap) set(x, 3, z, Block.Planks); // 방현재
    }
  }
  // 돛대(통나무)와 사각돛
  for (let y = 3; y <= 10; y++) set(cx, y, 5, Block.Log);
  for (let y = 5; y <= 9; y++) for (let x = 0; x <= 6; x++) set(x, y, 4, Block.Sail);
  set(cx, 11, 5, Block.Lamp);
  set(cx, 12, 5, Block.Vane); // 맨 위 풍향계
  // 선미 뒤의 방향타 (물에 잠기는 두 칸). 조타륜을 돌리면 이것이 물을 옆으로 민다
  set(cx, 0, L, Block.Rudder);
  set(cx, 1, L, Block.Rudder);
  // 노: 양현 방현재 자리에 둘씩 (우클릭해 잡고 W/S 로 젓는다)
  for (const x of [0, 6]) for (const z of [4, 7]) set(x, 3, z, Block.Oar);
  // 뱃머리 갑판의 닻 (우클릭하면 내리고 올린다)
  set(cx, 3, 1, Block.Anchor);
  // 조타륜과 선미 등불
  set(SLOOP.helm[0], SLOOP.helm[1], SLOOP.helm[2], Block.Helm);
  set(1, 4, 10, Block.Lamp);
  set(5, 4, 10, Block.Lamp);
}

/** (x,y,z) 에서 26방향으로 이어진 craft 블록 덩어리의 크기와 바퀴 수 (조립 전에 미리 본다) */
export function groupInfo(world: World, x0: number, y0: number, z0: number): { count: number; wheels: number } {
  const seen = new Set<number>();
  const keyOf = (x: number, y: number, z: number) => ((x + 4096) * 8192 + (y + 4096)) * 8192 + (z + 4096);
  const stack: number[] = [x0, y0, z0];
  seen.add(keyOf(x0, y0, z0));
  let count = 0, wheels = 0;
  while (stack.length && count <= CONFIG.ship.assembleMax) {
    const z = stack.pop()!, y = stack.pop()!, x = stack.pop()!;
    count++;
    if (BLOCK_BASE[world.getBlock(x, y, z)] === Block.CartWheel) wheels++;
    for (let dz = -1; dz <= 1; dz++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy && !dz) continue;
          const k = keyOf(x + dx, y + dy, z + dz);
          if (seen.has(k)) continue;
          const b = world.getBlock(x + dx, y + dy, z + dz);
          if (b <= 0 || !BLOCK_CRAFT[b]) continue;
          seen.add(k);
          stack.push(x + dx, y + dy, z + dz);
        }
  }
  return { count, wheels };
}

/**
 * (hx,hy,hz) 의 조타륜에 26방향으로 이어진 craft 블록을 모아 선박으로 만든다.
 * 블록은 월드에서 사라지고, 선박은 그 자리에 그대로 놓인다. 실패하면 null.
 */
export function assembleShip(world: World, id: number, hx: number, hy: number, hz: number): Ship | null {
  const origin = world.getBlock(hx, hy, hz);
  const ob = BLOCK_BASE[origin];
  if (!isHelm(origin) && ob !== Block.CartHandle && ob !== Block.CartWheel) return null; // 조타륜(배), 수레 손잡이, 바퀴(바퀴 달린 구조물)가 조립의 기준 칸이다
  const found: number[] = [];
  const seen = new Set<number>();
  const keyOf = (x: number, y: number, z: number) => ((x + 4096) * 8192 + (y + 4096)) * 8192 + (z + 4096);
  const stack: number[] = [hx, hy, hz];
  seen.add(keyOf(hx, hy, hz));
  while (stack.length) {
    const z = stack.pop()!, y = stack.pop()!, x = stack.pop()!;
    found.push(x, y, z);
    if (found.length / 3 > CONFIG.ship.assembleMax) return null;
    for (let dz = -1; dz <= 1; dz++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy && !dz) continue;
          const nx = x + dx, ny = y + dy, nz = z + dz;
          const k = keyOf(nx, ny, nz);
          if (seen.has(k)) continue;
          const b = world.getBlock(nx, ny, nz);
          if (b <= 0 || !BLOCK_CRAFT[b]) continue;
          seen.add(k);
          stack.push(nx, ny, nz);
        }
  }

  const ship = new Ship(id);
  // 조타륜 칸이 로컬 (0,0,0) 이 되도록 옮긴다
  for (let i = 0; i < found.length; i += 3) {
    const [x, y, z] = [found[i], found[i + 1], found[i + 2]];
    ship.body.setBlock(x - hx, y - hy, z - hz, world.getBlock(x, y, z));
    const dmg = world.getDamage(x, y, z);
    if (dmg > 0) ship.body.addDamage(x - hx, y - hy, z - hz, dmg); // 누적 피해도 그대로 가져간다
    world.moveState(x, y, z, ship.body, x - hx, y - hy, z - hz); // 내용물이 있는 블록의 상태도 함께
  }
  for (let i = 0; i < found.length; i += 3) world.setBlock(found[i], found[i + 1], found[i + 2], Block.Air);
  ship.placeAt(hx, hy, hz);
  return ship;
}

/**
 * 월드의 칸 목록([x,y,z,...])을 떼어 내 하나의 잔해 선박으로 만든다 (구조 붕괴).
 * 블록과 누적 피해가 함께 옮겨지고, 월드에서는 사라진다. 첫 칸이 로컬 원점이다.
 */
export function extractBody(world: World, flat: number[], id: number): Ship {
  const ship = new Ship(id);
  const ox = flat[0], oy = flat[1], oz = flat[2];
  for (let i = 0; i < flat.length; i += 3) {
    const x = flat[i], y = flat[i + 1], z = flat[i + 2];
    ship.body.setBlock(x - ox, y - oy, z - oz, world.getBlock(x, y, z));
    const dmg = world.getDamage(x, y, z);
    if (dmg > 0) ship.body.addDamage(x - ox, y - oy, z - oz, dmg);
    world.moveState(x, y, z, ship.body, x - ox, y - oy, z - oz);
  }
  for (let i = 0; i < flat.length; i += 3) world.setBlock(flat[i], flat[i + 1], flat[i + 2], Block.Air);
  ship.debris = true;
  ship.placeAt(ox, oy, oz);
  return ship;
}
