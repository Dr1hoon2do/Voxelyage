import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LodTerrain, lodStep } from '../src/client/render/lodTerrain';
import { WorldGen } from '../src/shared/world/worldgen';

/** 월드 생성기에서 섬이 있는 곳(지표가 해수면 위인 곳)의 청크 좌표 하나를 찾는다 */
function findLand(gen: WorldGen): { x: number; z: number } {
  for (let r = 64; r < 1200; r += 16)
    for (let a = 0; a < 16; a++) {
      const x = Math.round(Math.cos((a / 16) * Math.PI * 2) * r), z = Math.round(Math.sin((a / 16) * Math.PI * 2) * r);
      if (gen.surfaceAt(x, z) > 45) return { x, z };
    }
  throw new Error('섬을 못 찾았다');
}

function drawn(scene: THREE.Scene): number {
  let tris = 0;
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.visible) tris += (m.geometry.index?.count ?? 0) / 3;
  });
  return tris;
}

describe('먼 지형 LOD', () => {
  it('멀수록 샘플 간격이 성기다', () => {
    expect(lodStep(100)).toBe(4);
    expect(lodStep(500)).toBe(8);
    expect(lodStep(900)).toBe(16);
  });

  it('보이는 거리 안의 먼 섬을 그린다. 바다뿐인 곳은 아무것도 그리지 않는다', () => {
    const gen = new WorldGen(1234);
    const land = findLand(gen);
    // 섬 쪽으로 24청크 떨어진 곳에서 본다
    const len = Math.hypot(land.x, land.z) || 1;
    const px = land.x - (land.x / len) * 300, pz = land.z - (land.z / len) * 300;
    const scene = new THREE.Scene();
    const lod = new LodTerrain(scene, gen, new THREE.MeshBasicMaterial());
    lod.setFarChunks(32);
    lod.update(px, pz, Math.floor(px) >> 4, Math.floor(pz) >> 4, 8, 1000);
    expect(lod.tileCount).toBeGreaterThan(20);
    expect(drawn(scene)).toBeGreaterThan(200);
    lod.dispose();
    expect(drawn(scene)).toBe(0);
  });

  it('정밀 청크가 그려지는 구역은 뚫어 둔다', () => {
    const gen = new WorldGen(1234);
    const land = findLand(gen);
    const px = land.x, pz = land.z; // 섬 한가운데에 선다
    const mk = (detail: number) => {
      const scene = new THREE.Scene();
      const lod = new LodTerrain(scene, gen, new THREE.MeshBasicMaterial());
      lod.setFarChunks(24);
      lod.update(px, pz, Math.floor(px) >> 4, Math.floor(pz) >> 4, detail, 1000);
      return drawn(scene);
    };
    expect(mk(8)).toBeLessThan(mk(1) * 0.98); // 정밀 반경이 크면 그만큼 LOD 는 덜 그린다
  });

  it('보이는 거리를 늘리면 타일이 늘고, 줄이면 줄어든다', () => {
    const gen = new WorldGen(1234);
    const scene = new THREE.Scene();
    const lod = new LodTerrain(scene, gen, new THREE.MeshBasicMaterial());
    lod.setFarChunks(24);
    lod.update(0, 0, 0, 0, 8, 1000);
    const a = lod.tileCount;
    lod.setFarChunks(48);
    lod.update(0, 0, 0, 0, 8, 1000);
    const b = lod.tileCount;
    lod.setFarChunks(24);
    lod.update(0, 0, 0, 0, 8, 1000);
    expect(b).toBeGreaterThan(a * 2);
    expect(lod.tileCount).toBe(a);
  });

  it('끄면 안 보이고, 다시 켜면 보인다', () => {
    const gen = new WorldGen(1234);
    const land = findLand(gen);
    const scene = new THREE.Scene();
    const lod = new LodTerrain(scene, gen, new THREE.MeshBasicMaterial());
    lod.setFarChunks(32);
    lod.update(land.x, land.z, Math.floor(land.x) >> 4, Math.floor(land.z) >> 4, 2, 1000);
    expect(drawn(scene)).toBeGreaterThan(0);
    lod.setEnabled(false);
    expect(drawn(scene)).toBe(0);
    lod.setEnabled(true);
    expect(drawn(scene)).toBeGreaterThan(0);
  });
});
