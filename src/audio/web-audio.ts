/** Lazy Web Audio adapter. One context shares decoded buffers, loops and a bounded voice pool. */
import { BED_KINDS, SOUND_KINDS, type AudioSink, type BedKind, type AudioKind, type SoundFrame } from './mixer';
import { synthesize, type SoundBuffer, type SoundTuning, type SoundKind } from './synthesis';
import { synthesizeStudy, type StudyKind } from './study';
import { impactTuning } from './study-mix';
import { CALL_TAKES, eventTake, loopPhase, streamRate, STREAM_TAKES, type FieldBank, type FieldKind } from './field';
import { articulation, recordedDetail, lavaSound } from './detail';
import { STREAM_SLOTS } from './spatial';

/** Browser settings and optional recordings injected at the application boundary. */
export interface WebAudioOptions {
  sampleRate?: number;
  seed?: number;
  maxVoices?: number;
  masterFade?: number;
  environmentFade?: number;
  sounds?: Partial<Record<AudioKind, SoundTuning>>;
  recordings?: Partial<Record<AudioKind, SoundBuffer>>;
  field?: FieldBank;
}

/** Reuse these nodes across frames. Only directional layers require a panner. */
interface Loop {
  source: AudioBufferSourceNode;
  gain: GainNode;
  pan?: StereoPannerNode;
}

/** A mono source can pan across the scene without moving the underlying stereo forest bed. */
const STUDY_LOOPS = ['stream', 'gust'] as const;
type LoopKey = 'lava' | BedKind | typeof STUDY_LOOPS[number] | number;

/** No context or sound generation before the user's play gesture. */
export class WebAudioSink implements AudioSink {
  private context?: AudioContext;
  private master?: GainNode;
  private compressor?: DynamicsCompressorNode;
  private buffers = new Map<AudioKind | StudyKind | FieldKind | 'lava', AudioBuffer>();
  private beds = new Map<LoopKey, Loop>();
  private voices = new Set<AudioBufferSourceNode>();
  private last?: SoundFrame;
  /** A shared, feedback-free return. Its length never depends on the number of voices. */
  private reflection?: { delay: DelayNode; lowpass: BiquadFilterNode; level: GainNode };

  constructor(private createContext: () => AudioContext = () => new AudioContext(),
    private readonly options: WebAudioOptions = {}) {}

  /** One-shots share this limit, including drops. Continuous loops are separate. */
  get maxVoices() { return this.options.maxVoices ?? 12; }

  /** Process a recording once per buffer. Never modify the shared source bank. */
  private recording(kind: string, pcm?: SoundBuffer): SoundBuffer | undefined {
    return pcm && recordedDetail(kind, pcm, this.options.seed ?? 123);
  }

  /** Copy once into the browser's native sample storage. */
  private register(kind: AudioKind | StudyKind | FieldKind | 'lava', pcm: SoundBuffer): void {
    const buffer = this.context!.createBuffer(pcm.channels.length, pcm.channels[0]!.length, pcm.sampleRate);
    pcm.channels.forEach((v, i) => buffer.copyToChannel(v as Float32Array<ArrayBuffer>, i));
    this.buffers.set(kind, buffer);
  }

  /** Start silent to prevent clicks while the first sound frame is being planned. */
  private startLoop(kind: LoopKey, speed: number, directional: boolean): void {
    const buffer = typeof kind === 'number'
      ? this.buffers.get(STREAM_TAKES[kind]!) ?? this.buffers.get('stream')
      : this.buffers.get(kind);
    if (!buffer) return;
    const c = this.context!, source = c.createBufferSource(), gain = c.createGain();
    source.buffer = buffer;
    source.loop = true;
    source.playbackRate.value = speed;
    gain.gain.value = 0;
    source.connect(gain);
    const pan = directional ? c.createStereoPanner() : undefined;
    if (pan) {
      gain.connect(pan);
      pan.connect(this.master!);
    } else gain.connect(this.master!);
    const phase = this.options.field ? loopPhase(this.options.seed ?? 123, String(kind)) : 0;
    source.start(0, phase ? phase * buffer.duration : 0);
    this.beds.set(kind, { source, gain, pan });
  }

  /** Resume suspended contexts without rebuilding the graph. */
  async enable(): Promise<void> {
    for (const kind of ['elephant', 'tiger'] as const) {
      if (this.options.sounds?.[kind]?.enabled && !this.options.recordings?.[kind]) {
        throw new Error(`Missing ${kind} PCM recording; rebuild the audio assets`);
      }
    }
    if (!this.context) {
      const c = this.context = this.createContext();
      const master = this.master = c.createGain(), compressor = this.compressor = c.createDynamicsCompressor();
      master.gain.value = 0;
      compressor.threshold.value = -16;
      compressor.knee.value = 12;
      compressor.ratio.value = 6;
      compressor.attack.value = .008;
      compressor.release.value = .3;
      master.connect(compressor);
      compressor.connect(c.destination);
      const recordings = Object.keys(this.options.recordings ?? {}) as AudioKind[];
      for (const kind of new Set<AudioKind>([...SOUND_KINDS, ...recordings])) {
        const tuning = this.options.sounds?.[kind];
        if (tuning?.enabled === false) continue;
        const pcm = this.recording(kind === 'leaves' ? 'forest' : kind,
          (kind === 'leaves' ? this.options.field?.forest : undefined) ?? this.options.recordings?.[kind]) ??
          synthesize(kind as SoundKind, this.options.sampleRate, this.options.seed, tuning, !!this.options.field);
        this.register(kind, pcm);
      }
      for (const kind of ['bird', 'gull'] as const) {
        if (this.options.sounds?.[kind]?.enabled === false) continue;
        for (const name of CALL_TAKES[kind]) {
          const take = this.options.field?.[name];
          if (take) this.register(name, this.recording(name, take)!);
        }
      }
      for (const kind of BED_KINDS) this.startLoop(kind, this.options.sounds?.[kind]?.speed ?? 1, kind === 'hover');
    }
    await this.context.resume();
  }

  /** Allocate one vent on approach, then reuse it across teleports and quiet visits. */
  private applyLava(frame: SoundFrame, now: number): void {
    const vent = frame.spatial?.lava;
    if (vent?.gain && !this.beds.has('lava')) {
      this.register('lava', lavaSound(this.options.sampleRate ?? 24000, this.options.seed ?? 123));
      this.startLoop('lava', 1, true);
    }
    const loop = this.beds.get('lava');
    if (!loop) return;
    const previous = this.last?.spatial?.lava;
    if (vent?.gain !== previous?.gain) loop.gain.gain.setTargetAtTime(vent?.gain ?? 0, now, .24);
    if (vent && vent.pan !== previous?.pan) loop.pan!.pan.setTargetAtTime(vent.pan, now, .12);
  }

  /** Missing loops share the base mono buffer. Fading voices retain their pan through handoff. */
  private applyCurrent(frame: SoundFrame, now: number): void {
    const water = this.options.sounds?.water;
    if (water?.enabled === false) return;
    if (!this.beds.has(0) && frame.spatial?.streams.some(s => s.gain > 0)) {
      if (!this.buffers.has('stream')) this.register('stream', this.recording('stream', this.options.field?.stream) ??
        synthesizeStudy('stream', this.options.sampleRate, this.options.seed));
      for (let i = 0; i < STREAM_SLOTS; i++) {
        const name = STREAM_TAKES[i]!;
        const take = this.options.field?.[name];
        if (take && !this.buffers.has(name)) this.register(name, this.recording(name, take)!);
        this.startLoop(i, streamRate(i) * (water?.speed ?? 1), true);
      }
    }
    for (let i = 0; i < STREAM_SLOTS; i++) {
      const loop = this.beds.get(i);
      if (!loop) continue;
      const next = frame.spatial?.streams[i], old = this.last?.spatial?.streams[i];
      if (next?.gain !== old?.gain) loop.gain.gain.setTargetAtTime((next?.gain ?? 0) * (water?.gain ?? 1), now, .06);
      if (next?.pan !== old?.pan) loop.pan!.pan.setTargetAtTime(next?.pan ?? 0, now, .06);
    }
  }

  /** Allocate optional PCM only on first use. Crossfade out if a normal frame follows. */
  private applyStudy(frame: SoundFrame, now: number): void {
    const study = frame.study;
    if (study && !this.buffers.has('drip')) {
      for (const kind of [...STUDY_LOOPS, 'drip'] as const) {
        if (kind === 'stream' && frame.spatial) continue;
        const pcm = kind === 'gust' ? undefined : this.options.field?.[kind];
        this.register(kind, this.recording(kind, pcm) ?? synthesizeStudy(kind, this.options.sampleRate, this.options.seed));
        if (kind !== 'drip') this.startLoop(kind, 1, true);
      }
    }
    // A landing in dry weather needs only the flutter, never the rain bank.
    for (const contact of study?.drips ?? []) {
      const { kind } = contact;
      const take = eventTake(contact);
      const pcm = take && this.options.field?.[take];
      if (take && pcm && !this.buffers.has(take)) this.register(take, this.recording(take, pcm)!);
      if (!this.buffers.has(kind)) this.register(kind, synthesizeStudy(kind, this.options.sampleRate, this.options.seed));
    }
    for (const kind of STUDY_LOOPS) {
      const loop = this.beds.get(kind);
      if (!loop) continue;
      const pan = kind === 'stream' ? 'streamPan' : 'gustPan';
      // Follow the passing canopy gust faster than a change of habitat.
      if (study?.[kind] !== this.last?.study?.[kind]) {
        loop.gain.gain.setTargetAtTime(study?.[kind] ?? 0, now, kind === 'gust' ? .08 : .24);
      }
      if (study?.[pan] !== this.last?.study?.[pan]) {
        loop.pan!.pan.setTargetAtTime(study?.[pan] ?? 0, now, .08);
      }
    }
  }

  /** One filtered copy of short, local sounds. Changes of cover and path
   * length move gradually while the dry sound remains locked to its impact. */
  private applyReflection(frame: SoundFrame, now: number): void {
    const target = frame.spatial?.reflection;
    if (!target && !this.reflection) return;
    if (!this.reflection) {
      const context = this.context!;
      const delay = context.createDelay(.1), lowpass = context.createBiquadFilter(), level = context.createGain();
      delay.delayTime.value = target!.delay;
      lowpass.type = 'lowpass';
      lowpass.frequency.value = target!.cutoff;
      lowpass.Q.value = -.5;
      level.gain.value = 0;
      delay.connect(lowpass);
      lowpass.connect(level);
      level.connect(this.master!);
      this.reflection = { delay, lowpass, level };
    }
    const { delay, lowpass, level } = this.reflection;
    const previous = this.last?.spatial?.reflection;
    if (target && previous?.delay !== target.delay) delay.delayTime.setTargetAtTime(target.delay, now, .28);
    if (target && previous?.cutoff !== target.cutoff) lowpass.frequency.setTargetAtTime(target.cutoff, now, .12);
    if (previous?.gain !== target?.gain) level.gain.setTargetAtTime(target?.gain ?? 0, now, .12);
  }

  /** Smooth continuous controls on the audio clock, and drop any excess effects immediately. */
  apply(frame: SoundFrame): void {
    const c = this.context;
    if (!c || !this.master) return;
    const now = c.currentTime;
    if (this.last?.master !== frame.master) {
      this.master.gain.setTargetAtTime(frame.master, now, this.options.masterFade ?? .12);
    }
    for (const kind of BED_KINDS) {
      const loop = this.beds.get(kind);
      if (!loop || this.last?.beds[kind] === frame.beds[kind]) continue;
      const level = frame.beds[kind] * (this.options.sounds?.[kind]?.gain ?? 1);
      loop.gain.gain.setTargetAtTime(level, now, kind === 'hover' ? .12 : this.options.environmentFade ?? .8);
    }
    const hover = this.beds.get('hover');
    if (hover?.pan && this.last?.hoverPan !== frame.hoverPan) {
      hover.pan.pan.setTargetAtTime(frame.hoverPan ?? 0, now, .12);
    }
    if (frame.spatial || this.last?.spatial) this.applyCurrent(frame, now);
    if (frame.study || this.last?.study) this.applyStudy(frame, now);
    this.applyLava(frame, now);
    this.applyReflection(frame, now);
    if (c.state === 'running' && frame.master) {
      const events = frame.study?.drips.length ? [...frame.study.drips, ...frame.events] : frame.events;
      for (const event of events) {
        if (this.voices.size >= this.maxVoices) break;
        const take = eventTake(event);
        const buffer = (take && this.buffers.get(take)) || this.buffers.get(event.kind);
        if (!buffer) continue;
        const tuning = 'material' in event
          ? impactTuning(event.kind, this.options.sounds)
          : this.options.sounds?.[event.kind];
        const source = c.createBufferSource(), gain = c.createGain(), pan = c.createStereoPanner();
        source.buffer = buffer;
        source.playbackRate.value = event.rate * (tuning?.speed ?? 1);
        gain.gain.value = event.gain * (tuning?.gain ?? 1);
        // Automation stays on the audio clock, even between slow display frames.
        if (frame.spatial && buffer.duration > 0 && gain.gain.linearRampToValueAtTime) {
          const shape = articulation(event.kind, event.rate);
          const duration = buffer.duration / source.playbackRate.value;
          const level = gain.gain.value;
          gain.gain.setValueAtTime(level, now);
          gain.gain.linearRampToValueAtTime(level * shape.body, now + duration * shape.peak);
          gain.gain.linearRampToValueAtTime(level * shape.release, now + duration);
        }
        pan.pan.value = event.pan;
        source.connect(gain);
        gain.connect(pan);
        pan.connect(this.master);
        if (frame.spatial?.reflection && this.reflection) pan.connect(this.reflection.delay);
        this.voices.add(source);
        source.onended = () => {
          source.disconnect();
          gain.disconnect();
          pan.disconnect();
          this.voices.delete(source);
        };
        source.start();
      }
    }
    this.last = frame;
  }

  /** Current browser state, live one-shot count and decoded PCM storage. */
  get state() { return this.context?.state ?? 'off'; }
  get voiceCount() { return this.voices.size; }
  get bytes() {
    let bytes = 0;
    for (const b of this.buffers.values()) bytes += b.length * b.numberOfChannels * 4;
    return bytes;
  }

  /** Release all nodes and buffers on page exit, allowing a later page restore. */
  dispose(): void {
    for (const s of this.voices) s.stop();
    for (const b of this.beds.values()) {
      b.source.stop();
      b.source.disconnect();
      b.gain.disconnect();
      b.pan?.disconnect();
    }
    this.voices.clear();
    this.beds.clear();
    this.buffers.clear();
    if (this.reflection) {
      this.reflection.delay.disconnect();
      this.reflection.lowpass.disconnect();
      this.reflection.level.disconnect();
      this.reflection = undefined;
    }
    this.master?.disconnect();
    this.compressor?.disconnect();
    void this.context?.close();
    this.context = undefined;
    this.last = undefined;
  }
}
