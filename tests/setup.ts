import { initPhysics } from '../src/shared/physics';

// 모든 테스트 전에 물리 엔진(WASM)을 초기화한다
await initPhysics();
