import { installTooltip } from './ui/tooltip';
import { installPixelTheme } from './ui/pixelTheme';
installPixelTheme();
installTooltip();
import { Game } from './game';

const game = new Game();
// 개발 중이거나 주소에 ?debug 가 있으면 콘솔·자동화에서 쓸 수 있게 게임 객체를 연다
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) (window as unknown as Record<string, unknown>).__vox = game;

// 설치형 앱(홈 화면 추가)용 서비스 워커: 배포된 사이트(https)에서만 등록한다
if (import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => void navigator.serviceWorker.register('sw.js').catch(() => undefined));
}
