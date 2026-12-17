/** Browser startup, input, camera, presentation and audio lifecycle. */
import { bindCameraPad } from './camera-pad';
import { MeshRenderer } from './iso/three/renderer';
import { Frame3D, groundDelta } from './iso/three/scene';
import { orbitCamera, orbitBounds, moveOrbit } from './jungle/three/camera';
import { landingZoom, previewMotion, travelPose } from './jungle/three/travel';
import { composeWorld } from './jungle/three/world';
import { groundGLSL, waterGLSL } from './jungle/three/terrain-shader';
import { homeView, QuietVisit } from './jungle/visit';
import { decodeRuntimeAtlas } from './jungle/atlas-codec';
import { ARTIFACT_GROUPS, ARTIFACT_DEFAULTS, artifactLabel, type ArtifactKey } from './jungle/artifacts';
import { SPACE_KINDS } from './jungle/ecology';
import { mobileDevice, startupSeed } from './platform';
import { AnimationBudget } from './iso/animation-budget';
import atlasManifestUrl from '../public/assets/jungle.json?atlas';
import atlasImageUrl from '../public/assets/jungle.png?url';
import tigerAudioUrl from '../public/assets/audio/tiger-roar.wav?url';
import elephantAudioUrl from '../public/assets/audio/elephant-trumpet.wav?url';
import { decodePcmWav, type SoundBuffer } from './audio';
import { CONFIG } from './config';
import { DEFAULT_SETTINGS, normalizeSettings, type WorldSettings } from './jungle/settings';
import { Soundscape, type AudioSettings } from './audio';
import { WebAudioSink } from './audio/web-audio';
import { loadFieldBank, type FieldBank, type FieldKind } from './audio/field';
import { jungleSound } from './jungle/sound';
import { ECO_KINDS } from './jungle/ecology';
import { ease } from './agents';
import { InfiniteWorld } from './jungle/infinite';
import { cameraBounds, composeInfinite, gestureCamera, panCamera, type InfiniteView } from './jungle/infinite-scene';
import { TouchTaps, TapSequence, InteractionPause, PointerNavigation } from './iso/navigation';
import { lavaPoint } from './jungle/volcanoes';
import { TerrainKind, TERRAIN_NAMES } from './jungle/terrain';
import { CanvasRenderer } from './iso/canvas';
import { WebGLRenderer } from './iso/webgl';
import { clamp, FixedClock } from './iso/math';
import type { PixelImage, Renderer } from './iso/render';
import { HABITATS, type Habitat, type Weather } from './jungle/world';
import { type AtlasManifest } from './jungle/scene';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const startupStarted = performance.now();
const repositoryUrl = el<HTMLAnchorElement>('github-link').href;
console.info(`Starting Infinite Jungle · v${__BUILD_INFO__.version}\n${repositoryUrl}`);
const params = new URLSearchParams(location.search);
// The study holds the camera while the world continues after Play.
const showerReview = params.get('study') === 'shower';
const streamStudy = showerReview || params.get('study') === 'stream';
// Wildlife links hold an ordinary seeded location. The animals choose their own actions.
const fixedCamera = streamStudy || params.get('study') === 'wildlife';
// A/B listening at a fixed camera. The ordinary world uses the complete spatial mix.
const mix = params.get('mix');
const spatial = mix !== 'original' && mix !== 'm1';
const enhanced = spatial && mix !== 'spacing';
declare const __FIELD_AUDIO__: Partial<Record<FieldKind, string>>;
const field: FieldBank | undefined = enhanced ? {} : undefined;
// Choose entropy once at the browser boundary. World generation stays deterministic.
const initialSeed = startupSeed(params.get('seed'), () => CONFIG.startup.randomizeSeed
  ? crypto.getRandomValues(new Uint32Array(1))[0]!
  : CONFIG.startup.seed);
let settings=normalizeSettings();
let world = new InfiniteWorld(initialSeed,CONFIG.startup.habitat,undefined,settings);
if (showerReview) world.climate.review();
else if (!fixedCamera) world.climate.automate(world.seed, world.time);
const recordings:Partial<Record<'elephant'|'tiger',SoundBuffer>>={};
/** Ordinary visits move silently on load. Play activates sound and controls. */
let audioReady=false, started=false;
const audioSettings: AudioSettings = { ...CONFIG.audio.levels };
const soundscape = new Soundscape({ ...CONFIG.audio, spatial: enhanced ? CONFIG.audio.spatial : undefined });
const audio = new WebAudioSink(undefined, { ...CONFIG.audio, recordings, field });
const mobile=mobileDevice(navigator.userAgent,navigator.maxTouchPoints,matchMedia('(pointer: coarse)').matches);
let soundEnabled=CONFIG.audio.enabled&&(!mobile||CONFIG.audio.mobileEnabled),audioElapsed=0,lastAudioState='off';
// Keep Home independent of later travel and expensive terrain probes.
let home = homeView(world, streamStudy, params);
// Reproduce a review camera across renderers and on Home.
const requestedZoom = Number(params.get('zoom'));
const initialZoom = Number.isFinite(requestedZoom) && requestedZoom > 0
  ? clamp(requestedZoom, CONFIG.camera.minZoom, CONFIG.camera.maxZoom)
  : streamStudy ? CONFIG.streamStudy.zoom : CONFIG.camera.zoom;
const reducedMotion = CONFIG.startup.respectReducedMotion && matchMedia('(prefers-reduced-motion: reduce)').matches;
let paused = CONFIG.startup.paused || reducedMotion;
const preview = previewMotion(fixedCamera, reducedMotion);
let travelTime = 0;
/** A single explicit call can frame its own arrival. Any manual input takes over. */
let landing: { start: number; from: number } | undefined;
let drift = preview, cameraVX = 0, cameraVY = 0, last = 0, frameCount = 0, fpsElapsed = 0;
const keys = new Set<string>();
const pointers = new PointerNavigation();
const menuTap = new TouchTaps();
const secretTaps=new TapSequence();
let driftPause = new InteractionPause(CONFIG.camera.driftResumeSeconds);
/** Browser time is confined to input/presentation; it never changes simulation randomness. */
function pauseDrift(): void { landing = undefined; driftPause.touch(performance.now() / 1000); }
const quiet = params.has('quiet') ? params.get('quiet') === '1' : CONFIG.startup.quietVisit;
const view: InfiniteView = {
  width: 900, height: 500, pixelRatio: 1, cameraX: home.x, cameraY: home.y,
  zoom: initialZoom, grid: CONFIG.camera.grid, quiet: quiet ? new QuietVisit() : undefined,
};
const clock = new FixedClock();
let canvas = el<HTMLCanvasElement>('jungle');
let renderer: Renderer | MeshRenderer, atlas: AtlasManifest;
const initialYaw = ((Number(params.get('yaw')) % 360) || 0) * Math.PI/180;
const initialPitch = clamp(Number(params.get('pitch')) || CONFIG.rendering.elevation, 25, 72)*Math.PI/180;
let yaw=initialYaw,pitch=initialPitch,targetYaw=yaw,targetPitch=pitch;
const camera3D=()=>orbitCamera(view,yaw,pitch);
const geometry=new Frame3D(camera3D());
/** Convert screen motion using the current camera, including after a quarter turn. */
function travel(current:InfiniteView,dx:number,dy:number){
  if(!(renderer instanceof MeshRenderer))return panCamera(current,dx,dy);
  const delta=groundDelta(camera3D(),dx,dy);
  current.cameraX+=delta.x;current.cameraY+=delta.y;
}
let updatePad: ReturnType<typeof bindCameraPad> | undefined;

/** Reset only the orbit, leaving the chosen location, zoom and travel preference intact. */
function resetAngle(): void {
  travelTime = 0;
  const delta = initialYaw - yaw;
  targetYaw = yaw + Math.atan2(Math.sin(delta), Math.cos(delta));
  targetPitch = initialPitch;
  orbit(0, 0);
}

function orbit(horizontal:number,vertical:number,continuous=false){
  if(!(renderer instanceof MeshRenderer))return;
  pauseDrift();
  targetYaw+=horizontal*Math.PI/12;
  const offset=travelPose(travelTime);
  targetPitch=clamp(targetPitch+offset.pitch+vertical*Math.PI/36,25*Math.PI/180,72*Math.PI/180)-offset.pitch;
  if(reducedMotion||paused){yaw=targetYaw+offset.yaw;pitch=targetPitch+offset.pitch;}
  // The normal audio clock follows a held turn. Avoid announcing every frame.
  if (continuous) return;
  const heading = (Math.round((targetYaw+offset.yaw)*180/Math.PI)%360 + 360)%360;
  announce('Camera '+heading+'°, elevation '+Math.round((targetPitch+offset.pitch)*180/Math.PI)+'°');
  updateAudio(0);
}
const announce = (text: string) => { el('announcement').textContent = text; };
let uiVisible=!CONFIG.startup.menuVisible;
let menuTimer:ReturnType<typeof setTimeout>|undefined;
const menuPointers=new Set<number>();
/** Only idle, closed-panel controls disappear. A held control gets a fresh delay on release. */
function keepMenuAwake():void {
  clearTimeout(menuTimer);
  if(!uiVisible||!el('help').hidden||!el('settings').hidden||!el('artifacts').hidden||menuPointers.size)return;
  menuTimer=setTimeout(()=>{if(uiVisible)toggleUI();},CONFIG.interface.menuIdleSeconds*1000);
}
function toggleUI():void {
  uiVisible=!uiVisible;document.body.classList.toggle('ui-hidden',!uiVisible);
  document.querySelectorAll<HTMLElement>('[data-ui]').forEach(node=>{node.inert=!uiVisible;});
  if(!uiVisible){keys.clear();if(document.activeElement instanceof HTMLElement && document.activeElement.closest('[data-ui]'))document.activeElement.blur();}
  keepMenuAwake();
}
for(const type of ['pointermove','focusin','keydown','input','click'] as const)document.addEventListener(type,e=>{
  if(e.target instanceof Element&&e.target.closest('[data-ui], #camera-pad'))keepMenuAwake();
});
document.addEventListener('pointerdown',e=>{
  if(e.target instanceof Element&&e.target.closest('[data-ui], #camera-pad')){menuPointers.add(e.pointerId);keepMenuAwake();}
},{capture:true});
for(const type of ['pointerup','pointercancel','lostpointercapture'] as const)document.addEventListener(type,e=>{
  if(menuPointers.delete(e.pointerId))keepMenuAwake();
},{capture:true});

function syncUI(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-command="q"]').forEach(button => {
    button.setAttribute('aria-pressed', String(!!view.quiet));
    button.querySelector('span')!.textContent = view.quiet ? 'Quiet visit on' : 'Quiet visit off';
  });
  el('travel-state').textContent = drift ? 'Stop automatic travel' : 'Start automatic travel';
  el('pause').setAttribute('aria-pressed', String(paused));
  el('pause-label').textContent = paused ? 'Resume' : 'Pause';
  el('pause-icon').textContent=paused?'▶':'Ⅱ';
  el('zoom-label').textContent = `${Math.round(view.zoom * 100)}%`;
  el<HTMLButtonElement>('zoom-in').disabled=view.zoom>=CONFIG.camera.maxZoom;el<HTMLButtonElement>('zoom-out').disabled=view.zoom<=CONFIG.camera.minZoom;

}
/** Keep the weather preference across both seed changes and landscape edits. */
function replaceWorld(seed: number, habitat: Habitat): void {
  landing = undefined;
  const previous = world;
  world = new InfiniteWorld(seed, habitat, undefined, settings);
  if (previous.climate.automatic) world.climate.automate(seed, world.time);
  else world.weather = previous.weather;
  view.quiet?.leave();
  soundscape.reset();
  audioElapsed = 0;
  clock.reset();
}

function regrow(habitat = world.habitat): void {
  const seed = habitat === world.habitat ? (world.seed + CONFIG.startup.regrowSeedStep) >>> 0 : world.seed;
  replaceWorld(seed, habitat);
  home = !streamStudy && habitat === 'wetland' && settings.water
    ? world.landmark(TerrainKind.Shallow) : homeView(world, streamStudy);
  view.cameraX = home.x;
  view.cameraY = home.y;
  cameraVX = cameraVY = 0;
  travelTime = 0;
  if (fixedCamera) drift = false;
  syncUI();
  announce(`New ${habitat} world, seed ${world.seed}.`);
}
/** T takes over from any remaining review cues, even midway through a fade. */
function weather(): void {
  const choices: Weather[] = ['sun', 'rain', 'dusk', 'night'];
  const next = choices[(choices.indexOf(world.weather) + 1) % choices.length]!;
  world.climate.select(next, world.time);
  announce('Weather · ' + next);
  syncUI();
}
function zoom(delta: number): void { pauseDrift(); view.zoom = clamp(view.zoom + delta, CONFIG.camera.minZoom, CONFIG.camera.maxZoom); syncUI(); }
/** Return to the opening without resetting simulation time. */
function recenter(): void {
  yaw=targetYaw=initialYaw;pitch=targetPitch=initialPitch;
  pauseDrift();
  view.quiet?.leave();
  view.cameraX = home.x; view.cameraY = home.y;
  travelTime = 0;
  cameraVX = cameraVY = 0;
  view.zoom = initialZoom;
  drift = !fixedCamera && CONFIG.camera.drift && !paused && !reducedMotion;
  syncUI();
}
let landscapeIndex = 0;
function nextLandscape(): void { pauseDrift();
  if(landscapeIndex++%5===4){
    if(!settings.water){announce('Increase Water abundance in Settings to visit a stream.');return;}
    const next=world.riverLandmark(view.cameraX,view.cameraY);view.cameraX=next.x;view.cameraY=next.y;cameraVX=cameraVY=0;syncUI();announce('Following a flowing jungle stream.');return;
  }
  const kind = [TerrainKind.Dry, TerrainKind.Meadow, TerrainKind.Deep, TerrainKind.Forest][(landscapeIndex-1) % 5]!;
  const next = world.landmark(kind, view.cameraX, view.cameraY); view.cameraX = next.x; view.cameraY = next.y; cameraVX = cameraVY = 0;
  syncUI(); announce(`Exploring ${TERRAIN_NAMES[kind]!.toLowerCase()}.`);
}
let wildlifeIndex=0;
function nextWildlife():void { pauseDrift();
  const kind=(['deer',...ECO_KINDS,'toucan','orangutan','jaguar'] as const)[wildlifeIndex++%(ECO_KINDS.length+4)]!;
  if(!settings.animals||(!settings.water&&['fish','whale','seagull','beaver','crocodile','toad'].includes(kind))||(!settings.plants&&['monkey','macaw','parakeet','kingfisher','toucan','orangutan','boa','squirrel'].includes(kind))){announce('Increase animal life and its habitat (trees or water) in Settings to find this wildlife.');return;}
  const next=world.wildlifeLandmark(kind,view.cameraX,view.cameraY);view.cameraX=next.x;view.cameraY=next.y;cameraVX=cameraVY=0;
  syncUI();announce(`Watching ${kind==='blackBear'?'black bear':kind} habitat.`);
}
function help(open = !uiVisible || el('help').hidden): void {
  if(open&&!uiVisible)toggleUI();
  if(open){showArtifacts(false);showSettings(false);el<HTMLDetailsElement>('keyboard-commands').open=true;}
  el('help').hidden=!open;
  if(open)el('help').scrollTop=0;
  el('help-button').setAttribute('aria-expanded',String(open));keepMenuAwake();
}
function showSettings(open=el('settings').hidden):void{
  if(open&&!uiVisible)return;
  el('settings').hidden=!open;el('settings-button').setAttribute('aria-expanded',String(open));
  if(open){showArtifacts(false);el('help').hidden=true;el('help-button').setAttribute('aria-expanded','false');keys.clear();}
  keepMenuAwake();
}
el('settings-button').onclick=()=>showSettings();el('close-settings').onclick=()=>{showSettings(false);el('settings-button').focus();};
let settingsTimer:ReturnType<typeof setTimeout>|undefined;
function applyWorldSettings():void{
  clearTimeout(settingsTimer);settingsTimer=undefined;
  replaceWorld(world.seed, world.habitat);
  pauseDrift();
  syncUI();
  announce('Landscape settings applied.');
}
const controls:readonly [keyof WorldSettings,string,number][]=[['plants','Trees & undergrowth',CONFIG.world.limits.plants*100],['animals','Animal life',CONFIG.world.limits.animals*100],['water','Water abundance',CONFIG.world.limits.landscape*100],['waterSize','Lake size',CONFIG.world.limits.landscape*100],['barren','Barren clearings',CONFIG.world.limits.landscape*100],['meadow','Meadows',CONFIG.world.limits.landscape*100],['hills','Hills',CONFIG.world.limits.landscape*100]];
function slider(container:HTMLElement,key:string,label:string,max:number,value:number,change:(n:number)=>void,unit=''){
 const row=document.createElement('label');row.className='setting';
 const title=document.createElement('span');title.className='setting-label';title.textContent=label;
 const output=document.createElement('output');const input=document.createElement('input');input.id=`setting-${key}`;input.type='range';input.min='0';input.max=String(max);input.step='1';input.value=String(Math.round(value*100));input.setAttribute('aria-label',label);output.htmlFor=input.id;
 const render=()=>{output.value=unit==='×'?`${(Number(input.value)/100).toFixed(2)}×`:`${input.value}%`;};render();title.append(output);row.append(title,input);container.append(row);
 input.oninput=()=>{render();change(Number(input.value)/100);};return{input,render};
}
const worldControls=controls.map(([key,label,max])=>({key,...slider(el('world-sliders'),key,label,max,settings[key],value=>{
 settings=normalizeSettings({...settings,[key]:value});clearTimeout(settingsTimer);settingsTimer=setTimeout(applyWorldSettings,CONFIG.interface.settingsDebounceMs);
},key==='animals'||key==='plants'?'×':'')}));
el('reset-settings').onclick=()=>{clearTimeout(settingsTimer);settings=normalizeSettings({...settings,...CONFIG.world.settings});for(const c of worldControls){c.input.value=String(Math.round(settings[c.key]*100));c.render();}applyWorldSettings();};
/** Hidden editor has no toolbar entry and never changes the current seed. */
function showArtifacts(open=el('artifacts').hidden):void{
 if(open&&!uiVisible)toggleUI();
 el('artifacts').hidden=!open;
 if(open){help(false);showSettings(false);keys.clear();el('artifacts').scrollTop=0;}
 keepMenuAwake();
}
el('close-artifacts').onclick=()=>showArtifacts(false);
const artifactControls:{key:ArtifactKey;input:HTMLInputElement;render:()=>void}[]=[];
for(const [group,kinds] of Object.entries(ARTIFACT_GROUPS)){
 const section=document.createElement('details'),title=document.createElement('summary');title.textContent=group;section.append(title);el('artifact-sliders').append(section);
 for(const kind of kinds){const key:ArtifactKey=`chance_${kind}`;
  artifactControls.push({key,...slider(section,key,artifactLabel(kind),group==='Vegetation'?100:300,settings[key],value=>{
   settings=normalizeSettings({...settings,[key]:value});clearTimeout(settingsTimer);settingsTimer=setTimeout(applyWorldSettings,CONFIG.interface.settingsDebounceMs);
  })});
 }
}
el('reset-artifacts').onclick=()=>{
 clearTimeout(settingsTimer);settings=normalizeSettings({...settings,...ARTIFACT_DEFAULTS});
 for(const c of artifactControls){c.input.value=String(settings[c.key]*100);c.render();}applyWorldSettings();
};
for(const [key,label] of [['master','Master volume'],['ambience','Environment volume'],['wildlife','Animal sounds']] as const)slider(el('audio-sliders'),key,label,100,audioSettings[key],value=>{audioSettings[key]=value;updateAudio(0);});
function updateAudio(dt:number):void{
 if(lastAudioState!==audio.state){lastAudioState=audio.state;syncSound();}
 if(!started||(!soundEnabled&&audio.state==='off'))return;
 const scene = jungleSound(world, view.cameraX, view.cameraY, streamStudy && (enhanced || mix === 'm1'), spatial, view.quiet,renderer instanceof MeshRenderer?yaw:undefined);
 audio.apply(soundscape.update(scene,dt,audioSettings,soundEnabled&&audio.state==='running'&&!paused&&!document.hidden));
}
function syncSound():void {
 const running=audio.state==='running';
 el('sound-toggle').textContent=soundEnabled?'Mute sound':'Enable sound';
 el('sound-toggle').setAttribute('aria-pressed',String(soundEnabled));
 const mute=el<HTMLButtonElement>('mute-button');
 mute.setAttribute('aria-label',soundEnabled?'Mute sound':'Unmute sound');
 mute.setAttribute('aria-pressed',String(!soundEnabled));
 mute.title=soundEnabled?'Mute sound':'Unmute sound';
 mute.classList.toggle('muted',!soundEnabled);
 el('sound-status').textContent=!soundEnabled?'Sound muted.':running?'Sound on · nearby calls blend with the forest.':'Sound ready · click or press a key to start audio.';
}
function unlockSound():void {
 if(!started||!audioReady||!soundEnabled||audio.state==='running')return;
 // Some browsers leave resume pending until a gesture. A later gesture must be able to retry.
 void audio.enable().then(()=>{syncSound();updateAudio(0);}).catch(()=>{
  syncSound();el('sound-status').textContent='Audio is waiting for permission. Try Enable sound again.';
 });
}
function toggleSound():void {soundEnabled=!soundEnabled;if(soundEnabled)unlockSound();syncSound();updateAudio(0);}
el('sound-toggle').onclick=toggleSound;el('mute-button').onclick=toggleSound;
function audioGesture(e:Event):void {
 if(e.target instanceof Element&&e.target.closest('#mute-button, #sound-toggle'))return;
 unlockSound();
}
window.addEventListener('pointerdown',audioGesture,{capture:true});
window.addEventListener('keydown',audioGesture,{capture:true});
window.addEventListener('pagehide',()=>audio.dispose());
window.addEventListener('pageshow',()=>{syncSound();unlockSound();});
el('help-button').onclick = () => help(); el('close-help').onclick = () => { help(false); el('help-button').focus(); };
/** Consume any old contacts immediately at either edge of a pause. */
function togglePause(): void {
  paused = !paused;
  audioElapsed = 0;
  updateAudio(0);
  syncUI();
}
el('pause').onclick = togglePause;
el('zoom-in').onclick = () => zoom(CONFIG.camera.zoomStep); el('zoom-out').onclick = () => zoom(-CONFIG.camera.zoomStep);
/** The explicit call shortcut cycles designs without disturbing other visiting crews. */
let nextCalledShip=0;
/** One action path for physical shortcuts and the tappable field guide. */
function executeCommand(key:string):void {
  if(settingsTimer){clearTimeout(settingsTimer);applyWorldSettings();}
  if (key === '?') help();
  else if(key==='h')showArtifacts();
  else if(key==='teleport'){
    const options=el('teleport-options');options.hidden=!options.hidden;
    el('teleport-toggle').setAttribute('aria-expanded',String(!options.hidden));
  }
  else if(key==='shift+z'){const s=world.zenLandmark(view.cameraX,view.cameraY);if(!s){announce('Raise Pagoda likelihood in H controls to find a sanctuary.');return;}pauseDrift();drift=false;view.cameraX=s.x-.4;view.cameraY=s.y-.4;
    if(renderer instanceof MeshRenderer){
      const shift=1.38/Math.tan(pitch);
      view.cameraX-=Math.cos(yaw+Math.PI/4)*shift;
      view.cameraY-=Math.sin(yaw+Math.PI/4)*shift;
    }
    view.zoom=Math.min(view.zoom,.85);cameraVX=cameraVY=0;showArtifacts(false);syncUI();announce('Visiting a zen sanctuary. P resumes automatic travel.');}
  else if (key === 'escape') {help(false);showSettings(false);showArtifacts(false);}
  else if(key==='o')showSettings();
  else if (key === 'r') regrow();
  else if (key === 't') weather();
  else if (key === 'shift+t') {
    if (!world.climate.automatic) world.climate.automate(world.seed, world.time);
    announce('Automatic weather on.');
  }
  else if (key === 'q') {
    view.quiet = view.quiet ? undefined : new QuietVisit();
    syncUI();
    updateAudio(0);
    announce(view.quiet ? 'Quiet visit on.' : 'Quiet visit off.');
  }
  else if (key === 'v') {
    if (!settings.chance_volcano) {
      announce('Raise Volcano likelihood in H controls to visit one.');
      return;
    }
    pauseDrift();
    const site = world.volcanoLandmark(view.cameraX, view.cameraY);
    view.quiet?.invite(site);
    drift = false;
    view.cameraX = site.x;
    view.cameraY = site.y - .75;
    if (renderer instanceof MeshRenderer) {
      // Approach from the exposed lava pool. A previous orbit can otherwise hide
      // the animal and channel on the far side of the mountain.
      const pool = lavaPoint(site, .82);
      const angle = Math.atan2(pool.y - site.y, pool.x - site.x);
      travelTime = 0;
      yaw = targetYaw = angle - Math.PI/4;
      pitch = targetPitch = CONFIG.rendering.elevation * Math.PI/180;
      view.cameraX = site.x - Math.cos(angle) * site.radius * .38;
      view.cameraY = site.y - Math.sin(angle) * site.radius * .38;
      const fit = Math.min(view.width, view.height * 1.35) / (view.pixelRatio * 96 * Math.SQRT2 * .9 * site.radius * 2.35);
      view.zoom = clamp(fit, CONFIG.camera.minZoom, 1);
    }
    cameraVX = cameraVY = 0;
    showArtifacts(false);
    syncUI();
    announce('Exploring an active volcano. P resumes automatic travel.');
  }
  else if(key==='shift+u'){
    const ship=world.callSpacecraft(view.cameraX,view.cameraY,SPACE_KINDS[nextCalledShip],renderer instanceof MeshRenderer ? yaw : 0);
    if(!ship){announce('No safe landing area nearby. Explore toward a dry clearing and try Shift+U again.');return;}
    view.quiet?.invite(ship);
    pauseDrift();drift=false;paused=false;view.cameraX=ship.x;view.cameraY=ship.y;cameraVX=cameraVY=0;syncUI();
    showArtifacts(false);
    if (renderer instanceof MeshRenderer && !reducedMotion) {
      landing = { start: world.time, from: view.zoom };
    }
    nextCalledShip=(nextCalledShip+1)%SPACE_KINDS.length;
    announce(`${ship.kind[0]!.toUpperCase()+ship.kind.slice(1)} called. Shift+U calls the next design; P resumes automatic travel.`);
  }
  else if (key === 'u') {
    const site=world.spacecraftLandmark(view.cameraX,view.cameraY);
    if(!site){announce('No spacecraft clearing found nearby. Increase animal life in Settings or explore farther.');return;}
    view.quiet?.invite(site);
    pauseDrift();drift=false;view.cameraX=site.x;view.cameraY=site.y;cameraVX=cameraVY=0;showArtifacts(false);syncUI();
    announce('Watching a rare spacecraft clearing. Visitors arrive and depart; P resumes automatic travel.');
  }
  else if (key === 'n') nextLandscape();
  else if (key === 'j') nextWildlife();
  else if (key === ' ') togglePause();
  else if (key === 'p') {
    landing = undefined;
    drift = !drift;
    driftPause = new InteractionPause(CONFIG.camera.driftResumeSeconds);
    if (!drift) cameraVX = cameraVY = 0;
    else if (!world.climate.automatic) world.climate.automate(world.seed, world.time);
    syncUI();
    announce(drift ? 'Automatic travel on.' : 'Camera stopped.');
  }
  else if (key === '[' || key === ']') orbit(key==='['?-1:1,0);
  else if (key === ',' || key === '.') orbit(0,key===','?-1:1);
  else if (key === 'g') view.grid = !view.grid;
  else if (key === '+' || key === '=') zoom(CONFIG.camera.zoomStep);
  else if (key === '-') zoom(-CONFIG.camera.zoomStep);
  else if (key === 'home' || key === '0') { recenter(); }
  else if (['1','2','3'].includes(key)) regrow(HABITATS[Number(key) - 1]!);
}
for(const button of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-command]')))button.onclick=()=>{
  const key=button.dataset.command!;
  if(key==='enter'){toggleUI();return;}
  // Touch arrows take a discrete screen-space step; held keyboard travel stays continuous.
  const direction=key.replace('fast-',''),fast=key.startsWith('fast-');
  if(['arrowleft','arrowright','arrowup','arrowdown'].includes(direction)){
    pauseDrift();cameraVX=cameraVY=0;
    const distance=(fast?CONFIG.camera.fastMoveSpeed:CONFIG.camera.moveSpeed)*.25*view.pixelRatio;
    travel(view,(direction==='arrowright'?1:direction==='arrowleft'?-1:0)*distance,
      (direction==='arrowdown'?1:direction==='arrowup'?-1:0)*distance);
    syncUI();return;
  }
  executeCommand(key);
};
window.addEventListener('keydown', e => {
  // Leave native keyboard activation of Play intact; no jungle shortcuts before it.
  if(!started){if(e.key==='Escape')e.preventDefault();return;}
  // Preserve native activation for links and the actionable guide buttons.
  if(e.key==='Enter'&&e.target instanceof Element&&e.target.closest('#github-link, [data-command], #camera-pad'))return;
  if(e.key==='Enter'&&!e.metaKey&&!e.ctrlKey&&!e.altKey){e.preventDefault();if(!e.repeat)toggleUI();return;}
  if (e.metaKey || e.ctrlKey || e.altKey || (e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName))) return;
  const key = e.key.toLowerCase();
  if (key === 'shift') keys.add(key);
  if (['arrowleft','arrowright','arrowup','arrowdown','w','a','s','d'].includes(key)) { e.preventDefault(); keys.add(key); pauseDrift(); }
  if (e.repeat) return;
  if(key===' '&&e.target instanceof HTMLButtonElement)return;
  if([' ','home','0','?'].includes(key))e.preventDefault();
  executeCommand(['u','z','t'].includes(key)&&e.shiftKey?`shift+${key}`:key);
});
window.addEventListener('keyup', e => { if (keys.delete(e.key.toLowerCase())&&e.key.toLowerCase()!=='shift') pauseDrift(); });
function clearNavigation(): void { if(pointers.navigating||keys.size>Number(keys.has('shift')))pauseDrift(); keys.clear(); pointers.clear(); menuTap.clear(); secretTaps.clear(); menuPointers.clear();keepMenuAwake();cameraVX = cameraVY = 0; }
window.addEventListener('blur', clearNavigation);
document.addEventListener('visibilitychange', () => { last = 0; audioElapsed = 0; clearNavigation(); updateAudio(0); });
function bindCanvas(): void {
  canvas.addEventListener('pointerdown', e => {
    if (!started || e.button !== 0 || !pointers.begin(e.pointerId, { x: e.clientX, y: e.clientY })) return;
    menuTap.begin(e.pointerId,{x:e.clientX,y:e.clientY},e.timeStamp);
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    menuTap.move(e.pointerId,{x:e.clientX,y:e.clientY});
    const gesture = pointers.move(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!gesture) return;
    const rect = canvas.getBoundingClientRect();
    const backing = (p: { x: number; y: number }) => ({ x: (p.x - rect.left) * view.width / rect.width, y: (p.y - rect.top) * view.height / rect.height });
    if(renderer instanceof MeshRenderer){
      const before=camera3D();
      view.zoom=clamp(view.zoom*gesture.zoomRatio,CONFIG.camera.minZoom,CONFIG.camera.maxZoom);
      moveOrbit(view,before,camera3D(),backing(gesture.from),backing(gesture.to));
    }else gestureCamera(view, { from: backing(gesture.from), to: backing(gesture.to), zoomRatio: gesture.zoomRatio }, CONFIG.camera.minZoom, CONFIG.camera.maxZoom);
    cameraVX = cameraVY = 0; pauseDrift(); syncUI();
  });
  const release = (e: PointerEvent) => {
    const moved=pointers.navigating;
    const tapped=e.type==='pointerup'?menuTap.end(e.pointerId,e.timeStamp):0;
    if(e.type!=='pointerup')menuTap.cancel(e.pointerId);
    // Mouse clicks toggle individually; a touch double-tap always leaves the menu open.
    const secret=e.pointerType==='touch'&&tapped&&secretTaps.accept(e.timeStamp,{x:e.clientX,y:e.clientY});
    if(e.type==='pointercancel'||e.type==='pointerup'&&!tapped)secretTaps.clear();
    if(secret)showArtifacts();
    else if(tapped&&(e.pointerType!=='touch'||tapped===1||!uiVisible))toggleUI();
    else if(tapped===2)keepMenuAwake();
    if(pointers.end(e.pointerId)&&moved)pauseDrift();
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('lostpointercapture', release);
  canvas.addEventListener('wheel', e => { e.preventDefault(); if(!started)return; pauseDrift(); zoom(e.deltaY > 0 ? -CONFIG.camera.wheelZoomStep : CONFIG.camera.wheelZoomStep); }, { passive: false });
}
async function loadAtlas(): Promise<PixelImage> {
  const response = await fetch(new URL(atlasManifestUrl, import.meta.url)); if (!response.ok) throw new Error('Cannot load sprite manifest'); if(!response.body)throw new Error('Empty sprite manifest response');
  atlas=decodeRuntimeAtlas(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json());
  const image = new Image(); image.src = new URL(atlasImageUrl, import.meta.url).href; await image.decode();
  const surface = document.createElement('canvas'); surface.width = image.width; surface.height = image.height;
  const ctx = surface.getContext('2d', { willReadFrequently: true })!; ctx.drawImage(image, 0, 0);
  // Reuse the readback bytes and release the scratch canvas before GPU upload.
  const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
  surface.width = surface.height = 0;
  return { width: image.width, height: image.height, data: new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength) };
}
function freshCanvas(): void { clearNavigation(); const next = canvas.cloneNode() as HTMLCanvasElement; canvas.replaceWith(next); canvas = next; }
function resize(): void {
  const rect = el('stage').getBoundingClientRect();
  const maxRatio=renderer instanceof CanvasRenderer?CONFIG.rendering.canvasPixelRatio:CONFIG.rendering.webglPixelRatio;
  const ceiling=renderer instanceof MeshRenderer ? Math.sqrt(CONFIG.rendering.scenePixels/Math.max(1,rect.width*rect.height)):maxRatio;
  view.pixelRatio=Math.min(devicePixelRatio||1,maxRatio,ceiling,geometry.reduced ? .72 : maxRatio);
  view.width = Math.max(1, Math.round(rect.width * view.pixelRatio)); view.height = Math.max(1, Math.round(rect.height * view.pixelRatio));

}
const resizeObserver = new ResizeObserver(resize); resizeObserver.observe(el('stage')); resize();
const stageSamples = Array.from({length:4},()=>new Float64Array(CONFIG.interface.statsSamples));
const cpuSamples = new Float64Array(CONFIG.interface.statsSamples); let sampleCursor = 0, sampleCount = 0;
const animationBudget = new AnimationBudget(CONFIG.rendering.animationBudget);
/** A stationary pause holds the last presented canvas, even on software WebGL. */
let stillFrame='', stillWorld:InfiniteWorld|undefined;
function loop(now: number): void {
  const cpuStart = performance.now();
  const elapsed = last ? (now - last) / 1000 : 0;
  const playing = started || preview;
  const dt = playing && !document.hidden ? Math.min(elapsed, .1) : 0; last = now;
  updatePad?.(dt, yaw);
  let dx = Number(keys.has('arrowright') || keys.has('d')) - Number(keys.has('arrowleft') || keys.has('a'));
  let dy = Number(keys.has('arrowdown') || keys.has('s')) - Number(keys.has('arrowup') || keys.has('w'));
  const norm = Math.hypot(dx, dy); if (norm) { dx /= norm; dy /= norm; }
  const interacting = pointers.navigating || keys.size > Number(keys.has('shift'));
  const tracking = drift && !paused && !driftPause.blocked(now / 1000, interacting);
  if (tracking) travelTime += dt;
  if (landing && !paused) {
    const age = world.time - landing.start;
    const next = landingZoom(age, landing.from, view.width/view.pixelRatio, view.height/view.pixelRatio);
    if (next !== view.zoom) {
      view.zoom = next;
      el('zoom-label').textContent = Math.round(next * 100) + '%';
    }
    if (age >= 7.2) { landing = undefined; syncUI(); }
  }
  const offset = travelPose(travelTime);
  if (!paused && renderer instanceof MeshRenderer) {
    yaw = ease(yaw, targetYaw + offset.yaw, .13, dt);
    pitch = ease(pitch, clamp(targetPitch + offset.pitch, 25*Math.PI/180, 72*Math.PI/180), .13, dt);
  }
  const speed = (keys.has('shift') ? CONFIG.camera.fastMoveSpeed : CONFIG.camera.moveSpeed) * view.pixelRatio;
  const targetX = norm ? dx * speed : tracking ? offset.speed * view.pixelRatio : 0;
  const targetY = norm ? dy * speed : 0;
  cameraVX = ease(cameraVX, targetX, CONFIG.camera.easingSeconds, dt); cameraVY = ease(cameraVY, targetY, CONFIG.camera.easingSeconds, dt);
  if (playing && (!paused || norm)) travel(view, cameraVX * dt, cameraVY * dt);
  view.quiet?.follow(view.cameraX, view.cameraY);
  if((paused||!playing)&&renderer instanceof MeshRenderer){
    const key=[view.cameraX,view.cameraY,view.width,view.height,view.zoom,yaw,pitch,view.grid,
      !!view.quiet,view.quiet?.invited,world.climate.revision,world.time].join('/');
    if(key===stillFrame&&stillWorld===world){requestAnimationFrame(animate);return;}
    stillFrame=key;stillWorld=world;
  }else{stillFrame='';stillWorld=undefined;}
  world.ensure(renderer instanceof MeshRenderer ? orbitBounds(camera3D()) : cameraBounds(view));
  const streamed = performance.now();
  if (playing && !paused && !document.hidden) clock.advance(dt, step => world.update(step));
  const simulated = performance.now();
  let count:number, composed:number;
  if(renderer instanceof MeshRenderer) {
    const light=composeWorld(geometry,world,camera3D(),clock.alpha,view.quiet,streamStudy);
    composed=performance.now();
    renderer.render(geometry,{...light,grid:view.grid});
    count=geometry.triangles;
  } else {
    const frame=composeInfinite(world, atlas, view, clock.alpha, animationBudget.detail, streamStudy);
    composed=performance.now();
    renderer.render(frame);
    count=frame.commands.length;
  }
  const submitted = performance.now();
  if (playing && !paused && !document.hidden) animationBudget.record(submitted - cpuStart, elapsed);
  [streamed-cpuStart, simulated-streamed, composed-simulated, submitted-composed].forEach((value,i)=>stageSamples[i]![sampleCursor%CONFIG.interface.statsSamples]=value);
  audioElapsed+=dt;if(audioElapsed>=CONFIG.audio.updateInterval){updateAudio(audioElapsed);audioElapsed=0;}
  cpuSamples[sampleCursor++ % cpuSamples.length] = performance.now() - cpuStart; sampleCount = Math.min(sampleCount + 1, cpuSamples.length);
  frameCount++; fpsElapsed += elapsed;
  if (fpsElapsed >= CONFIG.interface.statsInterval) { el('fps').textContent = String(Math.round(frameCount / fpsElapsed)); el('draws').textContent = String(count); el('cpu').textContent = cpuSamples.slice(0, sampleCount).sort()[Math.floor(sampleCount * .95)]!.toFixed(1); ['stream-cpu','sim-cpu','compose-cpu','render-cpu'].forEach((id,i)=>el(id).textContent=stageSamples[i]!.slice(0,sampleCount).sort()[Math.floor(sampleCount*.95)]!.toFixed(1)); updateStats(count); frameCount = 0; fpsElapsed = 0; }
  requestAnimationFrame(animate);
}
/** A runtime exception must leave a useful diagnosis instead of a silently frozen canvas. */
let recovering=false;
function animate(now:number):void {
  if(recovering)return;
  try { loop(now); }
  catch(error){
    console.error('Jungle frame failed',error);
    paused=true;syncUI();
    el<HTMLDialogElement>('start-screen').close();
    const notice=el('loading');notice.hidden=false;notice.setAttribute('role','alert');
    const message=document.createElement('p');message.textContent=`The jungle stopped: ${error instanceof Error?error.message:String(error)}`;
    const reload=document.createElement('button');reload.textContent='Reload jungle';reload.addEventListener('click',()=>location.reload());
    notice.replaceChildren(message,reload);canvas.setAttribute('aria-busy','false');
    audio.dispose();
  }
}
function updateStats(quads: number): void {
  const stats = world.stats;
  const values = { 'world-size': `≈${stats.worldSize}`, resident: stats.resident, 'active-tiles': stats.active,
    generated: stats.generated, expired: stats.expired, 'rendered-unique': `≈${stats.renderedUnique}`, 'visible-tiles': stats.renderedNow, agents: stats.agents, animals: stats.animals, herds: stats.herds };
  for (const [id, value] of Object.entries(values)) el(id).textContent = String(value);
  // Explicit estimate of owned resources, not a claim to know the browser's total RAM.
  const bytes = audio.bytes + stats.estimatedBytes + (renderer.auxiliaryBytes ?? 0) + (renderer instanceof MeshRenderer ? geometry.instances * 64 : atlas.width * atlas.height * 8 + quads * 256) + view.width * view.height * 8;
  el('memory').textContent = (bytes / 1e9).toFixed(3);
  el('cache-memory').textContent = `${(stats.cachedBytes / 1048576).toFixed(2)} / ${(world.cache.budget.maxBytes / 1048576).toFixed(0)}`;
  const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
  el('heap').textContent = heap ? (heap / 1e9).toFixed(3) : 'n/a';
  const orientation = renderer instanceof MeshRenderer
    ? ' · yaw ' + (yaw*180/Math.PI).toFixed(1) + '° · elevation ' + (pitch*180/Math.PI).toFixed(1) + '°' : '';
  el('location-info').textContent = `Seed ${world.seed} · ${view.cameraX.toFixed(1)}, ${view.cameraY.toFixed(1)} · ${world.weather} (${world.climate.automatic ? 'auto' : 'manual'})` + orientation;
}
/** The Play activation supplies the browser gesture required by Web Audio. */
el<HTMLDialogElement>('start-screen').addEventListener('cancel',e=>e.preventDefault());
el('play-button').onclick=()=>{
  if(started||!audioReady)return;
  started=true;
  el<HTMLButtonElement>('mute-button').disabled=false;
  // Explicit Play also opts into motion when the initial preference was paused.
  paused = false;
  if (!preview) last = 0;
  keys.clear();
  el<HTMLDialogElement>('start-screen').close();
  if (renderer instanceof MeshRenderer) updatePad = bindCameraPad(el('camera-pad'), orbit, resetAngle);
  unlockSound();syncUI();syncSound();
  canvas.focus({preventScroll:true});
};
/** Fetch alongside the atlas. A missing take never blocks startup or changes the planner. */
async function preloadField(): Promise<void> {
  if (!field || mix === 'synthesis') return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CONFIG.audio.fieldTimeoutMs);
  try {
    const bank = await loadFieldBank(async kind => {
      const url = __FIELD_AUDIO__[kind];
      if (!url) throw new Error('Optional recording absent');
      const response = await fetch(new URL(url, import.meta.url), { signal: controller.signal });
      if (!response.ok) throw new Error('Optional recording unavailable');
      return new Uint8Array(await response.arrayBuffer());
    });
    Object.assign(field, bank);
  } finally {
    clearTimeout(timeout);
  }
}

async function start(): Promise<void> {
  const optional = preloadField();
  const requested=params.get('renderer') ?? CONFIG.rendering.renderer;
  let live:MeshRenderer|undefined;
  if(requested==='3d'){
    try { live=new MeshRenderer(canvas,groundGLSL+waterGLSL,CONFIG.rendering.shadowSize/(mobile?2:1)); }
    catch(error){ console.warn('3D unavailable. Using the sprite renderer.',error);freshCanvas(); }
  }
  for(const [kind,url] of [['elephant',elephantAudioUrl],['tiger',tigerAudioUrl]] as const)if(CONFIG.audio.sounds[kind].enabled){
    const response=await fetch(new URL(url,import.meta.url));
    if(!response.ok)throw new Error(`Cannot load ${kind} recording; run npm run build`);
    recordings[kind]=decodePcmWav(new Uint8Array(await response.arrayBuffer()));
  }
  await optional;
  audioReady=true;
  if(live){
    renderer=live;
    geometry.reduced=live.reduced;
  }
  else {
    const pixels=await loadAtlas();
    try { if(requested==='canvas')throw new Error('Canvas requested');renderer=new WebGLRenderer(canvas,pixels); }
    catch { freshCanvas();renderer=new CanvasRenderer(canvas,pixels,{maxEntries:CONFIG.rendering.canvasTintEntries,maxBytes:CONFIG.rendering.canvasTintBytes}); }
  }
  resize(); bindCanvas();
  el('draws').nextElementSibling!.textContent=live?'TRIANGLES':'QUADS';
  for(const node of Array.from(document.querySelectorAll<HTMLElement>('[data-orbit]')))node.hidden=!live;
  canvas.addEventListener('webglcontextlost',async e=>{
    e.preventDefault();
    // Stop frame submission until the optional fallback atlas is ready.
    recovering=true;
    renderer.dispose();freshCanvas();bindCanvas();
    try{
      const pixels=await loadAtlas();
      renderer=new CanvasRenderer(canvas,pixels,{maxEntries:CONFIG.rendering.canvasTintEntries,maxBytes:CONFIG.rendering.canvasTintBytes});
      resize();el('renderer').textContent=renderer.name;el('draws').nextElementSibling!.textContent='QUADS';
      for(const node of Array.from(document.querySelectorAll<HTMLElement>('[data-orbit]')))node.hidden=true;
      announce('Graphics context lost. Continued with Canvas rendering.');
      recovering=false;last=0;requestAnimationFrame(animate);
    }catch(error){el('loading').hidden=false;el('loading').textContent='Could not recover graphics. Reload to retry.';console.error(error);}
  });
  el('renderer').textContent = renderer.name; syncUI(); syncSound();
  // Keep the loading scene visible until the first real jungle frame is drawn.
  await new Promise<void>((resolve,reject)=>requestAnimationFrame(time=>{try{loop(time);resolve();}catch(error){reject(error);}}));
  el('loading').hidden=true;canvas.setAttribute('aria-busy','false');
  el<HTMLDialogElement>('start-screen').showModal();
  logStartup();
}
/** Snapshot only after the first frame, when streaming and visible-tile counts are populated. */
function logStartup(): void {
  console.groupCollapsed('Infinite Jungle ready');
  console.info('Build', __BUILD_INFO__);
  console.info('Runtime', {
    renderer: renderer.name, startupMs: Math.round(performance.now() - startupStarted),
    seed: world.seed, habitat: world.habitat, weather: world.weather, mobile, paused, drift,
    viewport: { width: view.width, height: view.height, pixelRatio: view.pixelRatio },
    camera: { x: view.cameraX, y: view.cameraY, zoom: view.zoom },
    sound: { enabled: soundEnabled, state: audio.state, levels: { ...audioSettings } },
  });
  console.info('World settings', { ...settings });
  console.info('Application defaults', structuredClone(CONFIG));
  console.info('Initial world stats (memory is estimated, not total browser RAM)', world.stats);
  console.info('Budgets', { cache: { ...world.cache.budget }, maxActiveChunks: CONFIG.world.maxActiveChunks });
  if(renderer instanceof MeshRenderer)console.info('3D geometry',{instances:geometry.instances,triangles:geometry.triangles,draws:renderer.draws});
  else console.info('Atlas', { width: atlas.width, height: atlas.height, sprites: Object.keys(atlas.sprites).length, ...atlas.stats });
  console.groupEnd();
}
toggleUI();
start().catch(error => { console.error(error);el('loading').hidden=false;el('loading').setAttribute('role','alert');el('loading').textContent = 'The jungle could not load. Run npm run build, then refresh.';canvas.setAttribute('aria-busy','false'); });
