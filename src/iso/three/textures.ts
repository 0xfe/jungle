/** Tileable material studies. Generate once per context without a canvas, image downloads or a bake.
 * R is relief and tonal variation, G a second pigment, BA signed normal slopes. The texture
 * array keeps every mip level isolated, even when one blade covers a fraction of a pixel. */
import { clamp, hash, lerp, random } from '../math';

/** Power of two for wrapped brush strokes and the complete mip chain. */
export const textureSide = 256;
const side = textureSide, area = side * side;
export const surfaces = ['leaf', 'palm', 'bark', 'litter', 'gravel', 'fur', 'hide', 'feather',
  'scale', 'rock', 'timber', 'stone', 'metal', 'cloth', 'ceramic', 'ripple'] as const;
type Surface = typeof surfaces[number];
/** Include every mip level down to one texel per layer. */
export const textureBytes = surfaces.length * 4 * (4 * area - 1) / 3;

/** Wrap in both axes. A brush can cross any edge, including a corner. */
const at = (x: number, y: number) => (x & (side-1)) + (y & (side-1))*side;
const fade = (x: number) => x*x*(3-2*x);
const line = (distance: number) => Math.max(0, 1-Math.abs(distance));
const fract = (x: number) => x - Math.floor(x);

/** A small periodic lattice. Reuse the fields across material studies. */
function weave(width: number, height: number): Float32Array {
  const map = new Float32Array(area);
  for (let y=0; y<side; y++) {
    const v = y*height/side, j = Math.floor(v), fy = fade(v-j);
    for (let x=0; x<side; x++) {
      const u = x*width/side, i = Math.floor(u), fx = fade(u-i);
      const a = (i+1)%width, b = (j+1)%height;
      const seed = 650*width+height;
      map[at(x,y)] = lerp(lerp(hash(i,j,seed), hash(a,j,seed), fx),
        lerp(hash(i,b,seed), hash(a,b,seed), fx), fy)-.5;
    }
  }
  return map;
}

/** Distance between the two nearest nuclei. Warping the result makes a broken network
 * of hide creases or cooled basalt cracks. Both distance and lookup are periodic. */
function fractures(): Float32Array {
  const field = new Float32Array(area);
  const count = 13;
  for (let y=0; y<side; y++) for (let x=0; x<side; x++) {
    const u = x*count/side, v = y*count/side;
    let first=10, second=10;
    for (let j=Math.floor(v)-1; j<=Math.floor(v)+1; j++)
      for (let i=Math.floor(u)-1; i<=Math.floor(u)+1; i++) {
        const a=(i+count)%count, b=(j+count)%count;
        const dx=i+.18+.64*hash(a,b,73)-u, dy=j+.18+.64*hash(a,b,97)-v;
        const d=dx*dx+dy*dy;
        second=Math.min(second,Math.max(first,d));
        first=Math.min(first,d);
      }
    field[at(x,y)] = Math.sqrt(second)-Math.sqrt(first);
  }
  return field;
}

/** Encode the derivative of the final surface after all marks have been applied.
 * A central difference preserves the direction of the relief as detail fades. */
function normals(data: Uint8Array) {
  for (let y=0; y<side; y++) for (let x=0; x<side; x++) {
    const i=at(x,y)*4;
    data[i+2]=clamp(128+data[at(x-1,y)*4]!-data[at(x+1,y)*4]!,0,255);
    data[i+3]=clamp(128+data[at(x,y-1)*4]!-data[at(x,y+1)*4]!,0,255);
  }
}

/** Tapered, turned brush marks for undergrowth, individual hairs and rounded stones.
 * The off-center highlight gives pebbles and dead leaves a rolled edge. */
function scatter(data: Uint8Array, kind: 'litter'|'gravel'|'fur') {
  const fur=kind==='fur', pebble=kind==='gravel';
  const rand=random(fur?71:pebble?32:660);
  const count=fur?4000:pebble?560:440;
  for (let j=0;j<count;j++) {
    const x=rand()*side, y=rand()*side;
    const angle=fur?.29*Math.sin(4*Math.PI*y/side)+.25*(rand()-.5):rand()*Math.PI;
    const a=Math.cos(angle), b=Math.sin(angle);
    const length=fur?3+rand()*11:pebble?1+rand()**3*8:4+rand()*11;
    const width=fur?.65+rand()*.62:pebble?length*(.44+rand()*.5):length*(.08+rand()*.27);
    const tint=rand(), dry=!fur&&!pebble&&tint>.72;
    const value=(rand()-.48)*(fur?148:119);
    const rx=Math.abs(a)*length+Math.abs(b)*width, ry=Math.abs(b)*length+Math.abs(a)*width;
    for(let py=Math.floor(y-ry);py<=y+ry;py++) for(let px=Math.floor(x-rx);px<=x+rx;px++) {
      const s=((px-x)*a+(py-y)*b)/length, t=((py-y)*a-(px-x)*b)/width;
      const r=s*s+t*t;
      if(r>=1)continue;
      const i=at(px,py)*4, strength=Math.min(1, (1-r)*(fur?1.2:6));
      const pigment=value+(fur?0:pebble?32-57*r+24*t:60*t+32*line(8*t));
      data[i]=clamp(data[i]!+pigment*strength,0,255);
      if(!fur)data[i+1]=lerp(data[i+1]!,dry?255:tint*140,strength);
    }
  }
}

/** Generate the full array once, sharing the slow cellular and grain fields. */
export function surfacePixels(): Uint8Array {
  const pixels=new Uint8Array(area*surfaces.length*4);
  const layers={} as Record<Surface,Uint8Array>;
  surfaces.forEach((surface,i)=>{layers[surface]=pixels.subarray(i*area*4,(i+1)*area*4);});
  const cloud=weave(6,6), chip=weave(29,29), grain=weave(99,99);
  const grainY=weave(44,6), grainX=weave(9,54), cell=fractures();
  const tau=Math.PI*2;
  let pixel=0;
  function paint(map:Uint8Array, height:number, pigment:number) {
    map[pixel]=clamp(128+height,0,255);
    map[pixel+1]=clamp(128+pigment,0,255);
  }
  for(let y=0;y<side;y++)for(let x=0;x<side;x++,pixel+=4){
    const i=at(x,y), u=x/side, v=y/side;
    const cloudiness=cloud[i]!, mottling=chip[i]!, graininess=grain[i]!;
    const grit=graininess*65+(hash(x,y,93)-.5)*45;
    const split=cell[at(Math.round(x+cloudiness*9+2*mottling),Math.round(y+cloud[at(y,x)]!*8))]!;
    const cracked=line(split*10);
    const coarse=cloudiness*63+mottling*55+grit;
    // Blade centerline and curved secondaries. An aged edge carries a yellow pigment.
    const offset=Math.abs(u-.5);
    const spine=line(offset*39);
    const branch=fract(7*v-2.9*offset+2.3*offset*offset+cloudiness*.15);
    const secondary=line((branch-.5)*8);
    const stria=fract(24*v-4*offset+.26*cloudiness);
    const patina=cloudiness*143+mottling*93+Math.max(0,offset-.355)*565;
    paint(layers.leaf,coarse*.55+spine*117+secondary*87+38*(branch-.5),patina);
    paint(layers.palm,coarse*.47+spine*111+line((stria-.5)*8)*74+64*(stria-.5),patina);

    // Wood growth follows the branch axis. Narrow fissures interrupt larger ridges.
    const warp=at(Math.round(x+13*cloudiness+3*mottling),y);
    const channels=grainY[warp]!;
    paint(layers.bark,coarse*.7+channels*214-54*cracked,cloudiness*256+grit);
    const rings=Math.sin(tau*(21*v+.71*cloudiness+.27*mottling));
    paint(layers.timber,36*rings+118*grainX[i]!+coarse*.48,cloudiness*160+grit);

    paint(layers.litter,coarse*1.1,cloudiness*90+mottling*129);
    paint(layers.gravel,coarse,cloudiness*180+grit);
    paint(layers.rock,coarse*1.25-105*cracked,cloudiness*242+mottling*105-60*cracked);
    paint(layers.stone,coarse*.83-39*cracked,176*cloudiness+grit);

    // Uneven directional tufts, deeply creased skin, staggered coverts and overlapping scales.
    paint(layers.fur,coarse*.61+grainX[i]!*91,grainX[i]!*136+cloudiness*117);
    paint(layers.hide,coarse*.69+31*split-75*cracked+39*grainX[i]!,cloudiness*146+mottling*63);
    const row=Math.floor(v*8), across=fract(v*8)-.5;
    const barb=fract(8*u+(row%2)*.5+across*across*1.4+.12*cloudiness);
    const quill=line(across*14);
    paint(layers.feather,coarse*.38+quill*48+(barb-.5)*112-61*line(barb*7),barb*179-90+grit);
    const arc=fract(13*u+(Math.floor(v*16)%2)*.5+1.88*(fract(v*16)-.5)**2+.1*cloudiness);
    paint(layers.scale,coarse*.42+(arc-.5)*116-80*line(arc*9),arc*206-104+grit);

    // Woven cloth, brushed alloys, fired glaze and a band-limited capillary ripple field.
    const weaveX=Math.sin(tau*32*u), weaveY=Math.cos(tau*32*v);
    paint(layers.cloth,58*weaveX*weaveY+coarse*.58,cloudiness*173+grit);
    paint(layers.metal,coarse*.32+grainX[i]!*89+27*Math.sin(tau*88*v+.4*cloudiness),coarse);
    paint(layers.ceramic,coarse*.5-42*cracked,cloudiness*240+mottling*84);
    paint(layers.ripple,coarse*.24+grainX[i]!*75+51*Math.sin(tau*(13*v+.9*cloudiness+.27*mottling)),coarse);
  }
  scatter(layers.fur,'fur');
  scatter(layers.litter,'litter');
  scatter(layers.gravel,'gravel');
  for(const map of Object.values(layers))normals(map);
  return pixels;
}
