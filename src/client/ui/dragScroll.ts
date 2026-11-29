/**
 * 목록 끌어서 넘기기. 터치는 브라우저 기본 스크롤(touch-action)을 쓰고, 마우스는 끌기와 휠로 넘긴다.
 * 끌고 난 뒤에는 눌림으로 치지 않는다. 입력칸·슬라이더 위에서 시작한 끌기는 건드리지 않는다.
 * axis: 'x' 가로로 넘기는 칩 줄, 'y' 세로 목록.
 */
export function enableDragScroll(el: HTMLElement, axis: 'x' | 'y' = 'x'): void {
  let down = false;
  let start = 0;
  let from = 0;
  let moved = 0;
  const pos = (e: PointerEvent): number => (axis === 'x' ? e.clientX : e.clientY);
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    if ((e.target as HTMLElement | null)?.closest('input, select, textarea')) return;
    down = true;
    start = pos(e);
    from = axis === 'x' ? el.scrollLeft : el.scrollTop;
    moved = 0;
  });
  window.addEventListener('pointermove', (e) => {
    if (!down) return;
    moved = Math.max(moved, Math.abs(pos(e) - start));
    if (axis === 'x') el.scrollLeft = from - (pos(e) - start);
    else el.scrollTop = from - (pos(e) - start);
  });
  window.addEventListener('pointerup', () => {
    down = false;
  });
  el.addEventListener(
    'click',
    (e) => {
      if (moved > 5) {
        e.stopPropagation();
        e.preventDefault();
        moved = 0;
      }
    },
    true,
  );
  // 가로 줄은 세로 휠도 가로로 넘긴다. 세로 목록은 기본 휠 스크롤 그대로
  if (axis === 'x')
    el.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        el.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    });
}
