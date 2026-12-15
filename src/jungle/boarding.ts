/** Physical dimensions shared by the visitor controller, deck and foot placement.
 * Distances are measured from the landing center along the craft's forward axis. */
export const AIRLOCK = {
  cabin: .035,
  bulkhead: .128,
  threshold: .362,
  foot: .672,
  halfWidth: .085,
  deck: .076,
  headroom: .329,
} as const;

/** Map a world coordinate to a linear station on the boarding ramp. */
export function rampStation(x:number, y:number, shipX:number, shipY:number, heading:number) {
  return (x-shipX)*Math.cos(heading) + (y-shipY)*Math.sin(heading);
}
