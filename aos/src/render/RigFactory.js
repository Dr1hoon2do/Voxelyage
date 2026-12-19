import { clone as skClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import * as THREE from 'three';
import girlBin from '../../assets/gz/Girl.vrm.gz';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin } from '@pixiv/three-vrm';
import { MODELS, gunzip } from './assets.js';
import { COL } from '../util/constants.js';
import { clamp } from '../util/math.js';
import { Q } from './Renderer.js';
import { HERO_DEFS } from '../heroes/registry.js';

/* ------------------------------ 모델 생성 ------------------------------ */
export const BONES = ['mixamorigSpine1', 'mixamorigSpine2', 'mixamorigRightArm', 'mixamorigRightForeArm', 'mixamorigLeftArm', 'mixamorigLeftForeArm', 'mixamorigHead', 'mixamorigHips', 'mixamorigRightHand'];
/* hero=true 면 항상 그림자를 드리우고, 미니언은 화질 2(높음)에서만 드리운다(스키닝 메시의 그림자 패스 비용이 크다) */
export function makeRig(kind, height, team, tint, hero = false, col = COL[team]) {
  const src = MODELS[kind];
  const obj = skClone(src.scene);
  const s = height / src.height;
  obj.scale.multiplyScalar(s);
  obj.position.y = -src.minY * s;
  const grp = new THREE.Group(); grp.add(obj); if (src.flip) obj.rotation.y = Math.PI;
  const tc = new THREE.Color(col);
  obj.traverse((o) => {
    if (o.isMesh || o.isSkinnedMesh) {
      o.castShadow = hero || Q.level >= 2; o.userData.hero = hero; o.frustumCulled = false;
      const arr = Array.isArray(o.material) ? o.material : [o.material];
      const mapped = arr.map((m) => {
        const c = m.clone();
        if (c.color && !/visor/i.test(c.name)) { c.color.lerp(tc, tint); if (c.emissive) { c.emissive.copy(tc).multiplyScalar(0.12 + tint * 0.25); } }
        if (c.map) c.map.colorSpace = THREE.SRGBColorSpace;
        return c;
      });
      o.material = Array.isArray(o.material) ? mapped : mapped[0];
    }
  });
  const mixer = new THREE.AnimationMixer(obj);
  const acts = {};
  for (const k of ['idle', 'walk', 'run']) if (src.clips[k]) { acts[k] = mixer.clipAction(src.clips[k]); acts[k].play(); acts[k].setEffectiveWeight(k === 'idle' ? 1 : 0); }
  const bones = {};
  for (const b of BONES) bones[b.replace('mixamorig', '')] = obj.getObjectByName(b) || null;
  const rig = { grp, obj, mixer, acts, bones, cur: 'idle', scale: s }; captureRest(rig); return rig;
}
export const REST_BONES = ['RightArm', 'LeftArm', 'Spine1'];
export function captureRest(rg) {
  rg.rest = {}; rg.grp.updateMatrixWorld(true);
  for (const n of REST_BONES) {
    const b = rg.bones[n]; if (!b || !b.parent) continue;
    rg.rest[n] = { Wr: b.getWorldQuaternion(new THREE.Quaternion()), PrInv: b.parent.getWorldQuaternion(new THREE.Quaternion()).invert() };
  }
}
const ANIM_KEYS = ['idle', 'walk', 'run'];
export function setRigAnim(u, speed, dt) {
  const rg = u.rig; if (!rg) return;
  const want = speed < 0.4 ? 'idle' : speed < 3.4 ? 'walk' : 'run';
  const w = rg.w || (rg.w = { idle: 1, walk: 0, run: 0 }), k = Math.min(1, dt * 10);   // 부드러운 가중치 보간 (프레임당 할당 없음)
  for (let i = 0; i < 3; i++) { const n = ANIM_KEYS[i]; w[n] += ((n === want ? 1 : 0) - w[n]) * k; if (rg.acts[n]) rg.acts[n].setEffectiveWeight(w[n]); }
  if (rg.acts.run) rg.acts.run.timeScale = clamp(speed / 5, 0.7, 1.5);
  if (rg.acts.walk) rg.acts.walk.timeScale = clamp(speed / 2.4, 0.8, 1.4);
  rg.mixer.update(dt);
}
export const VRM_MAP = { Hips: 'hips', Spine: 'spine', Spine1: 'chest', Spine2: 'upperChest', Neck: 'neck', Head: 'head', LeftShoulder: 'leftShoulder', LeftArm: 'leftUpperArm', LeftForeArm: 'leftLowerArm', LeftHand: 'leftHand', RightShoulder: 'rightShoulder', RightArm: 'rightUpperArm', RightForeArm: 'rightLowerArm', RightHand: 'rightHand', LeftUpLeg: 'leftUpperLeg', LeftLeg: 'leftLowerLeg', LeftFoot: 'leftFoot', LeftToeBase: 'leftToes', RightUpLeg: 'rightUpperLeg', RightLeg: 'rightLowerLeg', RightFoot: 'rightFoot', RightToeBase: 'rightToes' };
export let girlBuf = null, VRM_CLIPS = null;
export async function loadVrmRaw() {
  if (!girlBuf) girlBuf = await gunzip(girlBin);
  return new Promise((res, rej) => { const l = new GLTFLoader(); l.register((p) => new VRMLoaderPlugin(p)); l.parse(girlBuf.slice(0), '', (g) => res(g.userData.vrm), rej); });
}
/* Mixamo 클립 → VRM 정규화 본으로 리타게팅 (three-vrm 공식 예제와 같은 방식) */
export function retargetClip(clip, src, vrm) {
  const tracks = [], qi = new THREE.Quaternion(), qp = new THREE.Quaternion(), qa = new THREE.Quaternion();
  const mh = src.getObjectByName('mixamorigHips').position.y;
  const vy = vrm.humanoid.getNormalizedBoneNode('hips').getWorldPosition(new THREE.Vector3()).y - vrm.scene.getWorldPosition(new THREE.Vector3()).y;
  const sc = vy / mh;
  for (const t of clip.tracks) {
    const [mn, prop] = t.name.split('.'); const bn = VRM_MAP[mn.replace('mixamorig', '')]; if (!bn) continue;
    const node = vrm.humanoid.getNormalizedBoneNode(bn), mx = src.getObjectByName(mn); if (!node || !mx) continue;
    mx.getWorldQuaternion(qi).invert(); mx.parent.getWorldQuaternion(qp);
    if (prop === 'quaternion') {
      const v = t.values.slice();
      for (let i = 0; i < v.length; i += 4) { qa.fromArray(v, i); qa.premultiply(qp).multiply(qi); qa.toArray(v, i); }
      tracks.push(new THREE.QuaternionKeyframeTrack(node.name + '.quaternion', t.times, v));
    } else if (prop === 'position' && bn === 'hips') {
      tracks.push(new THREE.VectorKeyframeTrack(node.name + '.position', t.times, Array.from(t.values, (v) => v * sc)));
    }
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}
/* 기본 모델 그대로 사용 (외형 개조 없음) */
export function styleGirl(vrm) {
  vrm.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.userData.hero = true; o.frustumCulled = false; } });
}
export async function makeVrmRig(team, height) {
  const vrm = await loadVrmRaw();
  if (!VRM_CLIPS) { VRM_CLIPS = {}; for (const k of ['idle', 'walk', 'run']) VRM_CLIPS[k] = retargetClip(MODELS.xbot.clips[k], MODELS.xbot.scene, vrm); }
  const obj = vrm.scene; obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj), s = height / (box.max.y - box.min.y);
  MODELS.girl = MODELS.girl || { minY: box.min.y, height: box.max.y - box.min.y, clips: {}, scene: null };
  styleGirl(vrm);
  obj.scale.setScalar(s); obj.position.y = -box.min.y * s;
  const grp = new THREE.Group(); grp.add(obj);
  const mixer = new THREE.AnimationMixer(obj), acts = {};
  for (const k of ['idle', 'walk', 'run']) { acts[k] = mixer.clipAction(VRM_CLIPS[k]); acts[k].play(); acts[k].setEffectiveWeight(k === 'idle' ? 1 : 0); }
  const B = (n) => vrm.humanoid.getNormalizedBoneNode(n);
  const bones = { Spine1: B('chest'), Spine2: B('upperChest') || B('chest'), RightArm: B('rightUpperArm'), RightForeArm: B('rightLowerArm'), LeftArm: B('leftUpperArm'), LeftForeArm: B('leftLowerArm'), Head: B('head'), Hips: B('hips'), RightHand: B('rightHand') };
  const rig = { grp, obj, mixer, acts, bones, cur: 'idle', scale: s, vrm }; captureRest(rig); return rig;
}
export async function buildHeroRig(defKey, team) {
  const def = HERO_DEFS[defKey];
  if (def.model === 'girl') return await makeVrmRig(team, 1.82);
  return makeRig(def.model, 1.95, team, def.tint ? 0.55 : 0.12, true, def.tint);
}
