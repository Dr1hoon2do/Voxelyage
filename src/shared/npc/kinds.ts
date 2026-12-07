/**
 * NPC 종류 레지스트리. 종류 정의(모습, 장사 품목 …)는 content/npcKinds.ts 에 있다.
 * 새 NPC 종류는 defineNpcKind({...}) 한 번으로 더한다.
 */
export interface Ware {
  /** 파는 아이템 (기본 id) */
  item: number;
  /** 재고 한도 */
  max: number;
  /** 하루(월드 시계)마다 채워지는 개수 */
  restock: number;
}

export interface MerchantDef {
  wares: Ware[];
  /** 플레이어가 살 때: 기본 가격의 몇 배 */
  /** 선원을 고용해 주는 상인인가 */
  hires?: boolean;
  sellMarkup: number;
  /** 있으면 이 아이템들만 사 준다 (해군 장교가 해적 표식만 사는 것처럼) */
  buys?: number[];
  /** 플레이어가 팔 때: 기본 가격의 몇 배 (신선도 배율이 더 곱해진다) */
  buyRate: number;
}

export interface NpcKindDef {
  id: string;
  /** 머리 위에 띄울 직함 */
  title: string;
  /** 모습 색: 피부, 윗옷, 바지, 모자 */
  look: { skin: number; shirt: number; pants: number; hat?: number; hair?: number; style?: string };
  merchant?: MerchantDef;
  /** 이 NPC 와의 거래·의뢰가 쌓는 평판 (기본 상인 길드) */
  faction?: string;
}

export const NPC_KINDS: Record<string, NpcKindDef> = {};

export function defineNpcKind(d: NpcKindDef): NpcKindDef {
  if (NPC_KINDS[d.id]) throw new Error(`NPC 종류 ${d.id} 가 겹칩니다`);
  NPC_KINDS[d.id] = d;
  return d;
}
