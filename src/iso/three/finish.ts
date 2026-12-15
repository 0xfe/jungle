/** Object-space materials shared by the reflection and main passes. Keep color and
 * light separate so skimming sunlight reveals the same relief as a moving shadow. */
import { surfaces } from './textures';

/** Bind layer numbers from the generator. All lookups repeat, including signed UVs. */
export const surfaceGLSL = `
uniform highp sampler2DArray uSurfaces;
uniform vec2 uTileOrigin;
${surfaces.map((name,index)=>'const float map_'+name+'='+index+'.;').join('\n')}

vec4 detailMap(float layer,vec2 uv){
  return texture(uSurfaces,vec3(uv,layer));
}

// Convert surface slopes to world space. Instance axes rotate with each bone.
// Normal weighting avoids the pinched poles and longitude seam of a sphere.
vec2 objectMap(float layer,float density,float bump,inout vec3 n){
  vec3 weight=normalize(vAxisNormal);
  weight*=weight;
  weight*=weight;
  weight/=dot(weight,vec3(1.));
  vec3 q=vLocal*density;
  vec4 top=detailMap(layer,q.xy);
  vec4 side=detailMap(layer,q.xz);
  vec4 end=detailMap(layer,q.yz);
  vec3 slope=vec3(top.ba,0.)*weight.z+vec3(side.b,0.,side.a)*weight.y+vec3(0.,end.ba)*weight.x;
  slope-=(1.-weight)*(128./255.);
  vec3 grad=vAxes*slope;
  n=normalize(n+bump*(grad-dot(grad,n)*n));
  return end.rg*weight.x+side.rg*weight.y+top.rg*weight.z-.5;
}

// V follows the blade from its stem to its tip. A tangent frame built from the
// deformed triangle follows wind and catches moving glints along the midrib.
void botanical(inout vec3 base,inout vec3 n){
  bool blade=vUV.x+vUV.y>0.;
  vec2 uv=blade?vUV:(vLocal.xy+vLocal.z*vec2(.43,.7))*3.;
  // Vary vein spacing with the blade's fixed position within each branch.
  // The margin and central spine stay registered to the geometry.
  uv.y+=.093*sin(dot(vLocal,vec3(5.,7.,4.)));
  vec4 tex=detailMap(uMaterial==19?map_palm:map_leaf,uv);
  vec3 a=dFdx(vPosition),b=dFdy(vPosition);
  vec2 s=dFdx(uv),t=dFdy(uv);
  vec3 tangent=t.y*a-s.y*b, axis=s.x*b-t.x*a;
  float scale=inversesqrt(max(1.e-15,max(dot(tangent,tangent),dot(axis,axis))));
  vec2 slope=tex.ba-128./255.;
  n=normalize(n+(tangent*slope.x+axis*slope.y)*sign(s.x*t.y-s.y*t.x)*scale*.92);
  float weathering=smoothstep(.51,.95,tex.g);
  base*=1.+.86*(tex.r-.565);
  if(blade){
    base*=.91+.17*vUV.y;
    float width=fwidth(uv.x);
    float spine=(1.-smoothstep(.01,.025+width,abs(uv.x-.5)))*(1.-smoothstep(.035,.32,width));
    base+=vec3(.087,.074,.021)*spine;
    base+=vec3(.076,.025,-.024)*weathering;
  }
}

// A single sampling site matters on tiled GPUs. Inlining the three projections
// in each finish branch increases register pressure across the entire forest.
void finish(inout vec3 base,inout vec3 n,inout float shine,inout float power){
  // Texture index, repeats per tile, bump amplitude, tonal contrast.
  vec4 study;
  if(uMaterial==2)study=vec4(map_bark,1.48,1.24,1.07);
  else if(uMaterial==8)study=vec4(map_fur,2.46,1.16,1.28);
  else if(uMaterial==10)study=vec4(map_rock,1.17,1.24,.97);
  else if(uMaterial==11)study=vec4(map_feather,3.9,.78,.89);
  else if(uMaterial==12)study=vec4(map_hide,1.78,1.24,.86);
  else if(uMaterial==13)study=vec4(map_scale,2.37,1.07,.83);
  else if(uMaterial==14||uMaterial==20)study=vec4(map_cloth,2.83,.82,.69);
  else if(uMaterial==15)study=vec4(map_metal,2.8,.52,.62);
  else if(uMaterial==16)study=vec4(map_timber,1.36,.72,.79);
  else if(uMaterial==17)study=vec4(map_stone,2.26,.85,.74);
  else if(uMaterial==18)study=vec4(map_ceramic,1.49,.68,.83);
  else return;
  vec2 tex=objectMap(study.x,study.y,study.z,n);
  base*=1.+study.w*tex.x;
  if(uMaterial==2){
    float moss=smoothstep(-.02,.39,tex.y)*(1.-smoothstep(.04,.72,vPosition.z));
    base=mix(base*.98,vec3(.21,.37,.11)*(.92+tex.x),.75*moss);
    shine=.012;
  }else if(uMaterial==8){
    base=base*1.02+vec3(.052,.041,.019)*tex.y;
    shine=.018;
  }else if(uMaterial==11){
    base=base*1.02+vec3(-.012,.052,.084)*tex.y;
    shine=.084;
  }else if(uMaterial==12){
    base*=1.02+.19*tex.y;
    power=13.;
  }else if(uMaterial==13){
    base=base*1.04+vec3(.021,.067,.046)*tex.y;
    shine=.19;
  }else if(uMaterial==14||uMaterial==20){
    base*=1.+.15*tex.y;
    shine=.011;
  }else if(uMaterial==15){
    base=base*vec3(.98,1.,1.02)+vec3(.025,.043,.056)*tex.y;
    shine=.47;
    power=48.;
  }else if(uMaterial==16){
    base*=1.+.14*tex.y;
    shine=.067;
  }else if(uMaterial==17){
    base*=1.+.15*tex.y;
    shine=.025;
  }else if(uMaterial==18){
    base*=1.+.23*tex.y;
    // Overlapping ceramic rows across each curved roof.
    float row=fract(vLocal.z*26.);
    float seam=(1.-smoothstep(.015,.18,row))*(1.-smoothstep(.11,.56,fwidth(vLocal.z)*26.));
    base*=1.-.34*seam;
    shine=.17;
  }else if(uMaterial==10){
    base=base*1.04+vec3(.061,.04,.026)*tex.y;
    shine=.02;
  }
}
`;
