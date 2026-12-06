/** 설정 화면: SETTING_DEFS 로 항목을 만들고 값을 Settings 와 맞춘다. */
import { SETTING_DEFS, type SettingDef, type Settings } from '../settings/settings';

let currentTab = '';

/** 카테고리(탭)마다 한 묶음씩 보인다 */
export function buildSettingsUi(body: HTMLElement, settings: Settings, touch: boolean): void {
  body.textContent = '';
  const bar = document.createElement('div');
  bar.className = 'chipbar';
  bar.style.cursor = 'default';
  body.append(bar);
  const sections = new Map<string, HTMLElement>();
  for (const d of SETTING_DEFS) {
    if (d.touch !== undefined && d.touch !== touch) continue;
    let box = sections.get(d.section);
    if (!box) {
      box = document.createElement('section');
      const h = document.createElement('h3');
      h.textContent = d.section;
      box.append(h);
      body.append(box);
      sections.set(d.section, box);
    }
    box.append(row(d, settings));
  }
  if (!sections.has(currentTab)) currentTab = sections.keys().next().value ?? '';
  const show = () => {
    for (const [name, box] of sections) box.hidden = name !== currentTab;
    for (const b of bar.children) b.classList.toggle('on', (b as HTMLElement).dataset.tab === currentTab);
  };
  for (const name of sections.keys()) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.dataset.tab = name;
    b.textContent = name;
    b.addEventListener('click', () => {
      currentTab = name;
      show();
    });
    bar.append(b);
  }
  show();
}

function row(d: SettingDef, settings: Settings): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'srow';
  const label = document.createElement('label');
  const name = document.createElement('span');
  name.textContent = d.label;
  const value = document.createElement('b');
  label.append(name, value);
  const hint = d.hint ? Object.assign(document.createElement('small'), { textContent: d.hint }) : null;

  if (d.type === 'toggle') {
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = settings.get<boolean>(d.key);
    cb.addEventListener('change', () => settings.set(d.key, cb.checked));
    wrap.classList.add('toggle');
    label.prepend(cb);
  } else if (d.type === 'range') {
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(d.min);
    input.max = String(d.max);
    input.step = String(d.step);
    const show = () => (value.textContent = (d.format ?? String)(Number(input.value)));
    input.value = String(settings.get<number>(d.key));
    show();
    input.addEventListener('input', () => {
      settings.set(d.key, Number(input.value));
      show();
    });
    wrap.append(label, input);
    if (hint) wrap.append(hint);
    return wrap;
  } else {
    const sel = document.createElement('select');
    for (const [v, text] of d.choices) sel.append(new Option(text, v));
    sel.value = settings.get<string>(d.key);
    sel.addEventListener('change', () => settings.set(d.key, sel.value));
    wrap.append(label, sel);
    if (hint) wrap.append(hint);
    return wrap;
  }
  wrap.prepend(label);
  if (hint) wrap.append(hint);
  return wrap;
}
