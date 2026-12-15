/** Canopy guidance, perching sites and species-specific flight rhythms. */
import type { FlightProfile } from '../agents/flight';
import type {AgentEnvironment,AgentRandom} from '../agents';
import {CONFIG} from '../config';

export const CANOPY_BIRDS:readonly string[]=['toucan','macaw','parakeet','kingfisher'];

/** An uneven crosswind bends flight paths between perches. Return to a direct
 * approach outside the braking radius so feet still meet the registered site.
 * Steering happens before collision checks, with no extra random draws. */
export function canopyBreeze(time:number,distance:number,pace:number) {
  const u=Math.min(1,Math.max(0,(distance-.23)/.72));
  const weight=u*u*(3-2*u);
  const t=time+pace*17;
  return {
    yaw:weight*(.17*Math.sin(1.87*t)+.074*Math.sin(3.16*t+.3)),
    lift:weight*(3.1*Math.sin(2.17*t)+2.3*Math.cos(1.29*t)),
  };
}
/** Occasional bounded bank-to-bank trip ending at a real dry-land perch.
 * Airborne paths may cross water; landing destinations may not. */
export function crossingPerch(x:number,y:number,env:AgentEnvironment,random:AgentRandom,within:(x:number,y:number)=>boolean){
 if(!env.perches||random.next()>=CONFIG.world.birds.crossingChance)return;
 const candidates=env.perches(x,y,CONFIG.world.birds.crossingRange).slice(0,64).filter(p=>{
  const distance=Math.hypot(p.x-x,p.y-y);
  if(distance<.5||distance>CONFIG.world.birds.crossingRange||p.height<12||!within(p.x,p.y)||env.sample(p.x,p.y).water)return false;
  const steps=Math.ceil(distance/.15);
  for(let i=1;i<steps;i++)if(env.sample(x+(p.x-x)*i/steps,y+(p.y-y)*i/steps).water)return true;
  return false;
 });
 if(candidates.length)return candidates[Math.floor(random.next()*candidates.length)];
}
export const BIRD_FLIGHT:Readonly<Record<string,FlightProfile>>={
 hawk:{beats:2.5,burst:1.0,glide:5.5},vulture:{beats:2.0,burst:1.2,glide:4.5},
 seagull:{beats:4.2,burst:.8,glide:1.6},toucan:{beats:5.8,burst:1.2,glide:.45},
 macaw:{beats:4.6,burst:1.15,glide:.7},parakeet:{beats:7.2,burst:.9,glide:.3},kingfisher:{beats:7.8,burst:1.1,glide:.35},
};
