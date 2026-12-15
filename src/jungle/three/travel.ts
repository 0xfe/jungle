/** Continuous camera offsets in screen space, independent of world generation and wall time. */
import { CONFIG } from '../../config';

/** Advance this clock only during automatic travel. Manual control holds the exact pose.
 * Different periods keep a rise from always coinciding with the same turn. */
export function travelPose(seconds: number) {
  const { driftPeriod, driftYaw, driftElevation, driftSpeed } = CONFIG.camera;
  const phase = seconds * 2 * Math.PI / driftPeriod;
  const radians = Math.PI / 180;
  return {
    yaw: radians * driftYaw * (.78 * Math.sin(phase) + .22 * Math.sin(phase * 1.71)),
    pitch: radians * driftElevation * (.75 * Math.sin(phase * 1.29) + .25 * Math.sin(phase * .59)),
    // Keep a positive speed along the local screen-right vector through the whole orbit.
    speed: driftSpeed * (1 + .10 * Math.sin(.83 * phase) - .05 * Math.sin(1.63 * phase)),
  };
}

/** Show a silent moving preview on ordinary visits. Studies wait at their exact start frame. */
export function previewMotion(fixed: boolean, reduced: boolean): boolean {
  return CONFIG.camera.drift && !CONFIG.startup.paused && !fixed && !reduced;
}

/** Ease closer during the last three seconds of a six-second descent and hatch opening.
 * Leave space for the crew on portrait screens. Caller-supplied close views stay intact. */
export function landingZoom(seconds: number, from: number, width: number, height: number): number {
  const fit = Math.min(width / 340, height / 186, CONFIG.camera.maxZoom);
  const u = Math.min(1, Math.max(0, (seconds - 3) / 4.2));
  return from + Math.max(0, fit - from) * u * u * (3 - 2 * u);
}
