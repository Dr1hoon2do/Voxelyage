import soldierBin from '../../assets/gz/Soldier.glb.gz';
import xbotBin from '../../assets/gz/Xbot.glb.gz';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as THREE from 'three';

/* ------------------------------ 에셋 ------------------------------ */
export const MODELS = {};
export async function gunzip(u8) {
  const st = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(st).arrayBuffer();
}
export async function loadModel(key, bin) {
  const buf = await gunzip(bin);
  return new Promise((res, rej) => {
    new GLTFLoader().parse(buf, '', (gltf) => {
      gltf.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const clips = {};
      for (const c of gltf.animations) { const k = c.name.toLowerCase(); clips[k] = c; }
      const wp = (n) => { const o = gltf.scene.getObjectByName(n); return o ? o.getWorldPosition(new THREE.Vector3()) : null; };
      const ra = wp('mixamorigRightArm'), la = wp('mixamorigLeftArm');
      // 캐릭터의 오른팔이 +x 쪽이면 모델이 -z 를 보고 있다 → 게임(+z 정면)에 맞게 뒤집는다
      MODELS[key] = { scene: gltf.scene, clips, height: box.max.y - box.min.y, minY: box.min.y, flip: !!(ra && la && ra.x > la.x) };
      res();
    }, rej);
  });
}

/* 기본 모델(병사/로봇) 로드: 영웅·미니언 리그의 원본 */
export async function loadCoreModels() {
  await Promise.all([loadModel('soldier', soldierBin), loadModel('xbot', xbotBin)]);
}
