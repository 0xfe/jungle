# Soundscapes and the reusable audio library

Sound is **on by default after Play on every platform**, with master **60%**, environment **5%** and wildlife **80%**. The top-right speaker button remains visible when Enter/Return hides the main menu. Settings contains the same mute control and the three volume sliders. The default mix combines field recordings and synthesis. Nearby birds take turns. Dusk brings up insects and lengthens the rests between calls.

`CONFIG.audio.enabled` and `mobileEnabled` default to true. Ordinary visits preview the moving camera silently. No audio context starts until Play. Play enables audio within its click gesture. The top-right speaker button can mute it afterward.

[Surface detail](../src/audio/detail.ts) adds seeded leaf rubs, small resonant water impacts and air noise to shared samples. Recorded calls follow their original amplitude envelope. Each one-shot has a rate-dependent accent and release. The offline preview applies the same gain changes. The wildlife and contact voice limits are unchanged.

A vent in listening range adds one shared 6.8-second mono loop with low turbulence and scattered crackles. The environment slider and `CONFIG.audio.spatial.lavaGain` set its level. Quiet visits suppress the loop except at an invited volcano. Turning the camera rotates it with the other point sources.

The application retries audio on later clicks/keypresses if the browser suspends it. A muted preference is never reversed by a gesture. The graph is silent while suspended, paused or hidden, avoiding a queue of calls that would burst out on resume. Browsers may require the first interaction before producing sound; see [autoplay behavior](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay). The graph is released on page exit and can restart after a back/forward-cache return. Nothing is fetched from a sound service.

## Listen to the mix

Run `npm run dev` and open [the fixed bend](http://localhost:5174/?study=stream&seed=2718&x=-99.73&y=81.34). Append a mix parameter to the URL for comparison. The ordinary moving camera also gets the spatial mix. Only the study adds the synchronized leaf drip and gust.

| Parameter | Playback |
| --- | --- |
| `&mix=original` | Original overlapping callers and synthetic environment |
| `&mix=m1` | The [first study](STREAM-STUDY.md) with a single stream voice and shared rest |
| `&mix=spacing` | Coordinated calls over the original beds with the synthetic bird bank |
| `&mix=synthesis` | Spatial mix with procedural alternatives for all six optional takes |
| Omit the parameter | Spatial mix with available field recordings |

```sh
npm run test:focus -- audio
npm run test:watch -- audio
npm run audio:study
npm run audio:study -- --bend
npm run audio:study -- --review
```

`audio:study` writes 24 kHz stereo WAVs and JSON logs under `artifacts/listening/`. The default compares four real cameras, M1, the synthetic fallback and a 40-second walk. `--bend` skips the other cameras. `--review` renders a ten-minute stay. These runs skip the atlas. See [M2 listening results](LISTENING.md) for levels, timings, limitations and the review procedure.

## Layers and reuse

| Module | Responsibility |
| --- | --- |
| `src/audio/synthesis.ts` | Pure deterministic stereo PCM synthesis, independent of DOM/Web Audio |
| `src/audio/mixer.ts` | `SoundScene`, `SoundEmitter`, `SoundFrame`, `AudioSink`, bounded `Soundscape` planner and in-memory sink |
| `src/audio/flock.ts` | Group pauses, answers, recorded phrase choices and bounded caller history |
| `src/audio/spatial.ts` | Stable water voices, crossfades and weather balance |
| `src/audio/field.ts` | Optional PCM validation and loop phases |
| `src/audio/web-audio.ts` | Lazy browser adapter: shared buffers, gain automation, stereo panning, compressor, bounded voices and disposal |
| `src/jungle/sound.ts` | Application adapter: weather/canopy/water near the camera and agent stride phases become a generic sound scene |

The audio library imports no jungle code. The isometric renderer imports no audio code. A listener in world coordinates and isometric x−y panning connect the two at the application boundary. A different scene can feed the same planner or send its own `SoundFrame` to an `AudioSink`.

```ts
import { Soundscape, MemoryAudioSink } from '../src/audio';
const planner = new Soundscape();
const output = new MemoryAudioSink();
output.apply(planner.update({x:0, y:0, canopy:1, water:.2, rain:0,
  night:0, emitters:[]}, .1));
// Inspect output.frame in Node; swap the sink for WebAudioSink in a browser.
```

Call `WebAudioSink.enable()` to start or resume; callers that attempt autoplay must also retry from a user gesture when blocked. Its constructor accepts an optional context factory for headless adapter tests. `apply()` uses the audio clock and exponential gain targets: weather/habitat layers ease over .8 seconds, master mute/pause over .12 seconds. Enabling does not create a context or loop per animal. Calls happen at 10 Hz; native audio nodes render continuously between updates.

The jungle adapter passes a `spatial` sample to enable group timing. Supply the spatial settings from `CONFIG.audio` to mix river segments. Plain scenes without this sample keep the original independent caller behavior.

- The planner considers the nearest 32 emitters within five tiles. It retains up to 64 cooldowns for at most 16 seconds. One lead may get a quieter reply. Leaving the area or muting cancels pending replies. Pauses survive emitter churn.
- Two nearby river segments play separate mono excerpts. A third voice fades out during a handoff. The three loops last 9.71, 8.51 and 7.93 seconds before rate changes, with independent starting phases. A diffuse water bed remains around ponds. Intervening tree positions soften calls, footfalls and current. This approximates shelter from the listener's sightline.
- The wildlife slider controls calls, steps and flight. Environment controls water, wind, insects, rain and nearby sanctuary music. Spatial levels use a curved slider response anchored at 5%. The master reserves 25% headroom. The shared voice budget admits four starts per update and twelve simultaneous effects. Continuous beds are separate.

## Field recordings

Five CC0 sources supply thirteen excerpts. They form a composite environment.

| Source | Use |
| --- | --- |
| Borneo rainforest | Stereo canopy ambience |
| Scottish stream | Three non-overlapping stretches of the same current |
| Water drops | Three individual drops for heavy water impacts. The source does not specify a leaf. |
| Wild toucan, Venezuela | Three phrases for the shared `bird` voice, including distant canopy replies |
| [Herring gull by Canardo55](https://freesound.org/people/Canardo55/sounds/538016/) | Three phrases from a tame gull answering its mate in the Netherlands |

The planner remembers the previous take separately for gulls, generic birds and heavy drops. Each next choice excludes that take. The browser and offline preview use the same event selection. Missing gull and bird takes use their synthesized voices. Extra drops and currents fall back to the base recording, then synthesis.

- [Sources, authors, exact excerpts, filters and SHA-256 hashes](../assets/source/audio/forest/provenance.json) accompany the retained Freesound HQ MP3 downloads.
- [Shipped credits](../public/assets/audio/forest/ATTRIBUTION.txt) travel with the site. Reproduce the WAVs offline with `FFMPEG=/path/to/ffmpeg node scripts/prepare-forest-audio.mjs` using FFmpeg 9.0. Review the manifest diff after conversion.
- The build fingerprints local files and verifies retained and derived hashes. Browser requests run alongside atlas loading with a shared 3.5-second timeout. The field bank totals 2,798,012 bytes of WAV files and 5,594,880 bytes of decoded float PCM, excluding native browser copies.
- The [shore comparison](https://github.com/0xfe/jungle/issues/11) uses the same planned events for both mixes. Seed 42 at (−7.32, 2.32) gives four shoreline calls in 90 seconds. The 25-second stream study uses seed 2718 at (−99.73, 81.34). The offline preview bank totals 14,584,168 bytes with all enabled voices. The stereo peaks before compression are 0.0234 and 0.0471 at default levels.

## Original sound generation

The procedural bank remains available for comparison and fallback. It also supplies the weather and many animal effects.

- Leaves: band-limited seeded noise with slow independent gust modulation.
- Water: a low filtered wash with a faint high-frequency component.
- Rain: filtered broadband noise; a separate layer so it can blend over leaves/water.
- Insects use two groups with drifting pulse rates per ear at dusk. The original reference keeps its regular pulse.
- Steps: brief filtered noise with soft attack and exponential decay.
- Birds: swept whistles, rapid trills, optional lower warbles (disabled by default), noisy chatter and gull-like calls, plus damped wooden taps with changing rhythm for woodpecker-like drumming. Nearby species select a suitable voice; all callers vary playback rate from 0.80–1.24. These are stylized synthesized calls, not species-identification recordings.

Beds synthesize eleven seconds with a half-second overlap, producing 10.5-second shared loops. Loop buffers use an equal-power overlap across their join. One-shots begin/end at zero, and the signal has headroom before mixing. A limiter-like compressor controls overlapping transients; it is not a promise about arbitrary external audio clips or device volume. Each species does not yet have its own recorded call, and there is no convolution reverb, physical acoustic occlusion or underwater listener model.

```sh
npm run audio:preview  # thirteen synthetic WAVs + elephant.wav + a 30-second forest-chorus.wav mix → artifacts/audio/
npm run test:focus -- audio
```

The legacy `audio:preview` command exports isolated voices and a constructed chorus for diagnosis. The seeded `audio:study` command uses real streamed worlds. Both approximate panning and omit the browser compressor.

See [configuration](CONFIGURATION.md) and [the central defaults](../src/config.ts) for per-voice controls. The low warble remains disabled.

## Regional spacing

[Habitat fields](REGIONAL-VARIETY.md) lengthen group rests under cover and allow occasional dense choruses and louder insects on open wetlands. On the shore, a single synthesized gull voice shared by several nearby birds used to repeat in quick succession. A 22–44 second shared rest in the spatial planner lets other birds fill that space or the water play alone. This clock survives changes to the nearest caller list. See [the long travel review](JOURNEY.md).

## Recorded elephant trumpet

Nearby elephant agents occasionally emit the [CC0 “Elephant voice - trumpeting” recording by தகவலுழவன்](https://commons.wikimedia.org/wiki/File:Elephant_voice_-_trumpeting.ogg), dated 1 February 2011. Source OGG, exact source revision, license links, conversion command and source/derived SHA-256 hashes live in [`assets/source/audio/provenance.json`](../assets/source/audio/provenance.json). The unmodified OGG is retained alongside it. The shipped mono 24 kHz PCM16 WAV has short endpoint fades and half source amplitude; attribution travels with `dist/assets/`. The build verifies both hashes. The later CC0 tiger recording is documented in [megafauna](MEGAFAUNA.md).

`decodePcmWav()` is a small DOM-free decoder for retained PCM16 files. The application injects the decoded recording into `WebAudioSink`; the reusable audio library does not fetch jungle assets. Missing required elephant or tiger recordings fail visibly at startup. `npm run audio:preview` uses the same WAV, tuning and planner as the browser.

The spatial mix shares the current trumpet rest across the herd. New arrivals cannot immediately replay the same recording. Each nearby elephant owns an audio-only ID-seeded caller with an 18–42-second minimum-base spacing (lengthened by rain/dusk), slight rate variation and distance attenuation. Calls belong to the wildlife slider and share the existing voice/history caps. There is no distant elephant chorus, and snakes make no footstep sounds. Muting, pausing, hiding or suspending the audio context does not queue calls for later playback.

`CONFIG.audio.sounds.elephant` controls enabled/gain/speed/intervalScale. Its duration/pitch/rhythm/texture fields document the source and do not resynthesize or time-stretch a recording; edit/reconvert the retained recording to change those characteristics. Original synthetic voices continue honoring their synthesis controls.

Current sound, input, bears/zebras, giraffe proportions, elephant sampling, shared landscape accents and schema 16/13 are documented in [wildlife refinements](WILDLIFE-REFINEMENTS.md).

## Space visitors

Flight-only `hover` is a short shared stereo loop with gentle beating harmonics and a faint high whistle, panned toward nearby spacecraft and ramped over 0.12 seconds. It is mixed by the wildlife slider rather than the quiet environmental bed slider. Multiple nearby ships feed the same bounded propulsion layer. `alien` supplies short formant-like syllables only during crew exploration; individual audio-only callers vary pitch and phrase spacing, with species-specific rates. Both respect per-sound tuning, distance, mute, pause and the existing caller/effect budgets. They never consume behavior RNG. See [spacecraft](SPACECRAFT.md#flight-effects-and-voices) and audition `hover.wav` / `alien.wav` from `npm run audio:preview`.

## Zen sanctuaries

See [zen sanctuaries and the hidden artifact editor](ZEN.md) for original tree provenance, baked directional inhabitants, localized music, H/five-tap controls, bounded ownership and validation. Current world/agent schemas are **25/20**.

Tigers (75), hippos (76), bison (77), registered monk stair transitions and the retained CC0 tiger recording are documented in [megafauna](MEGAFAUNA.md). Current world/agent schemas are **26/21**.
