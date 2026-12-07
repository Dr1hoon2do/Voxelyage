/** 숙련 화면: 가방 화면 왼쪽에 분야별 레벨과 다음 레벨까지의 경험치를 보여 준다 */
import { MAX_LEVEL, SKILLS, xpNeeded, type SkillGroup } from '../../shared/skills/skillDefs';
import type { InvContext } from './invContext';

const GROUP: [SkillGroup, string][] = [['weapon', '무기'], ['work', '작업'], ['body', '몸']];

export class SkillPanel {
  render(ctx: InvContext): string {
    const { sim, player } = ctx;
    return GROUP.map(([g, label]) => {
      const rows = SKILLS.filter((s) => s.group === g)
        .map((s) => {
          const st = sim.skills.state(player, s.id);
          const need = xpNeeded(st.lv);
          const pct = need ? Math.min(100, Math.round((st.xp / need) * 100)) : 100;
          const lv = st.lv >= MAX_LEVEL ? '최대' : `Lv ${st.lv}`;
          return `<div class="irow skill"><span class="nm"><b>${s.name}</b><small>${s.perLevel}</small><span class="xbar"><em style="width:${pct}%"></em></span></span><span class="ms">${lv}</span></div>`;
        })
        .join('');
      return `<div class="sect"><div class="shead"><b>${label}</b></div>${rows}</div>`;
    }).join('');
  }
}
