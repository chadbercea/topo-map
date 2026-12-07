import { CUES, type CueId } from './cues';
import { createMixer, playCue } from './index';
import { createMusic, BAR } from './music';

// An offline render of the track and its cues (ILI-2398), for checking levels without ears and
// for a clip to listen to: four bars idle, four active, four in combat, two back down, with a few
// cues on top; or every cue in turn. ?debug puts it on window.
export async function renderDemo(what: 'track' | 'cues' = 'track') {
  const ids = Object.keys(CUES) as CueId[];
  const seconds = what === 'track' ? BAR * 16 : ids.length * 2.6 + 0.5;
  const rate = 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  const mixer = createMixer(ctx);
  const marks: { t: number; label: string }[] = [];
  if (what === 'track') {
    const music = createMusic(ctx, mixer.music, 0);
    music.setLevel('active', BAR * 4);
    music.setLevel('combat', BAR * 8);
    music.setLevel('idle', BAR * 12);
    music.advance(seconds);
    marks.push({ t: 0, label: 'idle' }, { t: BAR * 4, label: 'active' }, { t: BAR * 8, label: 'combat' }, { t: BAR * 12, label: 'idle' });
    const on: [number, CueId][] = [[BAR * 1.5, 'map.select'], [BAR * 2, 'orion.slew'], [BAR * 3, 'orion.lock'], [BAR * 4, 'orion.contact'], [BAR * 4.5, 'alert.raise'], [BAR * 6, 'alpha.call'], [BAR * 7, 'strike.order'], [BAR * 8, 'team.contact'], [BAR * 9.5, 'strike.hit'], [BAR * 10.5, 'team.hit'], [BAR * 12, 'team.clear'], [BAR * 13, 'strike.done']];
    for (const [t, id] of on) playCue(mixer, id, t);
  } else
    ids.forEach((id, i) => {
      playCue(mixer, id, 0.25 + i * 2.6);
      marks.push({ t: 0.25 + i * 2.6, label: id });
    });
  const buf = await ctx.startRendering();
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);
  // Peak and loudness per stretch between marks.
  const stats = marks.map((m, i) => {
    const a = Math.floor(m.t * rate);
    const b = Math.floor((marks[i + 1]?.t ?? seconds) * rate);
    let peak = 0;
    let sum = 0;
    for (let k = a; k < b; k++) {
      const v = Math.abs(l[k]);
      if (v > peak) peak = v;
      sum += l[k] * l[k];
    }
    return { label: m.label, peak: +peak.toFixed(3), rms: +Math.sqrt(sum / Math.max(1, b - a)).toFixed(4) };
  });
  // 16-bit stereo WAV, as base64.
  const pcm = new Int16Array(l.length * 2);
  for (let i = 0; i < l.length; i++) {
    pcm[i * 2] = Math.max(-1, Math.min(1, l[i])) * 32767;
    pcm[i * 2 + 1] = Math.max(-1, Math.min(1, r[i])) * 32767;
  }
  const head = new DataView(new ArrayBuffer(44));
  const str = (o: number, s: string) => [...s].forEach((ch, i) => head.setUint8(o + i, ch.charCodeAt(0)));
  str(0, 'RIFF'); head.setUint32(4, 36 + pcm.byteLength, true); str(8, 'WAVEfmt '); head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 2, true);
  head.setUint32(24, rate, true); head.setUint32(28, rate * 4, true); head.setUint16(32, 4, true); head.setUint16(34, 16, true); str(36, 'data'); head.setUint32(40, pcm.byteLength, true);
  const bytes = new Uint8Array(44 + pcm.byteLength);
  bytes.set(new Uint8Array(head.buffer), 0);
  bytes.set(new Uint8Array(pcm.buffer), 44);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { seconds, stats, wav: btoa(bin) };
}
