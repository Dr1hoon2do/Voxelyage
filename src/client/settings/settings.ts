/**
 * 설정: 정의(SETTING_DEFS)와 저장소(Settings).
 *
 * 새 설정은 SETTING_DEFS 에 한 줄 더하면 설정 화면(ui/settingsScreen.ts)에 자동으로 나타나고,
 * 기기(localStorage)에 기억된다. 값이 바뀌면 onChange 로 알려 주므로 쓰는 쪽에서 반응한다.
 */
import { CONFIG } from '../../shared/core/config';

export type SettingValue = boolean | number | string;

interface Base {
  key: string;
  label: string;
  /** 설정 화면의 묶음 이름 */
  section: string;
  /** 짧은 설명 (라벨 밑에 작게) */
  hint?: string;
  /** 터치 기기에서만(true) / 데스크톱에서만(false) 보인다. 없으면 모두 */
  touch?: boolean;
}
export interface ToggleDef extends Base { type: 'toggle'; default: boolean }
export interface RangeDef extends Base { type: 'range'; default: number; min: number; max: number; step: number; format?: (v: number) => string }
export interface ChoiceDef extends Base { type: 'choice'; default: string; choices: [value: string, label: string][] }
export type SettingDef = ToggleDef | RangeDef | ChoiceDef;

const [sensLo, sensHi] = CONFIG.touch.sensRange;

export const SETTING_DEFS: SettingDef[] = [
  { key: 'balanceView', section: '게임', label: '무게중심·부력중심 보기', hint: '노란 점 = 무게중심, 파란 점 = 부력중심. 둘이 어긋날수록 배가 기운다', type: 'toggle', default: false },
  { key: 'waterlineView', section: '게임', label: '배 기울기 표시', hint: '조종 중 기운 각도를 화면에 보인다', type: 'toggle', default: true },

  { key: 'controlScheme', section: '조작', label: '조작 방식', hint: '십자선: 화면 가운데를 조준하고 오른쪽 버튼으로 휘두르기·상호작용. 터치: 화면을 누른 곳을 조준한다. 블록은 짧게 누르면 설치·사용, 꾹 누르면 휘두르기. 생명체는 짧게 누르면 공격, 꾹 누르면 상호작용', type: 'choice', default: 'cross', choices: [['cross', '십자선'], ['touch', '터치']], touch: true },
  { key: 'lookScale', section: '조작', label: '시점 감도', type: 'range', default: 1, min: sensLo, max: sensHi, step: 0.05, format: (v) => `×${v.toFixed(2)}` },
  { key: 'joystickMode', section: '조작', label: '이동 조이스틱', hint: '고정: 왼쪽 아래에 늘 보인다. 따라가기: 누른 자리에 생기고 손가락을 따라온다', type: 'choice', default: 'fixed', choices: [['fixed', '고정'], ['follow', '따라가기']] },
  { key: 'autoSwing', section: '조작', label: '누르고 있으면 계속 휘두르기', type: 'toggle', default: true },

  { key: 'viewDistance', section: '비디오', label: '시야 거리', hint: '먼 섬은 단순한 모양으로 그린다. 멀수록 항해에는 좋지만 조금 느려진다', type: 'choice', default: '32', choices: [['24', '24청크 (약 380m)'], ['32', '32청크 (약 510m)'], ['48', '48청크 (약 770m)'], ['64', '64청크 (약 1km)'], ['96', '96청크 (약 1.5km)']] },
  { key: 'renderScale', section: '비디오', label: '해상도 배율', hint: '낮추면 화면이 거칠어지지만 빨라진다', type: 'range', default: 1, min: 0.5, max: 1.5, step: 0.05, format: (v) => `×${v.toFixed(2)}` },
  { key: 'showCoords', section: '비디오', label: '좌표 표시', type: 'toggle', default: true },


  { key: 'physicsView', section: '개발', label: '물리 콜라이더 보기', type: 'toggle', default: false },
  { key: 'diagnostics', section: '개발', label: '진단 기록', hint: '이상 동작(순간이동 등)을 감지해 알려 주고 일시정지 메뉴에서 복사할 수 있다', type: 'toggle', default: true },
];

const STORE_KEY = 'voxelyage.settings';

export class Settings {
  private readonly v: Record<string, SettingValue> = {};
  private readonly listeners: ((key: string, value: SettingValue) => void)[] = [];

  constructor() {
    for (const d of SETTING_DEFS) this.v[d.key] = d.default;
    this.load();
  }

  get<T extends SettingValue>(key: string): T {
    return this.v[key] as T;
  }

  set(key: string, value: SettingValue): void {
    const def = SETTING_DEFS.find((d) => d.key === key);
    if (!def) return;
    const next = this.clean(def, value);
    if (this.v[key] === next) return;
    this.v[key] = next;
    this.save();
    for (const f of this.listeners) f(key, next);
  }

  /** 값이 바뀔 때마다 부른다 */
  onChange(f: (key: string, value: SettingValue) => void): void {
    this.listeners.push(f);
  }

  /** 정의에 맞게 값을 다듬는다 (범위·선택지 밖이면 기본값) */
  private clean(d: SettingDef, value: SettingValue): SettingValue {
    switch (d.type) {
      case 'toggle':
        return !!value;
      case 'range': {
        const n = Number(value);
        return Number.isFinite(n) ? Math.min(d.max, Math.max(d.min, n)) : d.default;
      }
      case 'choice':
        return d.choices.some(([v]) => v === value) ? value : d.default;
    }
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const o = JSON.parse(raw) as Record<string, SettingValue>;
        for (const d of SETTING_DEFS) if (d.key in o) this.v[d.key] = this.clean(d, o[d.key]);
      } else {
        // 예전 버전이 따로 저장하던 값을 가져온다
        const sens = Number(localStorage.getItem('voxelyage.sens'));
        if (Number.isFinite(sens) && sens > 0) this.v.lookScale = this.clean(SETTING_DEFS.find((d) => d.key === 'lookScale')!, sens);
        if (localStorage.getItem('voxelyage.autoSwing') === '0') this.v.autoSwing = false;
      }
    } catch {
      /* 저장소를 못 쓰면 기본값 */
    }
  }

  private save(): void {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(this.v));
    } catch {
      /* 무시 */
    }
  }
}
