import type { WeaponId } from '../shared/types';

class TacticalAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private whiteNoise: AudioBuffer | null = null;
  private pinkNoise: AudioBuffer | null = null;
  private roomImpulse: AudioBuffer | null = null;
  private sniperImpulse: AudioBuffer | null = null;
  private saturationCurve: Float32Array | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      // Master bus with soft dynamics compressor for punchy, non-clipping gunshots
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 12;
      comp.ratio.value = 6;
      comp.attack.value = 0.002;
      comp.release.value = 0.14;

      const master = ctx.createGain();
      master.gain.value = 0.92;

      comp.connect(master);
      master.connect(ctx.destination);
      this.compressor = comp;
      this.masterGain = master;

      this.buildBuffers(ctx);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private buildBuffers(ctx: AudioContext): void {
    const sr = ctx.sampleRate;

    // White noise buffer (1.2s)
    const wLen = Math.floor(sr * 1.2);
    const wBuf = ctx.createBuffer(1, wLen, sr);
    const wData = wBuf.getChannelData(0);
    for (let i = 0; i < wLen; i++) {
      wData[i] = Math.random() * 2 - 1;
    }
    this.whiteNoise = wBuf;

    // Pink-ish weighted noise buffer for heavier body boom
    const pBuf = ctx.createBuffer(1, wLen, sr);
    const pData = pBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < wLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      pData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.16;
      b6 = white * 0.115926;
    }
    this.pinkNoise = pBuf;

    // Room/courtyard echo impulse (0.55s)
    this.roomImpulse = this.createImpulse(ctx, 0.55, 3.8);
    // Heavy canyon/hall sniper echo impulse (1.65s)
    this.sniperImpulse = this.createImpulse(ctx, 1.65, 2.35);

    // Subtle analog tape/transient saturation curve
    const samples = 512;
    const curve = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * 2.4);
    }
    this.saturationCurve = curve;
  }

  private createImpulse(ctx: AudioContext, durationSec: number, decayPower: number): AudioBuffer {
    const sr = ctx.sampleRate;
    const length = Math.floor(sr * durationSec);
    const buf = ctx.createBuffer(2, length, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const env = Math.pow(1 - i / length, decayPower);
        data[i] = (Math.random() * 2 - 1) * env;
      }
    }
    return buf;
  }

  private connectWithReverb(
    ctx: AudioContext,
    source: AudioNode,
    dryLevel: number,
    wetLevel: number,
    impulse: AudioBuffer | null,
  ): void {
    const target = this.compressor ?? ctx.destination;
    const dry = ctx.createGain();
    dry.gain.value = dryLevel;
    source.connect(dry);
    dry.connect(target);

    if (wetLevel > 0 && impulse) {
      const conv = ctx.createConvolver();
      conv.buffer = impulse;
      const wet = ctx.createGain();
      wet.gain.value = wetLevel;
      const wetFilter = ctx.createBiquadFilter();
      wetFilter.type = 'lowpass';
      wetFilter.frequency.value = 1800;
      source.connect(conv);
      conv.connect(wetFilter);
      wetFilter.connect(wet);
      wet.connect(target);
    }
  }

  private playShellClink(ctx: AudioContext, delaySec: number, vol: number): void {
    const now = ctx.currentTime + delaySec;
    const jitter = 0.94 + Math.random() * 0.14;
    // Two quick high metallic bounces
    [0, 0.085 + Math.random() * 0.03].forEach((bounce, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const bp = ctx.createBiquadFilter();
      osc.type = 'triangle';
      const base = (idx === 0 ? 4100 : 4550) * jitter;
      osc.frequency.setValueAtTime(base, now + bounce);
      osc.frequency.exponentialRampToValueAtTime(base * 0.88, now + bounce + 0.03);
      bp.type = 'bandpass';
      bp.frequency.value = base;
      bp.Q.value = 6;
      const peak = (idx === 0 ? 0.045 : 0.025) * vol;
      gain.gain.setValueAtTime(peak, now + bounce);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + bounce + 0.042);
      osc.connect(bp);
      bp.connect(gain);
      gain.connect(this.compressor ?? ctx.destination);
      osc.start(now + bounce);
      osc.stop(now + bounce + 0.05);
    });
  }

  private playBoltCycle(ctx: AudioContext, delaySec: number, vol: number): void {
    if (!this.whiteNoise) return;
    const now = ctx.currentTime + delaySec;
    const steps: Array<{ t: number; f: number; d: number; g: number }> = [
      { t: 0, f: 1850, d: 0.045, g: 0.24 }, // lift bolt handle
      { t: 0.11, f: 1350, d: 0.075, g: 0.22 }, // pull back & eject
      { t: 0.29, f: 1500, d: 0.06, g: 0.26 }, // push forward chamber round
      { t: 0.37, f: 2200, d: 0.04, g: 0.2 }, // lock down
    ];
    for (const s of steps) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.whiteNoise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = s.f;
      bp.Q.value = 2.6;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(s.g * vol, now + s.t);
      gain.gain.exponentialRampToValueAtTime(0.001, now + s.t + s.d);
      noise.connect(bp);
      bp.connect(gain);
      gain.connect(this.compressor ?? ctx.destination);
      noise.start(now + s.t);
      noise.stop(now + s.t + s.d + 0.01);
    }
  }

  public unlock(): void {
    this.ensureContext();
  }

  public playGunshot(weaponId: WeaponId, volumeScale = 1): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.whiteNoise || !this.pinkNoise) return;
    const now = ctx.currentTime;
    const vol = Math.max(0.05, Math.min(1, volumeScale));
    const jitter = 0.95 + Math.random() * 0.1;

    // 1. Saturated supersonic crack / muzzle snap
    const crack = ctx.createBufferSource();
    crack.buffer = this.whiteNoise;
    crack.playbackRate.value = jitter;

    const crackFilter = ctx.createBiquadFilter();
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.saturationCurve as unknown as Float32Array<ArrayBuffer>;
    const crackGain = ctx.createGain();

    // 2. Heavy powder blast body (pink noise)
    const body = ctx.createBufferSource();
    body.buffer = this.pinkNoise;
    body.playbackRate.value = jitter * 0.98;
    const bodyFilter = ctx.createBiquadFilter();
    const bodyGain = ctx.createGain();

    // 3. Chest-thumping sub punch
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();

    if (weaponId === 'awm') {
      // .338 Lapua Magnum Thunder + Canyon Reverb + Bolt Action Cycle
      crackFilter.type = 'highpass';
      crackFilter.frequency.setValueAtTime(900, now);
      crackGain.gain.setValueAtTime(0.95 * vol, now);
      crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

      bodyFilter.type = 'lowpass';
      bodyFilter.frequency.setValueAtTime(1450 * jitter, now);
      bodyFilter.frequency.exponentialRampToValueAtTime(130, now + 0.62);
      bodyGain.gain.setValueAtTime(1.1 * vol, now);
      bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);

      sub.type = 'sine';
      sub.frequency.setValueAtTime(135 * jitter, now);
      sub.frequency.exponentialRampToValueAtTime(24, now + 0.34);
      subGain.gain.setValueAtTime(0.82 * vol, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

      crack.connect(crackFilter);
      crackFilter.connect(shaper);
      shaper.connect(crackGain);
      this.connectWithReverb(ctx, crackGain, 0.9, 0.65, this.sniperImpulse);

      body.connect(bodyFilter);
      bodyFilter.connect(bodyGain);
      this.connectWithReverb(ctx, bodyGain, 0.95, 0.72, this.sniperImpulse);

      sub.connect(subGain);
      subGain.connect(this.compressor ?? ctx.destination);

      crack.start(now);
      crack.stop(now + 0.3);
      body.start(now);
      body.stop(now + 0.76);
      sub.start(now);
      sub.stop(now + 0.45);

      if (vol > 0.5) {
        this.playBoltCycle(ctx, 0.38, vol * 0.85);
        this.playShellClink(ctx, 0.56, vol * 0.9);
      }
    } else if (weaponId === 'akm') {
      // 7.62x39mm brutal metallic bark
      crackFilter.type = 'bandpass';
      crackFilter.frequency.setValueAtTime(1650 * jitter, now);
      crackFilter.Q.value = 0.55;
      crackGain.gain.setValueAtTime(0.78 * vol, now);
      crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

      bodyFilter.type = 'lowpass';
      bodyFilter.frequency.setValueAtTime(1100 * jitter, now);
      bodyFilter.frequency.exponentialRampToValueAtTime(180, now + 0.22);
      bodyGain.gain.setValueAtTime(0.92 * vol, now);
      bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

      sub.type = 'triangle';
      sub.frequency.setValueAtTime(155 * jitter, now);
      sub.frequency.exponentialRampToValueAtTime(36, now + 0.12);
      subGain.gain.setValueAtTime(0.62 * vol, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

      crack.connect(crackFilter);
      crackFilter.connect(shaper);
      shaper.connect(crackGain);
      this.connectWithReverb(ctx, crackGain, 0.9, 0.32, this.roomImpulse);

      body.connect(bodyFilter);
      bodyFilter.connect(bodyGain);
      this.connectWithReverb(ctx, bodyGain, 0.95, 0.36, this.roomImpulse);

      sub.connect(subGain);
      subGain.connect(this.compressor ?? ctx.destination);

      crack.start(now);
      crack.stop(now + 0.18);
      body.start(now);
      body.stop(now + 0.28);
      sub.start(now);
      sub.stop(now + 0.16);

      if (vol > 0.5) this.playShellClink(ctx, 0.3 + Math.random() * 0.08, vol * 0.7);
    } else if (weaponId === 'ump45') {
      // .45 ACP punchy rapid SMG
      crackFilter.type = 'bandpass';
      crackFilter.frequency.setValueAtTime(2150 * jitter, now);
      crackFilter.Q.value = 0.95;
      crackGain.gain.setValueAtTime(0.55 * vol, now);
      crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

      bodyFilter.type = 'bandpass';
      bodyFilter.frequency.setValueAtTime(580 * jitter, now);
      bodyFilter.Q.value = 0.7;
      bodyGain.gain.setValueAtTime(0.65 * vol, now);
      bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

      sub.type = 'sine';
      sub.frequency.setValueAtTime(195 * jitter, now);
      sub.frequency.exponentialRampToValueAtTime(52, now + 0.07);
      subGain.gain.setValueAtTime(0.38 * vol, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

      crack.connect(crackFilter);
      crackFilter.connect(shaper);
      shaper.connect(crackGain);
      this.connectWithReverb(ctx, crackGain, 0.9, 0.22, this.roomImpulse);

      body.connect(bodyFilter);
      bodyFilter.connect(bodyGain);
      this.connectWithReverb(ctx, bodyGain, 0.9, 0.22, this.roomImpulse);

      sub.connect(subGain);
      subGain.connect(this.compressor ?? ctx.destination);

      crack.start(now);
      crack.stop(now + 0.1);
      body.start(now);
      body.stop(now + 0.13);
      sub.start(now);
      sub.stop(now + 0.1);

      if (vol > 0.5) this.playShellClink(ctx, 0.26 + Math.random() * 0.07, vol * 0.5);
    } else {
      // M416 5.56mm NATO crisp sharp tactical rifle
      crackFilter.type = 'highpass';
      crackFilter.frequency.setValueAtTime(1450 * jitter, now);
      crackGain.gain.setValueAtTime(0.72 * vol, now);
      crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.105);

      bodyFilter.type = 'bandpass';
      bodyFilter.frequency.setValueAtTime(860 * jitter, now);
      bodyFilter.Q.value = 0.6;
      bodyGain.gain.setValueAtTime(0.82 * vol, now);
      bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.165);

      sub.type = 'sine';
      sub.frequency.setValueAtTime(175 * jitter, now);
      sub.frequency.exponentialRampToValueAtTime(42, now + 0.09);
      subGain.gain.setValueAtTime(0.46 * vol, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

      crack.connect(crackFilter);
      crackFilter.connect(shaper);
      shaper.connect(crackGain);
      this.connectWithReverb(ctx, crackGain, 0.9, 0.28, this.roomImpulse);

      body.connect(bodyFilter);
      bodyFilter.connect(bodyGain);
      this.connectWithReverb(ctx, bodyGain, 0.92, 0.3, this.roomImpulse);

      sub.connect(subGain);
      subGain.connect(this.compressor ?? ctx.destination);

      crack.start(now);
      crack.stop(now + 0.14);
      body.start(now);
      body.stop(now + 0.19);
      sub.start(now);
      sub.stop(now + 0.13);

      if (vol > 0.5) this.playShellClink(ctx, 0.28 + Math.random() * 0.08, vol * 0.65);
    }
  }

  public playHitMarker(headshot: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = headshot ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(headshot ? 1680 : 980, now);
    osc.frequency.exponentialRampToValueAtTime(headshot ? 2350 : 480, now + (headshot ? 0.09 : 0.055));
    gain.gain.setValueAtTime(headshot ? 0.24 : 0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (headshot ? 0.14 : 0.065));
    osc.connect(gain);
    gain.connect(this.compressor ?? ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);

    if (headshot) {
      // Crisp helmet crunch noise
      if (this.whiteNoise) {
        const n = ctx.createBufferSource();
        n.buffer = this.whiteNoise;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 3200;
        bp.Q.value = 2.0;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.22, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
        n.connect(bp);
        bp.connect(ng);
        ng.connect(this.compressor ?? ctx.destination);
        n.start(now);
        n.stop(now + 0.07);
      }
    }
  }

  public playReload(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.whiteNoise) return;
    const now = ctx.currentTime;
    // 4-step realistic magazine reload foley: release -> pull -> slam in -> rack bolt
    const seq = [
      { t: 0.0, f: 2100, d: 0.04, g: 0.14 },
      { t: 0.14, f: 950, d: 0.11, g: 0.11 },
      { t: 0.44, f: 680, d: 0.08, g: 0.22 },
      { t: 0.62, f: 1650, d: 0.065, g: 0.18 },
      { t: 0.72, f: 2450, d: 0.045, g: 0.16 },
    ];
    for (const s of seq) {
      const n = ctx.createBufferSource();
      n.buffer = this.whiteNoise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = s.f;
      bp.Q.value = 2.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(s.g, now + s.t);
      g.gain.exponentialRampToValueAtTime(0.001, now + s.t + s.d);
      n.connect(bp);
      bp.connect(g);
      g.connect(this.compressor ?? ctx.destination);
      n.start(now + s.t);
      n.stop(now + s.t + s.d + 0.01);
    }
  }

  public playDamageTaken(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.18);
    gain.gain.setValueAtTime(0.36, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(this.compressor ?? ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public playLoot(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523, 659, 784].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.06);
      gain.gain.setValueAtTime(0.11, now + i * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.16);
      osc.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 0.18);
    });
  }

  public playEmptyClick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1250, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.025);
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    osc.connect(gain);
    gain.connect(this.compressor ?? ctx.destination);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  public playKillConfirm(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [660, 880, 1175].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.05);
      gain.gain.setValueAtTime(0.14, now + i * 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.05 + 0.24);
      osc.connect(gain);
      gain.connect(this.compressor ?? ctx.destination);
      osc.start(now + i * 0.05);
      osc.stop(now + i * 0.05 + 0.26);
    });
  }

  public playVictory(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523, 659, 784, 1046].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.11);
      gain.gain.setValueAtTime(0.16, now + i * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.45);
      osc.connect(gain);
      gain.connect(this.compressor ?? ctx.destination);
      osc.start(now + i * 0.11);
      osc.stop(now + i * 0.11 + 0.48);
    });
  }
}

export const soundEngine = new TacticalAudioEngine();
