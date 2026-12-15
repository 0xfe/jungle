/** Seeded, site-wide scheduling for volcanic wildlife excursions. */
import type { Agent, AgentEnvironment } from '../agents';
import { hash } from '../iso/math';
import { CONFIG } from '../config';
import { lavaPoint } from './volcanoes';
import { ASH_SECONDS, VolcanicWildlifeAgent, type VolcanoApproach } from './agents/volcanic-wildlife';
import { EcologicalAgent } from './agents/ecological-base';
import { habitatAllows } from './ecology';

/** Choose at most one adventurous walker per site, from a pre-update snapshot.
 * Fifteen-second slots with five seconds of seeded jitter give 10–20-second
 * opportunities. Actual ignition still requires walking onto the visible lava.
 */
export function volcanicApproaches(agents:readonly Agent[],previousTime:number,env:Omit<AgentEnvironment,'nearby'>):ReadonlyMap<string,VolcanoApproach>|undefined {
  if(Math.floor(previousTime)===Math.floor(env.time))return;
  const groups=new Map<string,VolcanicWildlifeAgent[]>(),result=new Map<string,VolcanoApproach>();
  for(const a of agents)if(a instanceof VolcanicWildlifeAgent){
    const group=groups.get(a.volcano.id)??[];group.push(a);groups.set(a.volcano.id,group);
  }
  for(const group of groups.values()){
    const v=group[0]!.volcano,c=CONFIG.world.volcanoes;
    // A nomination slot can start while the previous walker is still burning.
    // Check the same saved clock even when that animal has already respawned.
    if(group.some(a=>a.phase==='burn'||(a.ashRemaining>0 && ASH_SECONDS-a.ashRemaining<c.cooldownSeconds))) continue;
    const clock=env.time+v.phase,period=(c.encounterMinSeconds+c.encounterMaxSeconds)/2;
    const slot=Math.floor(clock/period),jitter=(c.encounterMaxSeconds-c.encounterMinSeconds)/2;
    if(clock<slot*period+hash(slot,v.form,v.phase)*jitter||group.some(a=>a.encounterSlot>=slot||a.approachRemaining>0))continue;
    const pool=lavaPoint(v,.82);
    // Rotate species preference instead of always taking the nearest herd.
    // Exclude juveniles and preserve the normal movement and habitat tests.
    const kinds=['deer','zebra','wolf','boar','blackBear','giraffe','jaguar','bison','tiger'];
    const recent=group.filter(a=>a.ashRemaining>0).sort((a,b)=>b.ashRemaining-a.ashRemaining)[0]?.kind;
    const score=(a:VolcanicWildlifeAgent)=>Math.hypot(a.x-pool.x,a.y-pool.y)+
      (a.kind===recent?3:0)+hash(slot,kinds.indexOf(a.kind),v.phase)*1.5;
    const candidates=group.filter(a=>a.phase==='alive'&&a.altitude<1&&(a.encounterSlot<0||a.encounterSlot<slot-1)&&
      !a.juvenile&&kinds.includes(a.kind)&&
      !['rise','stand','pick','lower','climb','swing','chase'].includes(a.animal.state)&&Math.hypot(a.x-pool.x,a.y-pool.y)<5)
      .sort((a,b)=>score(a)-score(b)||a.id.localeCompare(b.id)).slice(0,24);
    let chosen=false;
    for(const a of candidates){
      for(const t of [.82,.93,.7]){
        const target=lavaPoint(v,t),animal=a.animal;
        const radius=animal instanceof EcologicalAgent?(a.kind==='giraffe'?.14:a.kind==='blackBear'?.15*animal.size:0):0;
        const steps=Math.ceil(Math.hypot(a.x-target.x,a.y-target.y)/.025);
        let clear=true;
        for(let i=1;i<=steps&&clear;i++){
          const x=a.x+(target.x-a.x)*i/steps,y=a.y+(target.y-a.y)*i/steps;
          clear=env.canMove(x,y)&&(!(animal instanceof EcologicalAgent)||habitatAllows(animal.kind,env.sample(x,y)));
          if(clear&&radius)for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]])if(!env.canMove(x+dx!*radius,y+dy!*radius)){clear=false;break;}
        }
        if(!clear)continue;
        result.set(a.id,{x:target.x,y:target.y,slot});chosen=true;break;
      }
      if(chosen)break;
    }
  }
  return result;
}
