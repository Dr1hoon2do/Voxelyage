/**
 * 배 균형 표시: 배마다 무게중심(노란 점)과 부력중심(파란 점)을 그린다.
 * 둘이 수평으로 어긋나면 배가 기울고, 부력중심이 무게중심 위에 있을수록 안정적이다.
 * 켜져 있을 때만 갱신한다.
 */
import * as THREE from 'three';
import type { Sim } from '../../shared/sim';

export class BalanceView {
  private readonly group = new THREE.Group();
  private readonly pool: { com: THREE.Mesh; cob: THREE.Mesh; line: THREE.Line }[] = [];
  private enabled = false;
  private readonly sphere = new THREE.SphereGeometry(0.22, 10, 8);
  private readonly matCom = new THREE.MeshBasicMaterial({ color: 0xffd23f, depthTest: false });
  private readonly matCob = new THREE.MeshBasicMaterial({ color: 0x3fb0ff, depthTest: false });
  private readonly matLine = new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.6 });

  constructor(scene: THREE.Scene) {
    this.group.visible = false;
    this.group.renderOrder = 998;
    scene.add(this.group);
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.group.visible = on;
  }

  update(sim: Sim): void {
    if (!this.enabled) return;
    const ships = sim.ships;
    while (this.pool.length < ships.length) {
      const com = new THREE.Mesh(this.sphere, this.matCom);
      const cob = new THREE.Mesh(this.sphere, this.matCob);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), this.matLine);
      for (const o of [com, cob, line]) {
        o.renderOrder = 998;
        o.frustumCulled = false;
        this.group.add(o);
      }
      this.pool.push({ com, cob, line });
    }
    for (let i = 0; i < this.pool.length; i++) {
      const o = this.pool[i], s = ships[i];
      const vis = !!s && !s.empty;
      o.com.visible = o.cob.visible = o.line.visible = vis;
      if (!vis) continue;
      o.com.position.set(s.x, s.y, s.z);
      o.cob.position.set(s.x + s.cbx, s.y + s.cby, s.z + s.cbz);
      const pos = o.line.geometry.getAttribute('position') as THREE.BufferAttribute;
      pos.setXYZ(0, o.com.position.x, o.com.position.y, o.com.position.z);
      pos.setXYZ(1, o.cob.position.x, o.cob.position.y, o.cob.position.z);
      pos.needsUpdate = true;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.sphere.dispose();
    for (const o of this.pool) o.line.geometry.dispose();
    this.matCom.dispose();
    this.matCob.dispose();
    this.matLine.dispose();
  }
}
