import { save } from './save';

/** Synthesised engine, siren and effect sounds (no audio files to download). */
let AC: AudioContext | null = null;
interface Engine { o1: OscillatorNode; o2: OscillatorNode; o3: OscillatorNode; f: BiquadFilterNode; g: GainNode; ns: AudioBufferSourceNode; ng: GainNode }
let eng: Engine | null = null, siren: { o: OscillatorNode } | null = null;

export function audio(): AudioContext | null {
  if (!save.sound) return null;
  if (!AC) {
    try { AC = new AudioContext(); } catch { return null; }
  }
  if (AC.state === 'suspended') void AC.resume();
  return AC;
}

export function startEngine(): void {
  const a = audio();
  if (!a || eng) return;
  const o1 = a.createOscillator(), o2 = a.createOscillator(), o3 = a.createOscillator(), f = a.createBiquadFilter(), g = a.createGain();
  o1.type = 'sawtooth'; o2.type = 'square'; o3.type = 'sawtooth'; f.type = 'lowpass'; f.frequency.value = 700; g.gain.value = 0;
  [o1, o2, o3].forEach((o) => { o.connect(f); o.start(); });
  f.connect(g); g.connect(a.destination);
  const b = a.createBuffer(1, a.sampleRate, a.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const ns = a.createBufferSource(); ns.buffer = b; ns.loop = true;
  const nf = a.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 1800; nf.Q.value = 1.2;
  const ng = a.createGain(); ng.gain.value = 0;
  ns.connect(nf); nf.connect(ng); ng.connect(a.destination); ns.start();
  eng = { o1, o2, o3, f, g, ns, ng };
}

export function stopEngine(): void {
  if (eng && AC) {
    const e = eng, t = AC.currentTime;
    e.g.gain.setTargetAtTime(0, t, 0.05); e.ng.gain.setTargetAtTime(0, t, 0.05);
    setTimeout(() => { try { e.o1.stop(); e.o2.stop(); e.o3.stop(); e.ns.stop(); } catch { /* already stopped */ } }, 300);
    eng = null;
  }
  if (siren) { try { siren.o.stop(); } catch { /* already stopped */ } siren = null; }
}

export function engineSound(speed: number, boost: boolean, drift: boolean): void {
  if (!eng || !AC) return;
  const t = AC.currentTime, rpm = (speed % 14) / 14, f = 60 + rpm * 90 + speed * 1.8 + (boost ? 30 : 0);
  eng.o1.frequency.setTargetAtTime(f, t, 0.04); eng.o2.frequency.setTargetAtTime(f * 0.5, t, 0.04); eng.o3.frequency.setTargetAtTime(f * 1.01, t, 0.04);
  eng.f.frequency.setTargetAtTime(600 + speed * 30, t, 0.08); eng.g.gain.setTargetAtTime(0.03 + speed * 0.0007, t, 0.1);
  eng.ng.gain.setTargetAtTime(drift ? 0.05 : 0, t, 0.05);
}

export function startSiren(): void {
  const a = audio();
  if (!a || siren) return;
  const o = a.createOscillator(), g = a.createGain();
  o.type = 'triangle'; g.gain.value = 0.02; o.connect(g); g.connect(a.destination); o.start();
  siren = { o };
}
export function sirenTick(t: number): void {
  if (siren && AC) siren.o.frequency.setTargetAtTime(Math.floor(t / 0.45) % 2 ? 720 : 960, AC.currentTime, 0.02);
}

export function noise(dur: number, vol: number, freq: number): void {
  const a = audio();
  if (!a) return;
  const b = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  f.type = 'bandpass'; f.frequency.value = freq; s.buffer = b; g.gain.value = vol;
  s.connect(f); f.connect(g); g.connect(a.destination); s.start();
}

export function blip(f1: number, f2: number, dur: number, vol: number): void {
  const a = audio();
  if (!a) return;
  const o = a.createOscillator(), g = a.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(f1, a.currentTime); o.frequency.exponentialRampToValueAtTime(f2, a.currentTime + dur);
  g.gain.setValueAtTime(vol, a.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
  o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + dur + 0.05);
}
