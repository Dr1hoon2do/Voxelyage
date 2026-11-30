/**
 * 아이템 모양 만들기: 바닥에 떨어진 아이템과 손에 든 아이템이 쓰는 3D 모양.
 *  - 블록 아이템은 그 블록 그대로 (타일 아틀라스를 입힌 작은 블록)
 *  - 그 밖의 아이템은 16x16 아이콘을 두께를 줘서 세운 복셀 (도트 하나가 상자 하나만큼 도드라진다)
 * 모양은 아이템마다 한 번만 만들고 나눠 쓴다.
 */
import * as THREE from 'three';
import { baseOf } from '../../shared/gameplay/batch';
import { hasItemSprite, type IconOpts } from '../../shared/gameplay/content/icons';
import { itemIcon } from '../../shared/gameplay/itemIcons';
import { ITEMS } from '../../shared/gameplay/itemRegistry';
import { ICON, type Sprite } from '../../shared/gameplay/pixelArt';
import { meshChunk } from '../../shared/world/mesher';
import { World } from '../../shared/world/world';
import { buildAtlasTexture } from './atlas';

let atlasMat: THREE.MeshBasicMaterial | null = null;
let spriteMat: THREE.MeshBasicMaterial | null = null;

export const blockItemMaterial = (): THREE.MeshBasicMaterial => (atlasMat ??= new THREE.MeshBasicMaterial({ vertexColors: true, map: buildAtlasTexture() }));
export const spriteItemMaterial = (): THREE.MeshBasicMaterial => (spriteMat ??= new THREE.MeshBasicMaterial({ vertexColors: true }));

const lin = (v: number): number => {
  v /= 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};

/** 아이콘을 두께 depth(도트)만큼 내민 모양. 가로 한 변이 size(m). 앞은 +z. 면 밝기: 앞 1, 옆 0.75, 위 1.1, 아래 0.6, 뒤 0.7 */
export function extrudeSprite(sprite: Sprite, size: number, depth = 2): THREE.BufferGeometry {
  const P: number[] = [], C: number[] = [], I: number[] = [];
  const px = size / ICON, dz = (depth * px) / 2;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= ICON || y >= ICON ? 0 : sprite.data[(y * ICON + x) * 4 + 3]);
  const quad = (a: number[], b: number[], c: number[], d: number[], rgb: number[], k: number) => {
    const n = P.length / 3;
    for (const v of [a, b, c, d]) P.push(v[0], v[1], v[2]);
    for (let i = 0; i < 4; i++) C.push(rgb[0] * k, rgb[1] * k, rgb[2] * k);
    I.push(n, n + 1, n + 2, n, n + 2, n + 3);
  };
  for (let y = 0; y < ICON; y++)
    for (let x = 0; x < ICON; x++) {
      if (!at(x, y)) continue;
      const i = (y * ICON + x) * 4;
      const rgb = [lin(sprite.data[i]), lin(sprite.data[i + 1]), lin(sprite.data[i + 2])];
      const x0 = (x - ICON / 2) * px, x1 = x0 + px, y1 = (ICON / 2 - y) * px, y0 = y1 - px;
      quad([x0, y0, dz], [x1, y0, dz], [x1, y1, dz], [x0, y1, dz], rgb, 1); // 앞
      quad([x1, y0, -dz], [x0, y0, -dz], [x0, y1, -dz], [x1, y1, -dz], rgb, 0.7); // 뒤
      if (!at(x, y - 1)) quad([x0, y1, dz], [x1, y1, dz], [x1, y1, -dz], [x0, y1, -dz], rgb, 1.1); // 위
      if (!at(x, y + 1)) quad([x0, y0, -dz], [x1, y0, -dz], [x1, y0, dz], [x0, y0, dz], rgb, 0.6); // 아래
      if (!at(x - 1, y)) quad([x0, y0, -dz], [x0, y0, dz], [x0, y1, dz], [x0, y1, -dz], rgb, 0.75); // 왼쪽
      if (!at(x + 1, y)) quad([x1, y0, dz], [x1, y0, -dz], [x1, y1, -dz], [x1, y1, dz], rgb, 0.75); // 오른쪽
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(C), 3));
  g.setIndex(I);
  g.computeBoundingSphere();
  return g;
}

/** 블록 하나를 한 칸 크기(size m)로: 블록 메시를 그대로 쓰므로 면 타일과 모델이 월드에서와 같다. 가운데가 원점 */
export function blockItemGeometry(blockId: number, size: number): THREE.BufferGeometry {
  const w = new World({ createOnSet: true, missing: 0, bounded: false });
  w.setBlock(8, 8, 8, blockId);
  const m = meshChunk(w, w.chunks.values().next().value!).solid;
  const g = new THREE.BufferGeometry();
  if (!m) return g;
  const pos = new Float32Array(m.positions.length);
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] = (m.positions[i] - 8.5) * size;
    pos[i + 1] = (m.positions[i + 1] - 8.5) * size;
    pos[i + 2] = (m.positions[i + 2] - 8.5) * size;
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(m.colors, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(m.uvs!, 2));
  g.setIndex(new THREE.BufferAttribute(m.indices, 1));
  g.computeBoundingSphere();
  return g;
}

/** 이 아이템이 블록 모양으로 그려지는가 (그림이 따로 있는 아이템은 그림으로) */
export const isBlockShaped = (item: number): boolean => {
  const d = ITEMS[baseOf(item)];
  return d?.block !== undefined && !hasItemSprite(baseOf(item));
};

const cache = new Map<string, { geo: THREE.BufferGeometry; block: boolean }>();

/** 아이템의 3D 모양. size: 한 변 길이(m). 같은 아이템은 모양을 나눠 쓴다 */
export function itemShape(item: number, size: number, opts?: IconOpts, depth = 2): { geo: THREE.BufferGeometry; block: boolean } {
  const id = baseOf(item);
  const key = `${id}:${size}:${depth}:${opts ? `${opts.head}:${opts.handle}:${opts.lash}` : ''}`;
  let hit = cache.get(key);
  if (!hit) {
    const def = ITEMS[id];
    hit = isBlockShaped(id) ? { geo: blockItemGeometry(def.block!, size * 0.85), block: true } : { geo: extrudeSprite(itemIcon(id, opts), size, depth), block: false };
    cache.set(key, hit);
  }
  return hit;
}

export function itemMesh(item: number, size: number, opts?: IconOpts, depth = 2): THREE.Mesh {
  const s = itemShape(item, size, opts, depth);
  const m = new THREE.Mesh(s.geo, s.block ? blockItemMaterial() : spriteItemMaterial());
  m.userData.block = s.block;
  return m;
}
