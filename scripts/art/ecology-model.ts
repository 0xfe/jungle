/** Species-specific rigs for canopy, shoreline, savanna and open water. */
import { plantedStep } from './gait';
import { quietAction } from '../../src/jungle/animal-actions';
import { activityPose,groundRestPose } from './animal-activities';
import { birdPose, birdWing, perchFoot, swimWave, feedingBlend, smooth, transformMesh } from './pose-tools';
import {tigerMesh,hippoMesh,bisonMesh} from './megafauna-model';
import { raptorMesh } from './raptor-model';
import { zebraMesh } from './zebra-model';
import { blackBearMesh } from './black-bear-model';
import { snakeMesh } from './snake-model';
import { riverAnimalMesh } from './river-model';
import {elephantMesh} from './elephant-model';
import { bone, ellipsoid, rotateZ, type Mesh, type RGB, type V3 } from '../../src/iso/bake/mesh';
import { MONKEY_GRIP_Z, type EcoKind } from '../../src/jungle/ecology';
const TAU=Math.PI*2,black:RGB=[35,39,37],cream:RGB=[241,225,181];
/** Small authored rigs: mesh coordinates face +X, same projection/root convention as deer. */
export function ecologyMesh(kind:EcoKind,clip:string,p:number,form=0):Mesh {
 if(['wolf','tiger'].includes(kind)&&['lieDown','lying','shift'].includes(clip))return groundRestPose(ecologyMesh(kind,'rest',0,form),clip,p);
 if(quietAction(clip)&&kind!=='elephant'&&kind!=='blackBear'&&kind!=='boa'&&kind!=='smallSnake'&&kind!=='fish'&&clip!=='yawn')return activityPose(ecologyMesh(kind,'rest',0,form),kind,clip,p);
 if(kind==='tiger')return tigerMesh(clip,p,form);
 if(kind==='hippo')return hippoMesh(clip,p,form);
 if(kind==='bison')return bisonMesh(clip,p,form);
 if(kind==='hawk'||kind==='vulture')return raptorMesh(kind,clip,p,form);
 if(kind==='zebra')return zebraMesh(clip,p,form);
 if(kind==='blackBear')return blackBearMesh(clip,p,form);
 if(['squirrel','boar','beaver','crocodile','toad'].includes(kind))return riverAnimalMesh(kind,clip,p,form);
 if(kind==='boa'||kind==='smallSnake')return snakeMesh(kind,clip,p,form);
 if(kind==='elephant')return elephantMesh(clip,p,form);
 const m:Mesh=[],moving=clip==='travel'||clip==='swing'||clip==='run',wave=Math.sin((kind==='whale'&&clip==='surface'?p*3:p)*TAU);
 if(['macaw','parakeet','kingfisher','seagull'].includes(kind)){
  const gull=kind==='seagull',small=kind==='parakeet',king=kind==='kingfisher';
  const body:RGB=(gull?[[229,235,224],[211,220,213],[178,161,139]]:small?[[69,189,79],[207,211,71],[67,181,190]]:king?[[27,151,189],[34,120,159],[46,161,154]]:[[219,52,39],[225,189,57],[92,174,91]])[form%3] as unknown as RGB;
  const wing:RGB=(gull?[[146,166,174],[101,123,139],[127,110,94]]:small?[[44,140,89],[87,156,72],[58,119,180]]:king?[[34,98,155],[25,76,125],[27,118,111]]:[[37,100,196],[35,119,198],[185,50,61]])[form%3] as unknown as RGB;
  const chest:RGB=gull?[245,243,223]:small?[216,211,54]:king?[236,151,55]:[239,177,45];
  const pose=birdPose(clip,p);
  const feed=feedingBlend(clip,p),walking=clip==='walk',dive=clip==='dive';
  const bob=wave*(moving?.012:.006)-pose.stroke*.014;
  ellipsoid(m,[0,0,.34+bob],[.29,.14*(form===1?1.08:1),.17],body);ellipsoid(m,[.22,0,.54+bob],[.14,.12,.14],body);
  ellipsoid(m,[.18,0,.33+bob],[.12,.126,.12],chest);
  if(king||gull)bone(m,[.3,0,.54+bob],[king?.62+form*.025:.5+form*.012,0,.53+bob],king?.025:.037,gull?[224,174,55]:black);
  else{ellipsoid(m,[.35,0,.52+bob],[.085,.061,.092],cream);bone(m,[.39,0,.51+bob],[.36,0,.42+bob],.027,black);}
  for(const side of [-1,1]){
   ellipsoid(m,[.263,side*.108,.57+bob],[.028,.014,.028],gull?chest:cream);ellipsoid(m,[.274,side*.12,.57+bob],[.014,.011,.017],black);
   birdWing(m,side,pose,gull?.76:small?.49:king?.48:.62,.425+bob,wing,black);
   if(gull){
    const step=plantedStep(p+(side===1?.5:0),.68,walking?.35:0,walking?.045:0);
    const foot:V3=[.03+step.fore-pose.tuck*.15,side*.065,.022+pose.tuck*.18+step.lift];
    const ankle:V3=[-.08+step.fore*.42,side*.07,.125+pose.tuck*.075+step.lift];
    const ochre:RGB=[220,149,88];
    bone(m,[-.05,side*.06,.23+bob],ankle,.016,ochre);
    bone(m,ankle,foot,.014,ochre);
    ellipsoid(m,[foot[0]+.03,foot[1],foot[2]],[.06,.039,.022],ochre,undefined,undefined,7,4);
   }else perchFoot(m,side,pose.tuck,black,!king);
  }
  const tail=kind==='macaw'?.82+form*.045:small?.5+form*.025:.36;
  for(const side of [-1,1])bone(m,[-.18,side*.04,.3],[-tail,side*(.06+pose.open*.035),.17-pose.stroke*.06],.032,wing);
  if(feed)transformMesh(m,([x,y,z])=>{const bend=Math.max(0,Math.min(1,(x-.02)/.28))*Math.max(0,Math.min(1,(z-.23)/.2));return[x+feed*bend*.04,y,z-feed*bend*(.30+(clip==='forage'?Math.sin(p*TAU)*.025:0))];});
  if(dive){const pitch=-Math.sin(p*TAU)*.7,c=Math.cos(pitch),s=Math.sin(pitch);transformMesh(m,([x,y,z])=>[x*c-(z-.3)*s,y,.3+x*s+(z-.3)*c],([x,y,z])=>[x*c-z*s,y,x*s+z*c]);}
  return m;
 }
 if(kind==='monkey'){
  const fur:RGB=([[137,86,43],[104,105,83],[169,123,68]])[form%3] as unknown as RGB,face:RGB=([[217,167,103],[186,172,133],[230,182,117]])[form%3] as unknown as RGB,swing=clip==='swing',climb=clip==='climb',walk=clip==='travel',bob=swing?Math.cos(p*TAU)*.025:wave*.009;
  ellipsoid(m,[0,0,.5+bob],[.18,.16,.27],fur);ellipsoid(m,[.1,0,.83+bob],[form===2?.19:.17,.155,form===2?.19:.17],fur);ellipsoid(m,[.225,0,.82+bob],[.055,.13,.105],face);
  for(const side of [-1,1]){
   ellipsoid(m,[.263,side*.063,.87+bob],[.018,.018,.022],black);ellipsoid(m,[.07,side*.16,.84+bob],[.08,.035,.075],face);
   const phase=p*TAU+(side===1?Math.PI:0),reach=walk?Math.sin(phase)*.14:climb?Math.sin(phase)*.06:-.18;
   const front=plantedStep(p+(side===1?.75:.25),.68,.16*96/(25*Math.SQRT1_2)*.68,.065),rear=plantedStep(p+(side===1?.5:0),.68,.16*96/(25*Math.SQRT1_2)*.68,.065);
   const hand:V3=swing?[0,side*.025,MONKEY_GRIP_Z]:[.18+(walk?front.fore:reach),side*.19,climb?.87+Math.sin(phase)*.19:walk?.05+front.lift:.28];
   bone(m,[.04,side*.15,.67+bob],[.09+reach*.4,side*.22,swing?.97:climb?.78:.42],.04,fur);
   bone(m,[.09+reach*.4,side*.22,swing?.97:climb?.78:.42],hand,.034,fur);ellipsoid(m,hand,[.04,.045,.035],face);
   const foot:V3=[swing?-.1+Math.sin(phase)*.06:walk?.06+rear.fore:.06,side*.14,swing?.24:climb?.16+Math.max(0,-Math.sin(phase))*.15:walk?.06+rear.lift:.06];bone(m,[-.06,side*.1,.33],[-.15,side*.16,.2],.049,fur);bone(m,[-.15,side*.16,.2],foot,.034,fur);
  }
  let tail:V3=[-.14,0,.45];for(let i=0;i<8;i++){const t=i/7,to:V3=[-.2-t*.45,Math.sin(t*Math.PI)*.1,.45+Math.sin(t*Math.PI*1.3+wave*.2)*.28];bone(m,tail,to,.025,fur);tail=to;}
  return m;
 }
 if(kind==='fish'||kind==='whale'){
  const whale=kind==='whale',body:RGB=(whale?[[67,108,127],[74,84,97]]:[[59,188,209],[227,169,62],[157,182,168]])[form%(whale?2:3)] as unknown as RGB;
  const length=whale?1.35:.27,width=whale?.42+form*.025:.095+form*.009,height=whale?.3:.12;
  ellipsoid(m,[.1,0,.23],[length,width,height],body,undefined,n=>n[2]<-.25?(whale?[159,182,184]:[234,211,115]):!whale&&form===1&&Math.sin(n[0]*20)>.5?[147,100,45]:body,18,10);
  for(const side of [-1,1]){
   ellipsoid(m,[length*.78,side*width*.74,.26],[whale?.034:.013,whale?.018:.01,whale?.025:.018],black);
   bone(m,[0,side*width*.8,.18],[-length*.3,side*width*(1.7+.13*wave),.07+wave*(whale?.054:.028)],whale?.055:.014,body);
  }
  const tail:V3=[-length*1.25,0,.23];
  bone(m,[-length*(whale?.7:.38),0,.22],tail,whale?.13:.049,body);
  for(const side of [-1,1]){
   // Broaden each lobe at its root and leave a fork in the trailing edge.
   const span=whale?.45+form*.04:.12+form*.012;
   for(let i=1;i<=4;i++){
    const t=i/4, x=tail[0]-(whale?.19:.11)*(.4+t*.6);
    bone(m,tail,whale?[x,side*span*t,.23]:[x,0,.23+side*span*t],whale?.058:.022,whale?body:[236,157,67]);
   }
  }
  if(whale){
   bone(m,[-.4,0,.45],[-.6,0,.72],.055,body);
   ellipsoid(m,[.8,0,.503],[.06,.025,.015],black);
  }else bone(m,[-.04,0,.3],[-.1,0,.45],.024,[231,170,55]);
  swimWave(m,clip==='surface'?p*3:p,length*1.25,whale?.21:.086,whale);
  if(whale){
   if(clip==='surface')transformMesh(m,([x,y,z])=>[x,y,z+Math.sin(p*TAU)*x*.12]);
  }else if(clip==='feed'){
   const pitch=Math.sin(p*Math.PI)**2*.25,c=Math.cos(pitch),s=Math.sin(pitch);transformMesh(m,([x,y,z])=>[x*c-(z-.23)*s,y,.23+x*s+(z-.23)*c]);
  }
  return m;
 }
 if(kind==='crab'){
  const shell:RGB=[215,95,52];ellipsoid(m,[0,0,.16],[.22,.17,.12],shell);
  for(const side of [-1,1]){
   for(let i=0;i<4;i++){
    const t=p*TAU+i*Math.PI*.7+side,base:V3=[-.15+i*.09,side*.1,.14],knee:V3=[-.21+i*.13+(moving?Math.sin(t)*.04:0),side*.25,.13],foot:V3=[-.24+i*.15,side*.38,.02+(moving?Math.max(0,Math.cos(t))*.045:0)];bone(m,base,knee,.015,shell);bone(m,knee,foot,.012,shell);
   }
   bone(m,[.16,side*.1,.18],[.3,side*.23,.22+wave*.015],.027,shell);ellipsoid(m,[.34,side*.23,.24+wave*.015],[.09,.049,.057],shell);bone(m,[.37,side*.22,.25],[.43,side*.19,.27],.023,cream);
   bone(m,[.11,side*.055,.23],[.15,side*.06,.34],.013,shell);ellipsoid(m,[.15,side*.06,.34],[.023,.023,.025],black);
  }
  // +X translation is sideways relative to a crab's face, intentionally unlike quadrupeds.
  for(const triangle of m)for(const v of triangle.vertices){v.position=rotateZ(v.position,Math.PI/2);v.normal=rotateZ(v.normal,Math.PI/2);}return m;
 }
 const giraffe=kind==='giraffe',wolf=kind==='wolf',run=clip==='run';
 const fur:RGB=(giraffe?[[225,170,77],[205,150,73],[235,181,102]]:[[135,145,144],[192,183,157],[100,106,104]])[form%3] as unknown as RGB;
 const legHeight=giraffe?1.05:.45,bodyHeight=legHeight+(giraffe?.32:.2),bob=run?Math.sin(p*TAU*2)*.045:moving?Math.cos(p*TAU*2)*.015:wave*.009;
 const length=giraffe?.55:.54,width=giraffe?.23*(form===1?1.08:form===2?.94:1):form===1?.22:form===2?.18:.2;
 ellipsoid(m,[0,0,bodyHeight+bob],[length,width,giraffe?.28:.24],fur,undefined,n=>n[2]<-.6?cream:fur,18,10);
 for(let i=0;i<4;i++){
  const side=i<2?-1:1,front=i%2===1,phase=(p+(run?[0,.48,.08,.56]:[0,.25,.5,.75])[i]!)%1,stance=run?(giraffe?.42:.36):.68;
  const distance=run?(giraffe?.70:.78):giraffe?.48:.5;
  const {fore,lift}=plantedStep(phase,stance,moving?distance:0,moving?(run?.17:.075):0);
  const x=(front?1:-1)*length*.68;
  const hip:V3=[x,side*width*.65,bodyHeight+bob];
  const knee:V3=[x+fore*.43+(front?1:-1)*(.04+lift*.65),side*width*.72,legHeight*.52+lift*.46];
  const foot:V3=[x+fore,side*width*.75,.045+lift];
  bone(m,hip,knee,giraffe?.05:.055,fur);bone(m,knee,foot,giraffe?.035:.035,fur);ellipsoid(m,foot,[.068,.044,.045],black);
 }
 if(giraffe){
  const feed=feedingBlend(clip,p),browse=clip==='forage'?Math.sin(p*TAU)*.018:0,head:V3=[.78,0,2.43];
  const headStart=m.length;bone(m,[.36,0,1.44],head,.12,fur);ellipsoid(m,head,[.23,.11,.13],fur);ellipsoid(m,[1,0,2.39],[.11,.085,.065],fur);
  for(const side of [-1,1]){
   ellipsoid(m,[.86,side*.102,2.48],[.022,.012,.022],black);bone(m,[.66,side*.07,2.5],[.66,side*.12,form===2?2.61:2.71],.024,fur);ellipsoid(m,[.66,side*.12,form===2?2.62:2.72],[.039,.035,.035],black);bone(m,[.71,side*.09,2.48],[.66,side*.24,2.56],.04,fur);
   for(let row=0;row<2;row++)for(let j=0;j<5;j++)ellipsoid(m,[-.38+j*.18+Math.sin(j*2+form)*form*.013,side*(.22-row*.02),1.3+row*.13+bob],[form===2?.043:.06,.022,form===1?.075:.06],form===1?[125,80,43]:[151,94,42],undefined,undefined,5,4);
   for(let i=0;i<6;i++)ellipsoid(m,[.4+i*.056,side*.104,1.54+i*.14],[.047,.02,.049],[151,94,42],undefined,undefined,5,4);
  }
  transformMesh(m.slice(headStart),([x,y,z])=>{const w=Math.max(0,Math.min(1,(z-1.44)/.85));return[x+(feed*.15+browse)*w,y,z+feed*.17*w+bob*(1-.6*w)];});
  bone(m,[-.52,0,1.32],[-.73,wave*.04,.91],.022,fur);bone(m,[-.73,wave*.04,.91],[-.75,wave*.04,.76],.039,black);
 }else if(wolf){
  ellipsoid(m,[.43,0,.82+bob],[.23,.2,.26],fur);ellipsoid(m,[.62,0,.9+bob],[form===2?.22:.2,.14,form===2?.19:.17],fur);bone(m,[.68,0,.86+bob],[.96,0,.79+bob],.078,fur);ellipsoid(m,[.99,0,.79+bob],[.042,.047,.035],black);
  for(const side of [-1,1]){bone(m,[.53,side*.095,.99+bob],[.49,side*.12,1.18+bob],.042,fur);ellipsoid(m,[.7,side*.128,.95+bob],[.03,.017,.019],[231,182,79]);}
  bone(m,[-.49,0,.74+bob],[-.88,wave*.065,.52+bob*.55],.095,fur);bone(m,[-.88,wave*.065,.52+bob*.55],[-1.07,Math.sin(p*TAU-.82)*.104,.39+bob*.23],.05,black);
 }
 const transformed=new Set<Mesh[number]['vertices'][number]>();
 if(giraffe)for(const triangle of m)for(const v of triangle.vertices){
  if(transformed.has(v))continue;transformed.add(v);
  v.position=[v.position[0],v.position[1],v.position[2]*1.16];
  const n=[v.normal[0],v.normal[1],v.normal[2]/1.16],length=Math.hypot(...n);v.normal=[n[0]!/length,n[1]!/length,n[2]!/length];
 }
 return m;
}
