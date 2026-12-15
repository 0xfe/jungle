/** Shared pose blending, feather fans, gripping feet and aquatic deformation. */
import { bone, type RGB, type Mesh, type V3 } from '../../src/iso/bake/mesh';
/** Smooth endpoint registration shared by authored posture transitions. */
export const smooth=(t:number):number=>{const u=Math.max(0,Math.min(1,t));return u*u*(3-2*u);};
export function feedingBlend(clip:string,p:number):number {
 return clip==='feedDown'?smooth(p):clip==='feedUp'?smooth(1-p):clip==='forage'||clip==='graze'?1:0;
}
/** Transform each indexed vertex once; callers supply the matching normal transform. */
export function transformMesh(mesh:Mesh,position:(p:V3)=>V3,normal:(n:V3)=>V3=n=>n):Mesh {
 const seen=new Set<Mesh[number]['vertices'][number]>();
 for(const triangle of mesh)for(const vertex of triangle.vertices){
  if(seen.has(vertex))continue;seen.add(vertex);vertex.position=position(vertex.position);
  const n=normal(vertex.normal),length=Math.hypot(...n);vertex.normal=[n[0]/length,n[1]/length,n[2]/length];
 }
 return mesh;
}

/** Parameters shared by the 3D wings, counterbalancing tail and gripping toes. */
export function birdPose(clip: string, phase: number) {
  const flying = clip === 'travel', dive = clip === 'dive';
  const land = clip === 'land', launch = clip === 'takeoff';
  const arc = Math.sin(Math.PI * phase) ** 2;
  const open = flying ? 1 : dive ? 1 - .64 * arc : land ? smooth(1 - phase) : launch ? smooth(phase) : 0;
  // Land frame 12 of 15 is the toucan's exact contact. Leave the toes fixed as the wings fold.
  const tuck = land ? smooth(1 - phase / .8) : launch ? smooth((phase - .12) / .72) : flying || dive ? 1 : 0;
  const angle = phase * Math.PI * 2;
  // A brisk downstroke and slower recovery. Tip flex trails the wrist, including the reversal.
  const beat = angle + .18 * Math.sin(angle);
  const stroke = flying ? -Math.sin(beat) : land ? arc * .78 : launch ? arc * .92 : 0;
  const recovery = flying ? Math.max(0, -Math.cos(beat)) : 0;
  const flex = flying ? -.36 * Math.sin(beat - .72) : .36 * (land || launch ? arc : 0) + .36 * Math.sin(.72) * open;
  return { open, tuck, stroke, recovery, flex };
}

/** Feather fans bridge the elbow and wrist. Sweep the outer primaries on the recovery stroke. */
export function birdWing(mesh: Mesh, side: number, pose: ReturnType<typeof birdPose>,
  span: number, shoulderZ: number, coverts: RGB, tips: RGB, broad = false) {
  const { open, stroke, recovery, flex } = pose;
  const reach = open * (1 - .22 * recovery);
  const root: V3 = [.08, side * .11, shoulderZ];
  const elbow: V3 = [-.13 + .09 * reach, side * (.17 + span * .33 * reach), shoulderZ + stroke * span * .24];
  const wrist: V3 = [-.21 + .26 * reach, side * (.16 + (span * .72 - .16) * reach), shoulderZ - .07 * (1 - open) + stroke * span * .46];
  bone(mesh, root, elbow, broad ? .115 : .07, coverts);
  bone(mesh, elbow, wrist, broad ? .092 : .056, coverts);
  const chord = broad ? .56 : .36;
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const start: V3 = [elbow[0] + (wrist[0] - elbow[0]) * t, elbow[1] + (wrist[1] - elbow[1]) * t,
      elbow[2] + (wrist[2] - elbow[2]) * t];
    const tip: V3 = [
      start[0] - chord * (.68 + .18 * t + .19 * open * Math.sin(Math.PI * t)),
      start[1] + side * (open * span * .31 * t + .035),
      start[2] - .06 + span * t * flex * .49,
    ];
    bone(mesh, start, tip, (broad ? .075 : .047) * (1 - .25 * t), i > 4 ? tips : coverts);
  }
}

/** Two opposed pairs curve around a branch. Retract the toes with the ankle in flight. */
export function perchFoot(mesh: Mesh, side: number, tuck: number, color: RGB, paired = true) {
  const ankle: V3 = [-.12 * tuck, side * .075, .038 + .145 * tuck];
  bone(mesh, [-.045, side * .064, .235], ankle, .018, color);
  for (const direction of [-1, 1]) {
    const toes = paired ? [-1, 1] : direction > 0 ? [-1, 0, 1] : [0];
    for (const toe of toes) {
      const y = ankle[1] + toe * .027;
      const bend: V3 = [ankle[0] + direction * .065 * (1 - .6 * tuck), y, ankle[2] - .011];
      const tip: V3 = [bend[0] - direction * .012, y, ankle[2] - .060];
      bone(mesh, ankle, bend, .013, color);
      bone(mesh, bend, tip, .011, color);
    }
  }
}

/** Pass a wave along the spine and through the fin. Shear normals by the inverse transpose. */
export function swimWave(mesh: Mesh, phase: number, length: number, amplitude: number, vertical = false) {
  const seen = new Set<Mesh[number]['vertices'][number]>();
  for (const triangle of mesh) for (const v of triangle.vertices) {
    if (seen.has(v)) continue;
    seen.add(v);
    const [x,y,z] = v.position;
    if (x >= 0) continue;
    const t = -x / length, a = phase * Math.PI * 2 - 2.6 * t;
    const offset = amplitude * t * t * Math.sin(a);
    const slope = -amplitude * t * (2 * Math.sin(a) - 2.6 * t * Math.cos(a)) / length;
    v.position = vertical ? [x,y,z + offset] : [x,y + offset,z];
    const [nx,ny,nz] = v.normal, dx = nx - slope * (vertical ? nz : ny);
    const scale = Math.hypot(dx,ny,nz);
    v.normal = [dx / scale, ny / scale, nz / scale];
  }
}
