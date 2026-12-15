/** Shared camera-relative passes. All animation uses the caller's simulation clock. */
import { surfaceGLSL } from './finish';

export const vertexShader = `#version 300 es
precision highp float; precision highp int;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 color;
layout(location=3) in float wind;
layout(location=4) in vec2 uv;
layout(location=5) in vec3 ax;
layout(location=6) in vec3 ay;
layout(location=7) in vec3 az;
layout(location=8) in vec3 origin;
layout(location=9) in vec4 tint;
uniform int uPass, uMaterial;
uniform vec4 uBasis;
uniform vec2 uScreen, uOrigin, uSun;
uniform float uTime, uRain, uSpan;
out vec3 vPosition,vColor,vNormal,vLocal,vAxisNormal;
flat out mat3 vAxes;
out vec2 vUV;
void main(){
  // Reuse the emissive instance buffer to enclose each source in a camera-facing
  // quad. Its depth follows the luminous core, so a passing branch hides the glow.
  if(uPass==3){
    vec2 corner=vec2(float(gl_VertexID%2),float(gl_VertexID/2))*2.-1.;
    float radius=max(length(ax),length(ay));
    vec3 center=origin+(length(az)>radius*3. ? .42*az : vec3(0.));
    float along=dot(center.xy,uBasis.xy);
    vec2 xy=vec2(dot(center.xy,vec2(uBasis.y,-uBasis.x)),center.z*uBasis.w-along*uBasis.z);
    float reach=min(.32,radius*10.);
    gl_Position=vec4((xy+corner*reach)*uScreen,-(along*uBasis.w+center.z*uBasis.z+radius)/64.,1.);
    vUV=corner;
    vColor=tint.rgb*(1.-.76*smoothstep(.012,.033,radius));
    return;
  }
  vec3 p=origin+ax*position.x+ay*position.y+az*position.z;
  if(wind!=0.){
    vec2 root=uOrigin+origin.xy;
    float gust=sin(dot(root,vec2(1.3,.68))-uTime*1.75);
    float tremor=sin(dot(position,vec3(7.,5.,9.))+tint.a+uTime*4.5);
    p.xy+=wind*(1.+.7*uRain)*vec2(.034*gust+.009*tremor,.02*sin(uTime+tint.a)+.012*gust);
  }
  vPosition=p;
  vec3 dimensions=max(vec3(length(ax),length(ay),length(az)),vec3(.00001));
  vAxes=mat3(ax/dimensions.x,ay/dimensions.y,az/dimensions.z);
  vAxisNormal=normal/dimensions;
  vNormal=uMaterial==3?normal:vAxes*vAxisNormal;
  vLocal=position*dimensions;
  // The same texture density on elongated limbs and round torsos. Align hair
  // and split timber with the longest axis of each part, before any rotation.
  if((uMaterial==8||(uMaterial>=11&&uMaterial<=16))&&dimensions.z>max(dimensions.x,dimensions.y)){
    vLocal=vLocal.zyx;
    vAxisNormal=vAxisNormal.zyx;
    vAxes=mat3(vAxes[2],vAxes[1],vAxes[0]);
  }
  if(uMaterial==2)vLocal+=vec3(.23,.13,.28)*tint.a;
  vColor=tint.rgb*color; vUV=uv;
  if(uPass==1){
    gl_Position=vec4((p.xy-p.z*uSun)/uSpan,-p.z/10.,1.);
  }else{
    if(uPass==2)p.z=-p.z;
    float along=dot(p.xy,uBasis.xy);
    float sx=dot(p.xy,vec2(uBasis.y,-uBasis.x));
    float sy=p.z*uBasis.w-along*uBasis.z;
    gl_Position=vec4(vec2(sx,sy)*uScreen,-(along*uBasis.w+p.z*uBasis.z)/64.,1.);
  }
}`;

/** Surface-specific code is injected by the application. The depth pass uses a separate program. */
export const depthShader = `#version 300 es
precision highp float; precision highp int;
void main(){}`;

export function fragmentShader(materials:string, detailed=false):string {
  return `#version 300 es
precision highp float; precision highp int;
precision highp sampler2DShadow;
in vec3 vPosition,vColor,vNormal,vLocal,vAxisNormal;
flat in mat3 vAxes;
in vec2 vUV;
uniform int uPass,uMaterial;
uniform sampler2DShadow uDepth;
uniform sampler2D uReflection,uRefraction;
uniform float uTime,uRain,uDusk,uNight,uSpan,uGrid,uWet,uReduced;
uniform vec2 uOrigin,uSize,uSun;
uniform vec4 uBasis;
out vec4 frag;
${surfaceGLSL}
${materials}
float visibility(vec3 p, float facing){
  vec2 q=(p.xy-p.z*uSun)/uSpan*.5+.5;
  if(any(greaterThan(abs(q-.5),vec2(.498))))return 1.;
  float z=.5-p.z*.05-.00023-.00085*(1.-abs(facing));
  if(uReduced>.5)return texture(uDepth,vec3(q,z));
  vec2 stepUV=vec2(.64,.38)/vec2(textureSize(uDepth,0));
  vec2 other=vec2(stepUV.y,-stepUV.x);
  return .25*(texture(uDepth,vec3(q+stepUV,z))+texture(uDepth,vec3(q-stepUV,z))+
    texture(uDepth,vec3(q+other,z))+texture(uDepth,vec3(q-other,z)));
}
// Integrate visibility through moist air between the surface and the eye.
// The directional map supplies the same moving leaf silhouettes as the shadows.
float shafts(vec3 eye){
  float distanceInAir=clamp((1.65-vPosition.z)/max(.01,eye.z),0.,2.6);
  if(distanceInAir<.01||uRain>.85||uReduced>.5)return 0.;
  float exposure=0.;
  float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
  for(int i=0;i<8;i++){
    vec3 q=vPosition+eye*(float(i)+jitter)*distanceInAir/8.;
    vec2 coord=(q.xy-q.z*uSun)/uSpan*.5+.5;
    exposure+=texture(uDepth,vec3(coord,.5-q.z*.05));
  }
  return exposure*.125*distanceInAir*.38;
}
void main(){
  if(uPass==3){
    float r=dot(vUV,vUV);
    float halo=.67*exp(-5.*r)+.33*exp(-31.*r);
    frag=vec4(vColor,halo*(.095+.34*uNight+.09*uDusk));
    return;
  }
  if(uPass==2 && vPosition.z<.003)discard;
  vec3 p=vPosition+vec3(uOrigin,0.);
  vec3 n=uMaterial==3?vec3(0,0,1):normalize(vNormal);
  vec3 sun=normalize(vec3(uSun,1.));
  vec3 eye=vec3(uBasis.xy*uBasis.w,uBasis.z);
  float facing=dot(n,sun);
  float shade=visibility(vPosition,facing);
  vec3 base=vColor;
  float opacity=1.,shine=.035,power=24.;
  if(uMaterial==4)base=groundColor(p,base,vUV,n);
  ${detailed?'else finish(base,n,shine,power);':`
  else if(uPass==0&&(uMaterial==1||uMaterial==19)){botanical(base,n);shine=.065;}`}
  // Transmitted light on the back of a thin leaf.
  facing=dot(n,sun);
  float diffuse=(uMaterial==1||uMaterial==19)?.28+.72*abs(facing):max(0.,facing);
  vec3 ambient=mix(vec3(.54,.64,.68),vec3(.78,.85,.84),n.z*.5+.5);
  vec3 sunset=mix(vec3(.55,.48,.32),vec3(.91,.41,.15),uDusk);
  vec3 beam=mix(sunset,vec3(.12,.29,.54),uNight)*(1.-.72*uRain);
  float ao=mix(.86,1.,smoothstep(-.15,.65,p.z));
  // Large moving pockets of shade break up clearings between crowns.
  float opening=smoothstep(.26,.72,soilNoise((p.xy-p.z*uSun)*.32+vec2(.025,.015)*uTime));
  ambient*=mix(vec3(.69,.79,.88),vec3(.96,.99,1.),shade);
  beam*=mix(.48,1.07,opening);
  ambient*=mix(vec3(1.-.48*uDusk),vec3(.17,.36,.64),uNight);
  vec3 lit=base*(ambient*ao+diffuse*shade*beam);
  if(uMaterial==4)lit*=vec3(.88,.97,.95);
  float gloss=pow(max(0.,dot(n,normalize(eye+sun))),power)*shade;
  lit+=gloss*(shine+.26*uWet)*mix(vec3(1.),vec3(.37,.66,.9),uNight);
  if(uMaterial==3)lit=waterColor(p,vNormal,lit,vUV,shade).rgb;
  if(uMaterial==5)lit=base*1.24;
  // Soft transmitted light through thin paper, with dimmer margins.
  if(uMaterial==20){
    float lantern=1.-.59*dot(vUV-.5,vUV-.5)*2.;
    lit+=vec3(.86,.52,.18)*base*lantern*(.38*uDusk+.55*uNight);
  }
  if(uMaterial==10){
    // The red component of a rock's authored pigment marks its heated banks.
    float heat=smoothstep(.21,.54,vColor.r-vColor.g);
    lit+=vec3(.35,.079,.018)*heat*(.19+.81*uNight)*base.r;
  }
  if(uMaterial==9){
    vec2 local=p.xy+vec2(.6*p.z,1.3*p.z+.33*vUV.y);
    float heat=soilNoise(local*8.+vec2(0.,uTime*1.4));
    // Fractured islands of cooled crust drift down the channel over hot veins.
    vec2 channel=vec2(local.x*.92,vUV.y*3.8-uTime*.105+.19*heat);
    float crust=detailMap(map_rock,channel).r;
    float crack=abs(soilNoise(local*19.+vec2(.7,uTime*.75)+heat)-.5);
    lit=mix(vec3(.31,.066,.019),base*1.16,smoothstep(.09,.67,heat));
    lit+=vec3(.92,.78,.21)*(1.-smoothstep(.008,.14,crack))*smoothstep(.2,.81,heat);
    lit=mix(lit,vec3(.135,.065,.044),.77*smoothstep(.45,.79,crust+.29*vUV.x-.12*heat));
    lit+=vec3(.96,.52,.094)*(1.-smoothstep(.11,.38,crust))*heat;
  }
  if(uMaterial==6 || uMaterial==7){
    lit=base*mix(vec3(1.),vec3(.29,.57,.81),uNight);
    opacity=uMaterial==6?.17*(1.-smoothstep(.1,.50,length(vUV-.5))):.33;
  }
  if(uGrid>.5&&(uMaterial==4||uMaterial==3)){
    vec2 line=abs(fract(p.xy+.5)-.5)/max(fwidth(p.xy),vec2(.00001));
    lit=mix(lit,vec3(.95,.94,.64),.46*(1.-smoothstep(.2,1.,min(line.x,line.y))));
  }
  // Aerial perspective and low pockets of suspended moisture catch broken sunlight.
  float depth=dot(vPosition.xy,uBasis.xy);
  float haze=smoothstep(-.5,9.,-depth);
  float moisture=soilNoise(p.xy*.55+vec2(.032,-.017)*uTime);
  float fog=(.012+.27*haze+.14*uRain)*(.52+moisture);
  fog+=max(0.,moisture-.51)*(.28+.33*uWet)*(1.-smoothstep(.02,.82,p.z));
  vec3 air=mix(vec3(.62,.81,.77),vec3(.65,.55,.68),uDusk);
  air=mix(air,vec3(.086,.25,.42),uNight);
  lit=mix(lit,air,fog);
  vec3 rays=mix(vec3(.15,.13,.059),vec3(.26,.11,.06),uDusk);
  if(uPass==0)lit+=mix(rays,vec3(.046,.083,.18),uNight)*shafts(eye)*opening*(1.-uRain);
  if(uMaterial!=5&&uMaterial!=9){
    lit*=mix(vec3(1.),vec3(.95,.84,1.13),uDusk*(1.-uNight));
    lit+=uNight*vec3(.013,.022,.061);
  }
  if(uPass==0 && uMaterial!=5){
    lit*=1.-.09*dot(gl_FragCoord.xy/uSize-.5,gl_FragCoord.xy/uSize-.5)*2.;
  }
  frag=vec4(lit,opacity);
}`;
}
