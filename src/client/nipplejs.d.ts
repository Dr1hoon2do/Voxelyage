// nipplejs 0.10.1 의 번들된 타입은 default export 를 선언하지 않아서, 실제 ESM 모양(default.create)에 맞춰 선언한다.
declare module 'nipplejs' {
  import type { JoystickManager, JoystickManagerOptions } from 'nipplejs/types/index';
  const nipplejs: { create(options: JoystickManagerOptions): JoystickManager };
  export default nipplejs;
}
