/** Indexed, vertex-colored geometry shared between Node and instanced WebGL. */
export type Point = readonly [number, number, number];
/** Hex RGB or byte triple. */
export type Tint = number | Point;
export const WHITE = 0xffffff;
export class Geometry {
  /** x,y,z, normal xyz, color rgb, wind weight, u,v */
  readonly vertices:number[]=[];
  readonly indices:number[]=[];
  vertex(p:Point, normal:Point, color:Tint=WHITE, wind=0, u=0,v=0):number {
    const [r,g,b]=rgb(color);
    return this.vertices.push(...p,...normal,r/255,g/255,b/255,wind,u,v)/12-1;
  }
  face(a:number,b:number,c:number):void { this.indices.push(a,b,c); }
  tri(a:Point,b:Point,c:Point,color:Tint=WHITE,wind=0):void {
    const n=normalOf(a,b,c);
    this.face(this.vertex(a,n,color,wind),this.vertex(b,n,color,wind),this.vertex(c,n,color,wind));
  }
  quad(a:Point,b:Point,c:Point,d:Point,color:Tint=WHITE,wind=0):void {
    const n=normalOf(a,b,c);
    const i=this.vertex(a,n,color,wind,0,0),j=this.vertex(b,n,color,wind,1,0);
    const k=this.vertex(c,n,color,wind,1,1),l=this.vertex(d,n,color,wind,0,1);
    this.face(i,j,k);this.face(i,k,l);
  }
}
export function rgb(t:Tint):Point { return typeof t==='number'?[t>>16&255,t>>8&255,t&255]:t; }
export function normalOf(a:Point,b:Point,c:Point):Point{
  const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],u=c[0]-a[0],v=c[1]-a[1],w=c[2]-a[2];
  const i=y*w-z*v,j=z*u-x*w,k=x*v-y*u,length=Math.hypot(i,j,k)||1;
  return [i/length,j/length,k/length];
}

/** Unit sphere meshes shared between all articulated instances of each detail level. */
const spheres = new Map<number, Geometry>();
export function sphere(segments: number): Geometry {
  const existing = spheres.get(segments);
  if (existing) return existing;
  const mesh = new Geometry(), rows = Math.max(3, Math.ceil(segments * .6));
  for (let j = 0; j <= rows; j++) {
    const lat = j * Math.PI / rows;
    for (let i = 0; i < segments; i++) {
      const lon = i * 2 * Math.PI / segments;
      const p: Point = [Math.cos(lon)*Math.sin(lat), Math.sin(lon)*Math.sin(lat), Math.cos(lat)];
      const a = mesh.vertex(p,p,WHITE,0,i/segments,j/rows);
      if (!j) continue;
      const b = i+1===segments ? a+1-segments : a+1;
      if (j>1) mesh.face(a-segments,a,b-segments);
      if (j<rows) mesh.face(b-segments,a,b);
    }
  }
  spheres.set(segments,mesh);
  return mesh;
}

/** Capped frustum along +Z from 0 to 1. Round taper to keep the primitive cache bounded. */
const cylinders = new Map<string, Geometry>();
export function cylinder(sides:number, taper:number):Geometry {
  taper=Math.round(taper*4)/4;
  const key=sides+'/'+taper;
  const existing=cylinders.get(key);
  if(existing)return existing;
  const mesh=new Geometry();
  for(let i=0;i<sides;i++){
    const angle=i*Math.PI*2/sides,x=Math.cos(angle),y=Math.sin(angle);
    const n:Point=[x,y,1-taper], bottom:Point=[x,y,0],top:Point=[x*taper,y*taper,1];
    const a=mesh.vertex(bottom,n),b=mesh.vertex(top,n),next=i===sides-1?0:a+2;
    mesh.face(a,next,b);
    if(taper)mesh.face(b,next,next+1);
  }
  for(const end of [0,1]){
    if(end&&!taper)continue;
    const n:Point=[0,0,end?1:-1],center=mesh.vertex([0,0,end],n);
    for(let i=0;i<sides;i++){
      const r=end?taper:1, angle=i*Math.PI*2/sides;
      const a=mesh.vertex([r*Math.cos(angle),r*Math.sin(angle),end],n);
      const b=i===sides-1?center+1:a+1;
      mesh.face(center,end?a:b,end?b:a);
    }
  }
  cylinders.set(key,mesh);
  return mesh;
}
