/** Flight mechanics in model space. The controller supplies unwrapped beats or one-shot progress. */
import { birdPose, smooth } from '../../../scripts/art/pose-tools';
import { TAU } from '../animation';
import type { Bird } from './wildlife-birds';

/** Turning in radians/s, climb and horizontal speed in world tiles/s. */
export interface Airspeed { turn:number; climb:number; speed:number }

/** A stopped beat clock means the bird is gliding. Keep feather adjustments and
 * banking live, but do not synthesize wing strokes independently of the motor. */
export function liveWingPose(kind:Bird,state:string,phase:number,clock:number,velocity?:Airspeed) {
  const travel=state==='travel'||state==='approach';
  const launch=state==='takeoff', land=state==='land', dive=state==='dive';
  const raptor=kind==='hawk'||kind==='vulture', small=kind==='kingfisher'||kind==='parakeet';
  const base=birdPose(state==='approach'?'travel':state,phase);
  const envelope=Math.sin(phase*Math.PI)**2;
  const returning=dive&&kind==='kingfisher';
  // A kingfisher brakes, folds against the water, then beats up towards its perch.
  const transfer=returning?smooth(phase/.16)*smooth((1-phase)/.14):1;
  const open=launch?smooth(phase/.49):land?smooth((1-phase)/.48):base.open*transfer;
  const tuck=base.tuck*transfer;
  const cycles=travel?phase:phase*(small?3:2);
  const angle=cycles*TAU;
  const attack=angle+.28*Math.sin(angle)+.052*Math.sin(2*angle);
  const correction=.055*Math.sin(4.37*clock)+.024*Math.cos(7.7*clock);
  // Slow wrist return after a hard downstroke. Vary effort over several beats.
  const transition=launch||land?envelope:returning?smooth((phase-.51)/.14)*transfer:0;
  const drive=travel?1:transition;
  const effort=drive*(.94+.096*Math.sin(2.41*cycles+clock)+.061*Math.cos(3.66*clock));
  const stroke=-(small?1.05:raptor?.81:.92)*Math.sin(attack)*effort;
  const recovery=Math.max(0,-Math.cos(attack))*drive;
  const flex=.31*(Math.cos(attack)-1)*effort-.29*Math.sin(attack)*effort;
  const brake=land?envelope:state==='approach'?.24:0;
  // For +X travel a positive yaw points into +Y, so the +Y wing must drop.
  const speed=velocity?.speed??0;
  const flying=travel||dive;
  const bank=flying ? -.55*Math.atan((velocity?.turn??0)*speed*2.15) : 0;
  const slope=flying ? .48*Math.atan2(velocity?.climb??0,.43+speed) : 0;
  const pitch=slope+.28*brake+(launch?.24*envelope:0)-.043*stroke;
  const heave=-.049*stroke+.019*effort*(Math.cos(attack)-1);
  const trim=open*(.095+correction)+.3*brake+(launch?.15*envelope:0);
  return {open,tuck,stroke,flex,recovery,brake,bank,pitch,heave,trim};
}
