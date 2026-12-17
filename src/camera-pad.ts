/** Browser controls for the four camera directions and the live heading indicator. */
import { CONFIG } from './config';

/** A tap uses the same unit step as the field guide. Holding an arrow continues
 * on the existing render clock, so a slow frame cannot queue up turns. */
export function bindCameraPad(
  pad: HTMLElement,
  turn: (horizontal: number, vertical: number, continuous: boolean) => void,
  reset: () => void,
) {
  const needle = pad.querySelector<SVGElement>('.camera-reset svg')!;
  const { menuIdleSeconds, orbitHoldSeconds, orbitStepsPerSecond } = CONFIG.interface;
  let remaining = 0;
  let held: { id: number; x: number; y: number; age: number } | undefined;

  // Activity anywhere reveals the pad without opening the full toolbar.
  function wake() {
    if (pad.hidden) return;
    if (!remaining) pad.classList.add('awake');
    remaining = menuIdleSeconds;
  }
  for (const event of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'focusin']) {
    document.addEventListener(event, wake, { passive: true, capture: true });
  }

  function release() {
    held = undefined;
    wake();
  }
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', release);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    pad.addEventListener(type, event => {
      if (held?.id === event.pointerId) release();
    });
  }
  pad.oncontextmenu = event => event.preventDefault();
  for (const button of Array.from(pad.querySelectorAll<HTMLButtonElement>('[data-direction]'))) {
    const direction = button.dataset.direction;
    const x = Number(direction === 'right') - Number(direction === 'left');
    const y = Number(direction === 'up') - Number(direction === 'down');
    button.onpointerdown = event => {
      if (event.button !== 0 || !event.isPrimary || held) return;
      button.setPointerCapture(event.pointerId);
      held = { id: event.pointerId, x, y, age: 0 };
      turn(x, y, false);
    };
    // Keyboard and assistive technology activation has no pointer press.
    button.onclick = event => { if (!event.detail) turn(x, y, false); };
  }
  pad.querySelector<HTMLButtonElement>('.camera-reset')!.onclick = reset;
  wake();

  /** Run before testing for an unchanged paused frame. The pad also works while paused. */
  return function update(dt: number, yaw: number) {
    if (pad.hidden) { held = undefined; return; }
    if (held) {
      held.age += dt;
      if (held.age > orbitHoldSeconds) {
        const steps = Math.min(dt, held.age - orbitHoldSeconds) * orbitStepsPerSecond;
        turn(held.x * steps, held.y * steps, true);
      }
    } else if (remaining > 0) {
      remaining = Math.max(0, remaining - dt);
      if (!remaining) pad.classList.remove('awake');
    }
    if (remaining || pad.contains(document.activeElement)) needle.style.transform = 'rotate(' + (-yaw) + 'rad)';
  };
}
