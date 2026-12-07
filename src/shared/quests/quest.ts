/**
 * 의뢰(Quest) 데이터와 종류. 의뢰는 저장되는 순수 데이터이고, 만들고 진행하는 규칙은 QuestSystem 이 가진다.
 *   delivery  화물을 받아 다른 항구의 상인에게 전한다
 *   bounty    해적 선원을 n명 쓰러뜨린다
 *   explore   멀리 있는 항구(또는 던전)에 가 본다
 *   hunt      몬스터를 n마리 쓰러뜨린다 (길드)
 *   slay      바이옴의 보스를 쓰러뜨린다 (길드)
 *   gather    재료를 모아 길드에 납품한다 (길드)
 */
export type QuestKind = 'delivery' | 'bounty' | 'explore' | 'hunt' | 'slay' | 'gather';

export interface QuestReward {
  coins: number;
  /** 의뢰한 쪽(상인 길드, 모험가 길드)의 평판 */
  rep: number;
}

export interface QuestData {
  id: string;
  kind: QuestKind;
  title: string;
  desc: string;
  reward: QuestReward;
  /** 배달: 화물과 도착 항구. 납품(gather): 가져올 재료 */
  cargo?: { item: number; n: number };
  /** 배달·탐험의 목적지 (항구 표식과 좌표, 이름) */
  dest?: { key: string; x: number; z: number; name: string };
  /** 현상금: 목표 처치 수와 지금까지 */
  kills?: { need: number; done: number; /** 사냥·토벌: 몬스터 종류 (monsterDefs 의 id) */ kind?: string };
  /** 평판을 올려 줄 세력 (기본 merchants) */
  faction?: string;
}
