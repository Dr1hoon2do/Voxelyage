/** 물리 엔진(WASM) 초기화. Sim 을 만들기 전에 한 번 기다려야 한다. */
import RAPIER from '@dimforge/rapier3d-compat';

let ready = false;

export async function initPhysics(): Promise<void> {
  if (ready) return;
  await RAPIER.init();
  ready = true;
}

export const physicsReady = (): boolean => ready;
