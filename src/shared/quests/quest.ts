/**
 * 의뢰(Quest) 데이터와 종류. 의뢰는 저장되는 순수 데이터이고, 만들고 진행하는 규칙은 QuestSystem 이 가진다.
 *   delivery  화물을 받아 다른 항구의 상인에게 전한다
 *   bounty    해적 선원을 n명 쓰러뜨린다
 *   explore   멀리 있는 항구에 가 본다
 */
export type QuestKind = 'delivery' | 'bounty' | 'explore';

export interface QuestReward {
  coins: number;
  /** 상인 길드 평판 */
  rep: number;
}

export interface QuestData {
  id: string;
  kind: QuestKind;
  title: string;
  desc: string;
  reward: QuestReward;
  /** 배달: 화물과 도착 항구 */
  cargo?: { item: number; n: number };
  /** 배달·탐험의 목적지 (항구 표식과 좌표, 이름) */
  dest?: { key: string; x: number; z: number; name: string };
  /** 현상금: 목표 처치 수와 지금까지 */
  kills?: { need: number; done: number };
}
