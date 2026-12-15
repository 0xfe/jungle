/** Live fawn, doe and buck sharing the atlas artist's continuous hoof and head poses. */
import { deerPose } from '../../../scripts/art/deer-model';
import { clamp, lerp } from '../../iso/math';
import type { Point } from '../../iso/three/geometry';
import { type DeerClip, HEAD_SECONDS, TAU } from '../animation';
import { drawCoat } from './wildlife-coats';
import { INK, IVORY, SIDES, glance, offset, twitch, type Rig } from './wildlife-rig';

/** Solve the foot height at its own ground position and let the knee absorb the change. */
export function hoofOnSlope(r: Rig, foot: Point, knee: Point): [Point, Point] {
  const delta = r.ground(foot[0], foot[1]);
  return [offset(foot, 0, 0, delta), offset(knee, 0, 0, delta*.44)];
}

/** A stopped deer can chew or turn its head without changing the phase of its legs. */
export function drawDeer(r: Rig, actionTime: number): void {
  const clip = (r.state === 'lower' ? 'raise' : r.state) as DeerClip | 'lieDown' | 'lying' | 'shift';
  let phase = r.phase - Math.floor(r.phase);
  if (clip === 'raise') phase = r.state === 'lower' ? 1 - clamp(actionTime / HEAD_SECONDS,0,1) : clamp(actionTime / HEAD_SECONDS,0,1);
  else if (clip === 'play' || clip === 'groom') phase = clamp(actionTime / 4,0,1);
  else if (clip === 'lieDown') phase = r.phase;
  else if (clip === 'graze' || clip === 'look') phase = r.clock / 1.5 % 1;
  const pose = deerPose(clip, phase);
  const coat = [0xc27a38, 0xa45f32, 0xe69248][r.form]!;
  const base = .88 + pose.bob;
  const belly = .29 + .008*r.breath;
  const walking=clip==='walk',running=clip==='run';
  const sway=walking?.023*Math.sin(phase*TAU-.94):0;
  const rock=(running?.106:walking?.034:0)*Math.cos(phase*TAU-.68);
  drawCoat(r,'deer',coat,base,[.596,.225,belly],sway,rock);
  r.oval([-.06,sway,base-.125],[.495,.196,.187],0xe8bc7c,rock);
  r.oval([-.42,sway,base-.035-.42*rock],[.248,.239,.315],coat);
  r.oval([.34,sway,base-.02+.34*rock],[.237,.218,.286],coat);
  r.span([-.43,sway,base+.224-.43*rock],[.33,sway,base+.229+.33*rock],.077,0x985028,.06);

  for (let leg=0; leg<4; leg++) {
    const [foot,knee] = hoofOnSlope(r,pose.feet[leg]!,pose.knees[leg]!);
    const anchor = pose.hips[leg]!;
    const hip = offset(anchor,0,sway,anchor[0]*rock);
    const fore = leg%2 === 1;
    r.rod(hip,knee,fore?.083:.114,coat,.5);
    r.span(hip,offset(knee,0,0,.065),fore?.077:.099,coat);
    r.oval(knee,[.047,.043,.055],coat);
    r.rod(knee,foot,.036,0x774229);
    r.oval(offset(foot,.015,0,-.006),[.059,.039,.038],0x382b25);
  }

  // Ears, antlers and muzzle follow the same head turn. The hoof path stays untouched.
  const look=glance(r.clock)*(clip==='look'?.82:walking?.28:.11)*pose.headUp;
  const h = offset(pose.head,-.15*look*look,.19*look,.26*rock+.041*Math.abs(look));
  const neck:Point = [.38,sway,base+.047+.38*rock];
  r.rod(neck,h,.145,coat,.75);
  r.span(neck,h,.125,coat);
  r.span(offset(neck,.043,0,-.108),offset(h,.025,0,-.069),.065,IVORY);
  const pitch = lerp(-.65,.13,pose.headUp)+rock*.25;
  const point = (x: number, y: number, z: number): Point => {
    const forward=x*Math.cos(pitch)-z*Math.sin(pitch);
    return offset(h,forward*Math.cos(look)-y*Math.sin(look),forward*Math.sin(look)+y*Math.cos(look),
      z*Math.cos(pitch)+x*Math.sin(pitch));
  };
  const chew=(1-pose.headUp)*.014*Math.sin(r.clock*7.2+.43*r.breath);
  r.oval(h,[.203,.112,.133],coat,pitch,look);
  r.oval(point(.17,0,-.032),[.147,.081,.077],coat,pitch,look);
  r.oval(point(.2,chew,-.079+chew),[.117,.067,.046],IVORY,pitch+chew,look);
  r.oval(point(.294,0,-.043),[.044,.068,.042],INK,pitch,look,0,'solid');
  for (const side of SIDES) {
    r.eye(point(.052,side*.099,.029),side,.027,IVORY,look);
    const ear = point(-.087,side*.076,.065);
    const alert=twitch(r.clock*1.42,side);
    const earTip = point(-.15 + .024*Math.sin(r.clock*2.3+side)+.135*alert,side*(.245+.062*alert),.317-.063*alert);
    r.span(ear,earTip,.066,coat,.052);
    if (r.detail) r.span(offset(ear,.025),offset(earTip,.026,0,-.022),.046,0xe2a584,.032);
    if (r.form !== 0) continue;
    const fork = point(-.17,side*.15,.374);
    const tip = point(-.256,side*.251,.563);
    r.rod(point(-.09,side*.055,.1),fork,.035,0x785039);
    r.rod(fork,tip,.029,0xd1a970,.25);
    r.rod(fork,point(-.025,side*.208,.494),.021,0xdebc82,.25);
    if (r.close) r.rod(point(-.139,side*.116,.265),point(-.014,side*.132,.348),.018,0xe5c587,.25);
  }
  const flag=twitch(r.clock*.79,1);
  r.span([-.58,sway,base+.04-.58*rock],[-.78+.043*flag,.032*Math.sin(r.clock*2.7)+.11*flag,
    base+.135-.67*rock+.109*flag],.067,IVORY,.055);
}
