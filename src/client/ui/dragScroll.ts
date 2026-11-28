/** 가로로 넘기는 칩 줄: 터치는 기본 스크롤, 마우스는 끌기와 휠로 넘긴다. 끌고 난 뒤에는 눌림으로 치지 않는다 */
export function enableDragScroll(el: HTMLElement): void {
  let down = false;
  let sx = 0;
  let sl = 0;
  let moved = 0;
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return;
    down = true;
    sx = e.clientX;
    sl = el.scrollLeft;
    moved = 0;
  });
  window.addEventListener('pointermove', (e) => {
    if (!down) return;
    moved = Math.max(moved, Math.abs(e.clientX - sx));
    el.scrollLeft = sl - (e.clientX - sx);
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
  el.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  });
}
