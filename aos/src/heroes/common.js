import { MAX_LV } from '../util/constants.js';

/* ------------------------------ 영웅 정의 ------------------------------
   스킬 순서 = [Q, W, E, R]. 수치 단위: 1 = 100uu(LoL 기준) → 이동속도 335 = 3.35/s, 사거리 550 ≈ 5.5~6.4
   aim: 'self' | 'line'(방향) | 'ground'(지점) | 'dash'(도약, 드래그 세기로 거리 조절) */
export const MAGIC = { type: 'magic' };
export const rk = (arr, r) => arr[Math.max(0, Math.min(arr.length - 1, r - 1))];
export const regenPct = (h) => 0.002 + 0.003 * (h.level - 1) / (MAX_LV - 1);   // 베타 패시브 기본 회복률: 레벨 1 = 0.2%/초 → 레벨 12 = 0.5%/초
