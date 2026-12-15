/** Rebuild the optional M2 field recordings from the retained CC0 MP3s, offline.
 * Run from the repository root with FFmpeg 9.0 on PATH or set FFMPEG to the binary.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const sourceDir = 'assets/source/audio/forest/';
const outputDir = 'public/assets/audio/forest/';
const manifest = sourceDir + 'provenance.json';
const data = JSON.parse(readFileSync(manifest, 'utf8'));
const rate = 24000;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

/** Decode from the beginning to keep the MP3 reservoir intact even for short cuts. */
function excerpt(clip) {
  const path = sourceDir + clip.source;
  if (digest(readFileSync(path)) !== clip.sourceSha256) throw Error('Source changed: ' + path);
  const pcm = execFileSync(process.env.FFMPEG || 'ffmpeg', [
    '-v', 'error', '-cpuflags', '0', '-i', path, '-ss', String(clip.start),
    '-t', String(clip.duration + clip.overlap), '-af', clip.filter, '-ar', String(rate),
    '-ac', String(clip.channels), '-f', 'f32le', 'pipe:1',
  ], { maxBuffer: 4 * 1024 * 1024 });
  const count = Math.round((clip.duration + clip.overlap) * rate) * clip.channels;
  if (pcm.length !== count * 4) throw Error('Incomplete excerpt: ' + clip.output);
  return Float32Array.from({ length: count }, (_, i) => pcm.readFloatLE(i * 4));
}

/** Start loops in the tail and crossfade into their heads at equal power.
 * At wrap, the first output sample naturally follows the last sample.
 */
function shape(samples, { duration, channels, overlap }) {
  const length = Math.round(duration * rate);
  const fade = Math.round((overlap || .012) * rate);
  for (let frame = 0; frame < fade; frame++) {
    const phase = frame / (fade - 1) * Math.PI / 2;
    for (let channel = 0; channel < channels; channel++) {
      const i = frame * channels + channel;
      samples[i] *= Math.sin(phase);
      if (overlap) samples[i] += samples[length * channels + i] * Math.cos(phase);
      else samples[(length - frame - 1) * channels + channel] *= Math.sin(phase);
    }
  }
  return samples.subarray(0, length * channels);
}

/** Match the existing synthetic bank while leaving headroom for transients. */
function encode(samples, { channels, rms, output }) {
  let peak = 0, energy = 0;
  for (const sample of samples) {
    peak = Math.max(peak, Math.abs(sample));
    energy += sample * sample;
  }
  const measured = Math.sqrt(energy / samples.length);
  if (!(measured > 0)) throw Error('Invalid audio: ' + output);
  const gain = Math.min(rms / measured, .74 / peak);
  console.log(output, 'RMS', (gain * measured).toFixed(4), 'peak', (gain * peak).toFixed(4));

  const bytes = samples.length * 2;
  const wav = Buffer.alloc(44 + bytes);
  wav.write('RIFF');
  wav.writeUInt32LE(36 + bytes, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(channels, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * channels * 2, 28);
  wav.writeUInt16LE(channels * 2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(bytes, 40);
  samples.forEach((sample, i) => wav.writeInt16LE(Math.round(32767 * gain * sample), 44 + 2 * i));
  return wav;
}

mkdirSync(outputDir, { recursive: true });
for (const clip of data.files) {
  const wav = encode(shape(excerpt(clip), clip), clip);
  writeFileSync(outputDir + clip.output, wav);
  clip.outputSha256 = digest(wav);
}
writeFileSync(manifest, JSON.stringify(data, null, 2) + '\n');
const credits = ['Infinite Jungle field recording excerpts, filtered and faded for playback.',
  'All sources dedicated to the public domain under CC0 1.0.', data.licenseUrl];
for (const [name, { title, author, page }] of Object.entries(data.sources)) {
  const names = data.files.filter(f => f.source === name).map(f => f.output);
  credits.push('', names.join(', '), title + ' by ' + author, page);
}
writeFileSync(outputDir + 'ATTRIBUTION.txt', credits.join('\n') + '\n');
