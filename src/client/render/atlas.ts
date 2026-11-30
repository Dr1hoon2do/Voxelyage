/** 블록 타일(shared/world/tiles.ts)을 한 장의 아틀라스 텍스처로 합친다. 도트가 번지지 않게 가까운 점 필터를 쓴다 */
import * as THREE from 'three';
import '../../shared/world/blockTiles';
import { ATLAS_COLS, ATLAS_ROWS, TILE, TILES } from '../../shared/world/tiles';

/** 아틀라스 픽셀 (RGBA). 아이템 아이콘과 입자도 같은 그림에서 색을 얻는다 */
export function atlasPixels(): Uint8Array {
  const W = ATLAS_COLS * TILE, H = ATLAS_ROWS * TILE;
  const data = new Uint8Array(W * H * 4);
  TILES.forEach((t, i) => {
    const ox = (i % ATLAS_COLS) * TILE, oy = Math.floor(i / ATLAS_COLS) * TILE;
    for (let y = 0; y < TILE; y++) data.set(t.data.subarray(y * TILE * 4, (y + 1) * TILE * 4), ((oy + y) * W + ox) * 4);
  });
  return data;
}

export function buildAtlasTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(atlasPixels(), ATLAS_COLS * TILE, ATLAS_ROWS * TILE, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}
