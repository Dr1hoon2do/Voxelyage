/**
 * 도트 UI 테마: 한글 도트 글꼴(갈무리 11), 제한된 색, 모서리가 계단 모양인 패널과 단추, 도트 아이콘의 상태 막대.
 * index.html 의 기본 스타일 위에 덧씌우는 스타일을 한 번 설치한다 (installPixelTheme).
 * 글꼴은 11 도트 단위라서 글자 크기는 11px 와 그 배수만 쓴다 (다른 크기는 번져 보인다).
 */
import { Item } from '../../shared/gameplay/content/itemIds';
import { itemIcon } from '../../shared/gameplay/itemIcons';
import { ICON, Sprite } from '../../shared/gameplay/pixelArt';
import { GALMURI11, GALMURI11_BOLD } from './fontData';

const OUT = 0x1b1a22;

/** 문자 그림(범위 안 한 글자 = 한 도트)을 16x16 스프라이트로 */
function fromRows(rows: string[], legend: Record<string, number>): Sprite {
  const s = new Sprite();
  const oy = Math.floor((ICON - rows.length) / 2), ox = Math.floor((ICON - rows[0].length) / 2);
  rows.forEach((row, y) => [...row].forEach((ch, x) => ch !== '.' && legend[ch] !== undefined && s.set(ox + x, oy + y, legend[ch])));
  return s;
}

const HEART = fromRows(
  [
    '..XXX..XXX..',
    '.XRRRXXRRRX.',
    'XRWWRRRRRRRX',
    'XRWRRRRRRRRX',
    'XRRRRRRRRRDX',
    '.XRRRRRRRDX.',
    '..XRRRRRDX..',
    '...XRRRDX...',
    '....XRDX....',
    '.....XX.....',
  ],
  { X: OUT, R: 0xd8404a, W: 0xff9aa0, D: 0x9a2a34 },
);
const BOLT_ROWS = [
  '....XXXXX..',
  '...XYYYYX..',
  '..XYYYYX...',
  '.XYYYYYYX..',
  '.XXXXYYYX..',
  '....XYYX...',
  '...XYYX....',
  '...XYX.....',
  '...XX......',
];
const BOLT = fromRows(BOLT_ROWS, { X: OUT, Y: 0xb8e44a });
/** 기력 고갈: 빨간 번개 */
const BOLT_SPENT = fromRows(BOLT_ROWS, { X: OUT, Y: 0xd8604a });
/** 젖음: 물방울 */
const DROP = fromRows(
  [
    '.....XX.....',
    '....XCCX....',
    '...XCCCCX...',
    '..XCWCCCCX..',
    '.XCWCCCCCCX.',
    '.XCCCCCCCCX.',
    '.XCCCCCCDDX.',
    '..XCCCCDDX..',
    '...XXXXXX...',
  ],
  { X: OUT, C: 0x4fb4e8, W: 0xc8f0ff, D: 0x2a78b8 },
);
/** 바닷물 갈증: 소금 알갱이 */
const SALT = fromRows(
  [
    '..XXXXXXXX..',
    '.XWWWWWWWWX.',
    'XWWSWWWSWWWX',
    'XWWWWWWWWWDX',
    'XWSWWWWWSWDX',
    'XWWWWWWWWWDX',
    '.XWWWSWWWDX.',
    '..XDDDDDDX..',
    '...XXXXXX...',
  ],
  { X: OUT, W: 0xf0f2f8, S: 0xa8c8e8, D: 0xaab2c6 },
);
/** 수분: 물이 담긴 컵 */
const CUP = fromRows(
  [
    '.XXXXXXXXXX.',
    '.XGGGGGGGGX.',
    '.XGGGGGGGGX.',
    '.XCCCCCCCCX.',
    '.XCWCCCCCCX.',
    '.XCWCCCCCDX.',
    '..XCCCCCDX..',
    '..XCCCCCDX..',
    '..XCCCCDDX..',
    '...XXXXXX...',
  ],
  { X: OUT, G: 0xd8e6ee, C: 0x4fb4e8, W: 0xc8f0ff, D: 0x2a78b8 },
);
/** 포만감: 포크와 나이프 */
const CUTLERY = fromRows(
  [
    'X.X.X...XX.',
    'XSXSX..XSSX',
    'XSXSX..XSSX',
    'XSSSX..XSSX',
    '.XSX...XSSX',
    '.XSX...XSSX',
    '.XSX...XSSX',
    '.XSX...XSSX',
    '.XSX...XHSX',
    '.XXX...XXXX',
  ],
  { X: OUT, S: 0xd0d6e2, H: 0x9aa4b8 },
);
const BUBBLE = fromRows(
  [
    '...XXXX...',
    '..XCCCCX..',
    '.XCWCCCCX.',
    '.XCWCCCCX.',
    '.XCCCCCCX.',
    '.XCCCCCCX.',
    '..XCCCCX..',
    '...XXXX...',
  ],
  { X: OUT, C: 0x8ad0f0, W: 0xe8faff },
);

function url(s: Sprite): string {
  const c = document.createElement('canvas');
  c.width = c.height = ICON;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(s.data), ICON, ICON), 0, 0);
  return c.toDataURL();
}

const CSS = `
:root {
  --ink: #171a23; --panel: #262d3c; --panel2: #1f2430; --line: #0c0e14; --hi: #4a5774; --lo: #181c27;
  --accent: #5cb8cc; --accent-dim: #3e8696; --gold: #e0b64e;
  --text: #ece6d4; --mist: #9ba6bb; --good: #8cc664; --bad: #d8553e;
  --btn: #3a455e; --btn-hi: #5a6a8c; --btn-lo: #232a3b;
}
*, *::before, *::after { font-family: 'Galmuri11', 'Noto Sans KR', sans-serif !important; font-size: 11px !important; -webkit-font-smoothing: none; font-smooth: never; text-rendering: optimizeSpeed; }
/* 모바일 브라우저는 글자가 16px 보다 작은 입력칸에 초점이 가면 화면을 확대한다 */
input, textarea, select { font-size: 16px !important; }
body { background: var(--ink); line-height: 1.55; }
b, strong { font-weight: 700; }
.ic { width: 32px; height: 32px; image-rendering: pixelated; flex: none; display: block; }
.ic.empty { border: 2px dashed #3a4258; box-sizing: border-box; }

/* 계단 모서리 패널 */
.panel, .isec, #ctxBox, .inv2 .stats, #pickList button, .inv2 .ir, .inv2 .iacts, .btn, .mini, .chip, .tbtn, #pickHint, .field input, .srow select {
  border: 2px solid var(--line) !important; border-radius: 0 !important;
  clip-path: polygon(0 2px, 2px 2px, 2px 0, calc(100% - 2px) 0, calc(100% - 2px) 2px, 100% 2px, 100% calc(100% - 2px), calc(100% - 2px) calc(100% - 2px), calc(100% - 2px) 100%, 2px 100%, 2px calc(100% - 2px), 0 calc(100% - 2px));
}
.panel, .isec, #ctxBox, .inv2 .stats, #pickHint { background: var(--panel); box-shadow: inset 2px 2px 0 var(--hi), inset -2px -2px 0 var(--lo); }
.inv2 .ir { background: var(--panel2); box-shadow: inset 2px 2px 0 #343c52, inset -2px -2px 0 #161a24; min-height: 44px; }
.inv2 .ir.open, .inv2 .ir.sel { border-color: var(--accent) !important; }
.inv2 .iacts { background: var(--panel2); box-shadow: inset 0 -2px 0 var(--lo); border-top: 0 !important; }
.field input, .srow select { background: #11141c; color: var(--text); box-shadow: inset 2px 2px 0 #06070b; }
.field input:focus { border-color: var(--accent) !important; }

/* 단추 */
.btn, .mini, .chip, .tbtn, #pickList button {
  background: var(--btn); color: var(--text); box-shadow: inset 2px 2px 0 var(--btn-hi), inset -2px -2px 0 var(--btn-lo); font-weight: 700;
}
.btn:not(.ghost) { background: var(--accent); color: #0b1a22; box-shadow: inset 2px 2px 0 #9ae6f4, inset -2px -2px 0 #2c7f90; }
.btn:not(.ghost):hover { background: #74c9dc; }
.btn.ghost { background: var(--btn); }
.btn:hover, .mini:hover, .chip:hover, .tbtn:hover { background: #46537a; border-color: var(--line) !important; }
.btn:active, .mini:active, .chip:active, .tbtn:active { box-shadow: inset 2px 2px 0 var(--btn-lo), inset -2px -2px 0 var(--btn-hi); }
.mini.on, .chip.on, .tbtn.on.on { background: var(--accent); color: #0b1a22; border-color: var(--line) !important; box-shadow: inset 2px 2px 0 #9ae6f4, inset -2px -2px 0 #2c7f90; }
.mini.put { color: var(--accent); }
.chip.st { color: var(--accent); } .chip.st.on { color: #0b1a22; }
.chip em { background: var(--bad); border-radius: 0; }
.tbtn { border-radius: 0 !important; }
/* 게임 중 조작 단추는 뒤의 장면이 비쳐 보이게 반투명 */
#hud .tbtn, #pickList button { background: color-mix(in srgb, var(--btn) 55%, transparent); }
#hud .tbtn.on.on { background: color-mix(in srgb, var(--accent) 70%, transparent); }
.btn:disabled, .mini:disabled, .mini[disabled] { opacity: .45; }
.mini.warn { color: #f0a090; }
.keys kbd { color: var(--gold); }
.card h1 { font-size: 44px !important; line-height: 1.15; } .card h1 em { color: var(--accent); font-size: 44px !important; }
.card h2 { font-size: 22px !important; }
#netCode { font-size: 44px !important; letter-spacing: .2em; }
.keys { border-top: 2px solid var(--lo); }
#screen { background: radial-gradient(ellipse at 50% 30%, rgba(30,44,66,.86), rgba(10,14,22,.97)); }
#screen.invmode { background: rgba(12,15,22,.95); }
.srow { border-bottom: 2px solid #1d2230; }
.srow label b, #setBody h3 { color: var(--accent); }

/* 목록 줄: 아이콘이 크고 이름은 두 줄까지 보인다 */
.inv2 .ir, .irow { gap: 10px; }
.inv2 .ir .nm b { white-space: normal; overflow: hidden; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; text-overflow: clip; }
.inv2 .ir .qty { font-weight: 700; color: var(--gold); }
.inv2 .ir .wt { color: var(--mist); }
.irow { border-top: 2px solid #1d2230; padding: 6px 0; }
.irow .nm { flex: 1 1 120px; overflow-wrap: anywhere; }
.irow .ms { color: var(--gold); width: 56px; }
.inv2 .grp { color: var(--accent); }
.inv2 .tag { border-radius: 0; background: var(--accent); color: #0b1a22; }
.inv2 .tag.opt { background: #46537a; color: var(--text); }
.inv2 .need.ok { color: var(--good); } .inv2 .need.no { color: var(--bad); }

/* 상태 막대: 칸으로 나뉜 도트 막대와 도트 아이콘 */
.bar, .wbar, .track, .inv2 .sbar, .inv2 .ir .dur { background: #11141c; border: 2px solid var(--line); box-sizing: border-box; }
.bar { height: 10px; } .wbar { height: 12px; }
.bar i { background: var(--accent) !important; }
.vbar { height: 16px; background: rgba(17,20,28,.55); border: 2px solid var(--line); box-sizing: border-box; }
.vbar::before { content: ''; position: absolute; left: 1px; top: 50%; width: 16px; height: 16px; margin-top: -9px; background: var(--ic) center / 16px 16px no-repeat; image-rendering: pixelated; z-index: 2; }
.vbar span { left: 20px !important; top: -1px !important; z-index: 1; text-shadow: 1px 1px 0 #000 !important; }
.vbar i::after { content: ''; position: absolute; inset: 0; background: repeating-linear-gradient(90deg, transparent 0 5px, rgba(0,0,0,.38) 5px 6px); }
.vbar.hp i { background: #d8404a !important; } .vbar.st i { background: #a9d43a !important; } .vbar.st.tired i { background: #7f8f4a !important; }
.vbar.br i { background: #8ad0f0 !important; }
.vbar.hp { --ic: var(--ic-hp); } .vbar.st { --ic: var(--ic-st); } .vbar.br { --ic: var(--ic-br); }
.inv2 .sbar i { background: var(--accent); }

/* 오른쪽 칸과 바닥 아이템 목록 */
#pickList button { gap: 8px; padding: 4px 8px; }
#pickList button .ic { width: 24px; height: 24px; }
.toast { border-left-width: 4px; }
body.creative #vitals { display: none; }
/* 칸: 오른쪽 위 무게, 장비 중 초록 줄, 액션바 번호 */
.cell .w { position: absolute; right: 3px; top: 2px; color: #cfd6e8; text-shadow: 1px 1px 0 #000; font-style: normal; text-decoration: none; line-height: 1; pointer-events: none; }
.cell.eq::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: #4cd964; pointer-events: none; }
.cell.eq .dur { bottom: 5px; }
.cell[data-lab]::before { content: attr(data-lab); position: absolute; left: 3px; top: 2px; color: #9aa4c0; line-height: 1; text-shadow: 1px 1px 0 #000; pointer-events: none; z-index: 1; }
.cell.empty { cursor: pointer; }
.inv2 .ir.eq { border-left: 4px solid #4cd964 !important; }
.inv2 .tag.eq { background: #4cd964; color: #0b1a22; }
.inv2 .subhead { color: var(--mist); font-size: 11px; letter-spacing: .06em; padding: 6px 2px 0; }
#invHot { flex: none; } #invHot .hbar { display: flex; gap: 10px; align-items: center; }
#invHot .cells { display: flex; gap: 3px; padding: 0; flex-wrap: nowrap; } #invHot .cell { width: 40px; min-width: 0; flex: 1 1 0; max-width: 46px; }
#invHot .cells.hot:not(.off) { flex: 1; min-width: 0; }
#invHot .cells.off { flex: none; width: 46px; } #invHot .cells.off .cell { width: 100%; max-width: none; flex: none; }
/* 게임 화면 아래: 액션바 8칸과 왼손 칸 */
#bottomHud .cell { width: 44px; min-width: 0; background: color-mix(in srgb, var(--panel2) 50%, transparent); }
body.touch #bottomHud .cell { width: 38px; }
#bottomHud .cell .ic { width: 32px; height: 32px; } body.touch #bottomHud .cell .ic { width: 28px; height: 28px; }
#hotbar, #hotOff { padding: 0; }
#hotOff { margin-right: 4px; }
#vitals { width: 100%; }


/* 공용 아이템 칸 */
.cells { display: grid; grid-template-columns: repeat(auto-fill, minmax(46px, 1fr)); gap: 4px; padding: 2px 0 6px; }
.cell { position: relative; aspect-ratio: 1 / 1; min-width: 46px; background: var(--panel2); border: 2px solid var(--line); box-shadow: inset 2px 2px 0 #343c52, inset -2px -2px 0 #161a24; display: grid; place-items: center; cursor: pointer; box-sizing: border-box; clip-path: polygon(0 2px, 2px 2px, 2px 0, calc(100% - 2px) 0, calc(100% - 2px) 2px, 100% 2px, 100% calc(100% - 2px), calc(100% - 2px) calc(100% - 2px), calc(100% - 2px) 100%, 2px 100%, 2px calc(100% - 2px), 0 calc(100% - 2px)); }
.cell .ic { width: 32px; height: 32px; }
.cell:hover { background: #2c3347; }
.cell.sel { border-color: #ffe14a; background: #26384a; }
.cell.dim .ic { opacity: .35; filter: grayscale(.6); }
.cell .q { position: absolute; right: 3px; bottom: 1px; color: #fff; text-shadow: 1px 1px 0 #000, -1px 1px 0 #000, 1px -1px 0 #000, -1px -1px 0 #000; font-style: normal; text-decoration: none; font-weight: 700; line-height: 1; pointer-events: none; }
.cell .dur { position: absolute; left: 4px; right: 4px; bottom: 3px; height: 4px; background: #11141c; pointer-events: none; }
.cell .dur b { display: block; height: 100%; background: var(--good); } .cell .dur.low b { background: var(--bad); }
.nw, .fv { position: absolute; width: 6px; height: 6px; pointer-events: none; text-decoration: none; }
.nw { left: 3px; top: 3px; background: #ff7a3a; box-shadow: 0 0 0 1px #000; }
.fv { right: 3px; top: 3px; width: 8px; height: 8px; background: var(--gold); clip-path: polygon(50% 0, 62% 38%, 100% 38%, 70% 60%, 82% 100%, 50% 74%, 18% 100%, 30% 60%, 0 38%, 38% 38%); }
.ir .nw, .ir .fv { position: static; display: inline-block; margin-left: 5px; align-self: center; }
#tip { position: fixed; z-index: 99; max-width: 260px; background: #0c0e14; color: var(--text); border: 2px solid #3a4258; padding: 6px 8px; white-space: pre-line; pointer-events: none; line-height: 1.5; }
#tip[hidden] { display: none; }
/* 검색, 보기 전환 */
#invTools { display: flex; gap: 6px; align-items: center; flex: none; }
#invTools .mini { flex: none; padding: 7px 10px; }
/* 제작 화면, 거래, 작업대 */
.pricebadge { position: absolute; left: 2px; top: 1px; color: var(--gold); text-shadow: 1px 1px 0 #000; font-weight: 700; line-height: 1; pointer-events: none; }
.chipbar2 { display: flex; flex-wrap: wrap; gap: 4px; }
#ctxTools { display: flex; gap: 6px; align-items: center; flex: none; }
#ctxTools[hidden] { display: none; }
#ctxTools .chip { flex: none; }
/* 큰 분류 아래에 붙는 작은 분류: 폭을 줄이고 오른쪽으로 밀고, 더 짙고 불투명한 바탕으로 한 단계 안쪽임을 보여 준다 */
#invSide .chip.sm { width: calc(100% - 12px); margin-left: auto; min-height: 28px; padding: 5px 6px; background: #1b2130; opacity: 1; }
#invSide .chip.sm:hover { background: #2a3350; }
#invSide .chip.sm.on { background: var(--accent); }
.sbox { flex: 1; min-width: 0; background: #11141c; color: var(--text); border: 2px solid var(--line); box-shadow: inset 2px 2px 0 #06070b; padding: 6px 8px; border-radius: 0; user-select: text; -webkit-user-select: text; }
.sbox:focus { outline: none; border-color: var(--accent); }
.craftlist .hint { color: var(--mist); padding: 6px 2px; }
.rdetail { display: flex; flex-direction: column; gap: 8px; padding: 8px; background: var(--panel); border: 2px solid var(--line); box-shadow: inset 2px 2px 0 var(--hi), inset -2px -2px 0 var(--lo); flex: none; }
.rdetail .dhead { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; } .rdetail .dhead b { flex: 1 1 auto; min-width: 0; } .rdetail .dhead small { color: var(--mist); }
.rdetail .rin { padding: 0; }
.rdetail .rneed { display: flex; gap: 10px; flex-wrap: wrap; }
.rdetail .btn { text-align: center; }
.cell .q.ok { color: var(--good); }
/* 고른 아이템 상세 */
#invDetail { flex: none; max-height: 36%; overflow-y: auto; touch-action: pan-y; background: var(--panel); border: 2px solid var(--line); box-shadow: inset 2px 2px 0 var(--hi), inset -2px -2px 0 var(--lo); padding: 8px; display: flex; flex-direction: column; gap: 6px; }
#invDetail:empty { display: none; }
#invDetail .dhead { display: flex; align-items: center; gap: 8px; } #invDetail .dhead b { flex: 1; min-width: 0; font-size: 11px !important; }
#invDetail .dtext { color: var(--mist); line-height: 1.5; } #invDetail .dtext .gap { height: 4px; }
#invDetail .iacts { border: 0 !important; background: none; box-shadow: none; padding: 0; clip-path: none; }
`;

/** 글꼴을 등록하고 스타일을 덧씌운다 (한 번만) */
export function installPixelTheme(): void {
  if (document.getElementById('pixelTheme')) return;
  const style = document.createElement('style');
  style.id = 'pixelTheme';
  const face = (name: string, weight: string, data: string) => `@font-face { font-family: '${name}'; font-weight: ${weight}; src: url(data:font/woff2;base64,${data}) format('woff2'); font-display: block; }`;
  style.textContent =
    face('Galmuri11', '400', GALMURI11) +
    face('Galmuri11', '700', GALMURI11_BOLD) +
    `:root { --ic-hp: url(${url(HEART)}); --ic-st: url(${url(BOLT)}); --ic-hg: url(${url(CUTLERY)}); --ic-th: url(${url(CUP)}); --ic-wt: url(${url(itemIcon(Item.Backpack))}); --ic-sa: url(${url(SALT)}); --ic-ex: url(${url(BOLT_SPENT)}); --ic-rg: url(${url(HEART)}); --ic-we: url(${url(DROP)}); --ic-br: url(${url(BUBBLE)}); }` +
    CSS;
  document.head.appendChild(style);
}
