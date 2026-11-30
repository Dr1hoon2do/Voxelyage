/**
 * 도트 상자 — 엔티티 모델의 부품. 색 한 가지에 16x16 도트 무늬(질감)를 입힌 상자다.
 * 무늬는 길이 1 칸(= 16 도트)마다 한 번씩 반복되어 블록과 도트 크기가 같다. 눈, 입, 띠 같은 세부는 작은 상자(데칼)를 얹어 그린다.
 * 겹치는 면이 같은 평면에 놓이면 번쩍거리는 깜빡임(z-fighting)이 생기므로, 데칼과 덧입는 부품은 DECAL 만큼 밖으로 띄운다.
 */
import * as THREE from 'three';

/** 모델을 도트(1/16 칸) 단위로 만들 때의 길이 */
export const PX = 1 / 16;
/** 덧입는 상자(데칼, 모자, 머리카락 …)를 그 밑 면에서 띄우는 거리 (칸). 멀리서도 깜빡이지 않을 만큼 */
export const DECAL = 0.022;

let noise: THREE.DataTexture | null = null;

/** 16x16 회색 도트 무늬 (곱해진다): 밝은 점과 어두운 점이 흩어져 있다 */
function noiseTexture(): THREE.DataTexture {
  if (noise) return noise;
  const d = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      const r = ((h ^ (h >>> 16)) >>> 0) / 4294967295;
      const v = r > 0.9 ? 232 : r < 0.14 ? 210 : r < 0.3 ? 222 : 244;
      const i = (y * 16 + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = 255;
    }
  noise = new THREE.DataTexture(d, 16, 16, THREE.RGBAFormat);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = THREE.NearestFilter;
  noise.minFilter = THREE.NearestFilter;
  noise.generateMipmaps = false;
  noise.colorSpace = THREE.SRGBColorSpace;
  noise.needsUpdate = true;
  return noise;
}

/** 엔티티마다 새로 만든다 (맞았을 때 색을 바꿔 번쩍이므로 다른 엔티티와 나누지 않는다) */
export function pixelMaterial(color: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color, map: noiseTexture() });
}

const GEO = new Map<string, THREE.BufferGeometry>();

/** 크기(w,h,d)의 상자 모양. 면마다 무늬가 1 칸 = 16 도트로 반복되도록 UV 를 크기에 맞춰 늘린다. uv: 길이 1 이 몇 칸인가 (도트 단위로 만들면 1/16) */
export function pixelGeometry(w: number, h: number, d: number, uv: number): THREE.BufferGeometry {
  const key = `${w},${h},${d},${uv}`;
  let g = GEO.get(key);
  if (g) return g;
  g = new THREE.BoxGeometry(w, h, d);
  const a = g.getAttribute('uv') as THREE.BufferAttribute;
  // 면 순서: +x -x +y -y +z -z, 면마다 정점 4개
  const dims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++)
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      a.setXY(i, a.getX(i) * dims[f][0] * uv, a.getY(i) * dims[f][1] * uv);
    }
  GEO.set(key, g);
  return g;
}

/**
 * 도트 상자를 parent 에 붙인다. 크기와 위치는 칸 단위(미터)이고, px 가 true 면 도트 단위로 받아 그대로 쓴다 (부모 그룹을 도트 단위로 만든 모델).
 */
export function pbox(parent: THREE.Object3D, color: number, w: number, h: number, d: number, x: number, y: number, z: number, px = false): THREE.Mesh {
  const m = new THREE.Mesh(pixelGeometry(w, h, d, px ? PX : 1), pixelMaterial(color));
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

/** 부품 전체의 재질과 모양을 치운다 (모양은 나눠 쓰므로 재질만) */
export function disposePixels(root: THREE.Object3D): void {
  root.traverse((o) => ((o as THREE.Mesh).material as THREE.Material | undefined)?.dispose());
}
