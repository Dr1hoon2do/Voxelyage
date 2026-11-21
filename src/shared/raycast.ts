export interface RayHit {
  /** 맞은 블록 좌표 */
  x: number;
  y: number;
  z: number;
  /** 맞은 면의 법선 (설치 위치 = 블록 + 법선) */
  nx: number;
  ny: number;
  nz: number;
  dist: number;
}

/**
 * Amanatides–Woo 복셀 순회. dir은 정규화되어 있어야 한다.
 * 선박(로컬 좌표) 위에서도 그대로 쓸 수 있도록 isSolid를 콜백으로 받는다.
 */
export function raycastVoxels(
  isSolid: (x: number, y: number, z: number) => boolean,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
): RayHit | null {
  let x = Math.floor(ox);
  let y = Math.floor(oy);
  let z = Math.floor(oz);
  if (isSolid(x, y, z)) return { x, y, z, nx: 0, ny: 0, nz: 0, dist: 0 };

  const stepX = Math.sign(dx);
  const stepY = Math.sign(dy);
  const stepZ = Math.sign(dz);
  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;
  let tMaxX = dx > 0 ? (x + 1 - ox) / dx : dx < 0 ? (ox - x) / -dx : Infinity;
  let tMaxY = dy > 0 ? (y + 1 - oy) / dy : dy < 0 ? (oy - y) / -dy : Infinity;
  let tMaxZ = dz > 0 ? (z + 1 - oz) / dz : dz < 0 ? (oz - z) / -dz : Infinity;

  for (;;) {
    let t: number;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      t = tMaxX;
      if (t > maxDist) return null;
      x += stepX;
      tMaxX += tDeltaX;
      nx = -stepX;
    } else if (tMaxY < tMaxZ) {
      t = tMaxY;
      if (t > maxDist) return null;
      y += stepY;
      tMaxY += tDeltaY;
      ny = -stepY;
    } else {
      t = tMaxZ;
      if (t > maxDist) return null;
      z += stepZ;
      tMaxZ += tDeltaZ;
      nz = -stepZ;
    }
    if (isSolid(x, y, z)) return { x, y, z, nx, ny, nz, dist: t };
  }
}
