/**
 * 마우스를 올리면 뜨는 설명: data-tip 이 있는 요소에 올리면 줄바꿈이 살아 있는 글을 커서 옆에 보여 준다.
 * 터치는 올려 볼 수 없으므로 아이템을 눌렀을 때 가방 화면 아래 상세 칸에 같은 내용을 보여 준다.
 */
let tip: HTMLElement | null = null;

export function installTooltip(): void {
  if (tip) return;
  tip = document.createElement('div');
  tip.id = 'tip';
  tip.hidden = true;
  document.body.appendChild(tip);
  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch' || !tip) return;
      const el = (e.target as HTMLElement | null)?.closest?.('[data-tip]') as HTMLElement | null;
      if (!el || !el.dataset.tip) {
        tip.hidden = true;
        return;
      }
      if (tip.textContent !== el.dataset.tip) tip.textContent = el.dataset.tip;
      tip.hidden = false;
      const w = tip.offsetWidth, h = tip.offsetHeight;
      tip.style.left = `${Math.max(4, Math.min(window.innerWidth - w - 4, e.clientX + 14))}px`;
      tip.style.top = `${Math.max(4, Math.min(window.innerHeight - h - 4, e.clientY + 14))}px`;
    },
    true,
  );
  window.addEventListener('pointerdown', () => tip && (tip.hidden = true), true);
}
