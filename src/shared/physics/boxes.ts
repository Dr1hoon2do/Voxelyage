/** 복셀 격자를 직육면체로 합치는 탐욕 병합. 콜라이더 수를 줄여 엔진 비용을 낮춘다. */

/** x0, y0, z0, 크기 x, y, z */
export type Box = [number, number, number, number, number, number];

/**
 * 격자(ids, 크기 w×h×d, 0 = 빈칸)에서 같은 값끼리 직육면체로 합친다.
 * 인덱스 규칙은 x + w*(z + d*y) 이다 (청크 데이터와 같은 순서).
 */
export function mergeBoxes(ids: Uint16Array, w: number, h: number, d: number): Box[] {
  const done = new Uint8Array(ids.length);
  const out: Box[] = [];
  const at = (x: number, y: number, z: number): number => x + w * (z + d * y);
  for (let y = 0; y < h; y++)
    for (let z = 0; z < d; z++)
      for (let x = 0; x < w; x++) {
        const i = at(x, y, z);
        const id = ids[i];
        if (!id || done[i]) continue;
        let dx = 1;
        while (x + dx < w && ids[at(x + dx, y, z)] === id && !done[at(x + dx, y, z)]) dx++;
        let dz = 1;
        grow: while (z + dz < d) {
          for (let k = 0; k < dx; k++) {
            const j = at(x + k, y, z + dz);
            if (ids[j] !== id || done[j]) break grow;
          }
          dz++;
        }
        let dy = 1;
        grow2: while (y + dy < h) {
          for (let m = 0; m < dz; m++)
            for (let k = 0; k < dx; k++) {
              const j = at(x + k, y + dy, z + m);
              if (ids[j] !== id || done[j]) break grow2;
            }
          dy++;
        }
        for (let yy = 0; yy < dy; yy++)
          for (let zz = 0; zz < dz; zz++)
            for (let xx = 0; xx < dx; xx++) done[at(x + xx, y + yy, z + zz)] = 1;
        out.push([x, y, z, dx, dy, dz]);
      }
  return out;
}
