/** Immutable animal markings painted directly onto the topology of the rib cage. */
import { Geometry, type Point } from '../../iso/three/geometry';
import { TAU } from '../animation';
import { INK, type Rig } from './wildlife-rig';

type Pattern = 'deer'|'tiger'|'zebra'|'jaguar'|'giraffe';
/** The only inputs are species, authored form and the discrete mesh detail tier. */
const coats = new Map<string, Geometry>();

/** Bend stripes around the shoulder. Flank spots are staggered with a dark outer rosette. */
function pigment(kind:Pattern, coat:number, form:number, x:number, theta:number):number {
  const flank = Math.acos(Math.cos(theta));
  const along = x + .07*Math.sin(theta*2+form+3*x) + .019*Math.sin(theta*5+1.5*x);
  if (kind==='deer') {
    // Offset each row a little. A mark is part of the hide at every camera angle.
    const row = Math.round((flank-.407)*2.25);
    const u = x*3.45 + row*.311 + form*.038;
    const v = (flank-.407)*2.25-row;
    if (Math.abs(x)<.728 && row>=0 && row<3 && (u-Math.round(u))**2+.75*v*v<.041) return 0xffeac4;
    return flank>2.19?0xeab972:coat;
  }
  if (kind==='tiger' || kind==='zebra') {
    const zebra=kind==='zebra';
    const turn = along*(zebra?5.3:3.71)+.185*Math.sin(9*x + theta*1.81);
    const thickness = zebra?.222:.196+.058*Math.cos(12*x)-.056*flank;
    if (Math.abs(turn-Math.round(turn))<thickness) return INK;
    return !zebra && flank>2.28?0xffe2ad:coat;
  }
  const patches=kind==='giraffe';
  const row = Math.round(flank*(patches?2.03:2.21));
  const shift = .5*(row%2)+.16*Math.sin(form+row*3);
  const column = x*(patches?3.17:3.9)+shift+.07*Math.sin(5*theta);
  const u = column-Math.round(column);
  const v = flank*(patches?2.03:2.21)-row+.046*Math.sin(18*x);
  if (patches) {
    const edge = Math.abs(u)**3+Math.abs(v)**3;
    return edge<.075 && flank<2.36 ? 0x975120 : coat;
  }
  const d = u*u+v*v;
  return d<.10 && d>.015 ? INK : flank>2.25?0xffdd98:coat;
}

/** Duplicate shared vertices to keep one flat pigment per small facet.
 * Radius and normals remain smooth and continuous, even across the back seam. */
function coatMesh(kind:Pattern, coat:number, form:number, level:number):Geometry {
  const key=kind+':'+form+':'+level;
  const cached=coats.get(key);
  if(cached) return cached;
  const g=new Geometry();
  const columns=[26,42,72][level]!, rings=[10,18,32][level]!;
  const point=(u:number,v:number):Point=>{
    const a=u*Math.PI-Math.PI*.5;
    const c=Math.cos(a);
    return [Math.sin(a),Math.sin(v)*c,Math.cos(v)*c];
  };
  for(let i=0;i<columns;i++) {
    const left=i/columns,right=(i+1)/columns;
    for(let j=0;j<rings;j++){
      const start=j*TAU/rings,end=(j+1)*TAU/rings;
      const color=pigment(kind,coat,form,Math.sin(((left+right)*.5-.5)*Math.PI),(start+end)*.5);
      const a=point(left,start), b=point(right,start), c=point(right,end), d=point(left,end);
      const k=g.vertex(a,a,color);
      g.vertex(b,b,color);g.vertex(c,c,color);g.vertex(d,d,color);
      if(i+1<columns)g.face(k,k+1,k+2);
      if(i>0)g.face(k,k+2,k+3);
    }
  }
  coats.set(key,g);
  return g;
}

/** Smooth silhouettes from the waterline up to close inspection. */
export function drawCoat(r:Rig, kind:Pattern, coat:number, z:number, radii:Point, sway=0, pitch=0):void {
  const g=coatMesh(kind,coat,r.form,r.close?2:r.detail?1:0);
  r.scene.add(g,r.point([kind==='deer'?-.045:0,sway,z]),[radii[0]*r.scale,radii[1]*r.scale,radii[2]*r.scale],
    [0,-pitch,r.heading],0xffffff,'fur');
}
