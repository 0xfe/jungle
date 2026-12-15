/** WebGL 2 instanced geometry, directional shadow map, planar reflection and translucent weather. */
import { basis, type Frame3D, type Batch, type Material, STRIDE } from './scene';
import { depthShader, fragmentShader, vertexShader } from './shaders';

type GL = WebGL2RenderingContext;
interface Upload {
  vao:WebGLVertexArrayObject; vertices:WebGLBuffer; elements:WebGLBuffer; instances:WebGLBuffer;
  capacity:number; bytes:number;
}
interface RenderTarget { texture:WebGLTexture; framebuffer?:WebGLFramebuffer; depth?:WebGLRenderbuffer; width:number;height:number }
const materialIndex:Record<Material,number>={solid:0,leaf:1,bark:2,water:3,ground:4,glow:5,mist:6,rain:7,fur:8,lava:9,rock:10};
export interface Light { rain:number; dusk:number; wetness:number; grid:boolean }

/** Surface compile and link failures to the fallback path during startup. */
function program(gl:GL,fragment:string) {
  const id=gl.createProgram()!;
  for(const [type,source] of [[gl.VERTEX_SHADER,vertexShader],[gl.FRAGMENT_SHADER,fragment]] as const){
    const shader=gl.createShader(type)!;
    gl.shaderSource(shader,source);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(shader)??'3D shader error');
    gl.attachShader(id,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(id);
  if(!gl.getProgramParameter(id,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(id)??'3D program link error');
  const locations=new Map<string,WebGLUniformLocation|null>();
  for(let i=0;i<gl.getProgramParameter(id,gl.ACTIVE_UNIFORMS);i++){
    const name=gl.getActiveUniform(id,i)!.name;
    locations.set(name,gl.getUniformLocation(id,name));
  }
  return {id,at:(name:string)=>locations.get(name)??null};
}

/** Bind the immutable positions and indices once. Only the affine instances change per frame. */
function uploadMesh(gl:GL,batch:Batch):Upload{
  const vao=gl.createVertexArray()!,vertices=gl.createBuffer()!,elements=gl.createBuffer()!,instances=gl.createBuffer()!;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(batch.mesh.vertices),gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,elements);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(batch.mesh.indices),gl.STATIC_DRAW);
  function layout(start:number,widths:number[],stride:number,divisor:number){
    let offset=0;
    for(const w of widths){
      gl.enableVertexAttribArray(start);
      gl.vertexAttribPointer(start,w,gl.FLOAT,false,stride*4,offset*4);
      gl.vertexAttribDivisor(start++,divisor);offset+=w;
    }
  }
  layout(0,[3,3,3,1,2],12,0);
  gl.bindBuffer(gl.ARRAY_BUFFER,instances);
  layout(5,[3,3,3,3,4],STRIDE,1);
  return {vao,vertices,elements,instances,bytes:4*(batch.mesh.vertices.length+batch.mesh.indices.length),capacity:0};
}

function target(gl:GL,width:number,height:number,kind:'shadow'|'reflection'|'copy'):RenderTarget{
  const texture=gl.createTexture()!,shadow=kind==='shadow';
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texStorage2D(gl.TEXTURE_2D,1,shadow?gl.DEPTH_COMPONENT24:gl.RGBA8,width,height);
  for(const wrap of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,wrap,gl.CLAMP_TO_EDGE);
  for(const filter of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,filter,gl.LINEAR);
  if(kind==='copy')return {texture,width,height};
  const framebuffer=gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);
  let depth:WebGLRenderbuffer|undefined;
  if(shadow){
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,texture,0);
    gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
  }else{
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
    depth=gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
    gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,width,height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
  }
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('3D framebuffer unavailable');
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  return {texture,framebuffer,depth,width,height};
}

export class MeshRenderer {
  readonly name='WebGL 2 · 3D';
  private readonly gl:GL;
  private readonly main;
  private readonly depth;
  private readonly shadow:RenderTarget;
  private reflection?:RenderTarget;
  private copy?:RenderTarget;
  private readonly buffers=new Map<Batch,Upload>();
  auxiliaryBytes=0;
  draws=0;
  readonly reduced:boolean;
  constructor(private readonly canvas:HTMLCanvasElement,materials:string,shadowSize:number){
    const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,depth:true});
    if(!gl)throw new Error('WebGL 2 unavailable');
    this.gl=gl;
    const ext=gl.getExtension('WEBGL_debug_renderer_info');
    this.reduced=!!ext&&/swiftshader|llvmpipe|software rasterizer/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
    this.main=program(gl,fragmentShader(materials));
    this.depth=program(gl,depthShader);
    const resolution=this.reduced?512:shadowSize;
    this.shadow=target(gl,resolution,resolution,'shadow');
    gl.enable(gl.DEPTH_TEST);
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
  }
  private release(b:Upload){
    const gl=this.gl;
    gl.deleteVertexArray(b.vao);
    for(const buf of [b.vertices,b.elements,b.instances])gl.deleteBuffer(buf);
  }
  private free(t?:RenderTarget){
    if(!t)return;
    this.gl.deleteTexture(t.texture);
    if(t.framebuffer)this.gl.deleteFramebuffer(t.framebuffer);
    if(t.depth)this.gl.deleteRenderbuffer(t.depth);
  }
  dispose(){
    for(const b of this.buffers.values())this.release(b);
    this.buffers.clear();
    this.free(this.shadow);this.free(this.reflection);this.free(this.copy);
    this.gl.deleteProgram(this.main.id);this.gl.deleteProgram(this.depth.id);
  }
  /** Evict offscreen batches immediately. Track buffer capacity, including spare room. */
  private upload(scene:Frame3D){
    const gl=this.gl;
    this.auxiliaryBytes=0;
    for(const [batch,b] of this.buffers)if(!batch.count||scene.batches.get(batch.mesh)?.get(batch.material)!==batch){
      this.release(b);this.buffers.delete(batch);
    }
    let water=false;
    for(const group of scene.batches.values())for(const batch of group.values()){
      if(!batch.count)continue;
      if(batch.material==='water')water=true;
      let b=this.buffers.get(batch);
      if(!b){b=uploadMesh(gl,batch);this.buffers.set(batch,b);}
      gl.bindBuffer(gl.ARRAY_BUFFER,b.instances);
      if(b.capacity<batch.data.byteLength){
        gl.bufferData(gl.ARRAY_BUFFER,batch.data.byteLength,gl.DYNAMIC_DRAW);
        b.capacity=batch.data.byteLength;
      }
      gl.bufferSubData(gl.ARRAY_BUFFER,0,batch.data,0,batch.count*STRIDE);
      this.auxiliaryBytes+=b.bytes+b.capacity;
    }
    return water;
  }
  /** Rebase instanced attributes for disjoint runs of the same translucent mesh. */
  private atmosphere(scene:Frame3D){
    const gl=this.gl;
    gl.enable(gl.BLEND);gl.depthMask(false);
    for(const {batch,start,count} of scene.transparent){
      const b=this.buffers.get(batch)!;
      gl.uniform1i(this.main.at('uMaterial'),materialIndex[batch.material]);
      gl.bindVertexArray(b.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER,b.instances);
      for(let j=0;j<5;j++)gl.vertexAttribPointer(5+j,j===4?4:3,gl.FLOAT,false,STRIDE*4,(start*STRIDE+3*j)*4);
      gl.drawElementsInstanced(gl.TRIANGLES,batch.mesh.indices.length,gl.UNSIGNED_INT,0,count);
      this.draws++;
    }
    gl.depthMask(true);gl.disable(gl.BLEND);
  }
  render(scene:Frame3D,light:Light){
    const gl=this.gl;
    if(gl.isContextLost())return;
    const {width,height,yaw,pitch}=scene.camera;
    if(this.canvas.width!==width||this.canvas.height!==height){this.canvas.width=width;this.canvas.height=height;}
    if(!this.copy||!this.reflection||this.copy.width!==width||this.copy.height!==height){
      this.free(this.copy);this.free(this.reflection);
      this.copy=target(gl,width,height,'copy');
      this.reflection=target(gl,Math.ceil(width/2),Math.ceil(height/2),'reflection');
    }
    const water=this.upload(scene);
    this.auxiliaryBytes+=4*(width*height+this.shadow.width**2)+6*this.reflection.width*this.reflection.height;
    this.draws=0;
    const {sin,cos,up,forward}=basis(yaw,pitch);
    const span=Math.hypot(width,height/up)/(2*scene.scale)+2;
    const bind=(slot:number,texture:WebGLTexture|null)=>{
      gl.activeTexture(gl.TEXTURE0+slot);gl.bindTexture(gl.TEXTURE_2D,texture);
    };
    const setup=(p:typeof this.main)=>{
      gl.useProgram(p.id);
      gl.uniform4f(p.at('uBasis'),cos,sin,up,forward);
      gl.uniform2f(p.at('uScreen'),2*scene.scale/width,2*scene.scale/height);
      gl.uniform2f(p.at('uSize'),width,height);
      gl.uniform2f(p.at('uOrigin'),scene.x,scene.y);
      gl.uniform2f(p.at('uSun'),-.71-.64*light.dusk,.24+.19*Math.sin(scene.time*.009));
      gl.uniform1f(p.at('uSpan'),span);
      gl.uniform1f(p.at('uTime'),scene.time);
      gl.uniform1f(p.at('uRain'),light.rain);
      gl.uniform1f(p.at('uWet'),light.wetness);
      gl.uniform1f(p.at('uDusk'),light.dusk);
      gl.uniform1f(p.at('uReduced'),Number(scene.reduced));
      gl.uniform1f(p.at('uGrid'),Number(light.grid));
    };
    const pass=(id:number,stage:'opaque'|'water')=>{
      const {at}=id===1?this.depth:this.main;
      gl.uniform1i(at('uPass'),id);
      for(const [batch,b] of this.buffers){
        const m=batch.material;
        if(stage!==(m==='water'?'water':m==='mist'||m==='rain'?'air':'opaque'))continue;
        if(id===1&&(m==='ground'||m==='glow'))continue;
        if(id===2&&(m==='ground'||scene.reduced))continue;
        gl.uniform1i(at('uMaterial'),materialIndex[m]);gl.bindVertexArray(b.vao);
        gl.drawElementsInstanced(gl.TRIANGLES,batch.mesh.indices.length,gl.UNSIGNED_INT,0,batch.count);
        this.draws++;
      }
    };
    gl.disable(gl.BLEND);gl.depthMask(true);
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.shadow.framebuffer!);
    gl.viewport(0,0,this.shadow.width,this.shadow.height);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    setup(this.depth);pass(1,'opaque');
    setup(this.main);
    gl.uniform1i(this.main.at('uDepth'),0);gl.uniform1i(this.main.at('uReflection'),1);gl.uniform1i(this.main.at('uRefraction'),2);
    bind(0,this.shadow.texture);bind(1,this.copy.texture);bind(2,this.copy.texture);
    gl.clearColor(0,0,0,0);
    if(water){
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.reflection.framebuffer!);
      gl.viewport(0,0,this.reflection.width,this.reflection.height);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);pass(2,'opaque');
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,width,height);
    gl.clearColor(.29,.45,.37,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    pass(0,'opaque');
    if(water){
      bind(1,this.reflection.texture);bind(2,this.copy.texture);
      gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,width,height);
      pass(0,'water');
    }
    this.atmosphere(scene);gl.bindVertexArray(null);
  }
}
