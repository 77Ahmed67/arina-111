import type { WeaponId } from '../shared/types';

/**
 * High-impact procedural ballistic audio engine tuned specifically for phone speakers
 * and headphones:
 * - Zero per-shot ConvolverNode allocation (uses shared stereo reverb send buses)
 * - Discrete early reflections + outdoor valley slapback IRs (authentic PUBG tails)
 * - Upper-bass/low-mid punch (150–450Hz) + asymmetric saturation so shots hit hard on mobile
 * - Mechanical bolt-carrier slap, receiver ring, buffer spring twang, brass clinks, & AWM bolt cycle
 */
class TacticalAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private roomSend: GainNode | null = null;
  private sniperSend: GainNode | null = null;
  private whiteNoise: AudioBuffer | null = null;
  private pinkNoise: AudioBuffer | null = null;
  private crackNoise: AudioBuffer | null = null;
  private hardSatCurve: Float32Array<ArrayBuffer> | null = null;
  private softSatCurve: Float32Array<ArrayBuffer> | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      // Bus glue compressor for punchy, aggressive transient snap
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 10;
      comp.ratio.value = 5;
      comp.attack.value = 0.002;
      comp.release.value = 0.11;

      // Brickwall safety limiter so simultaneous rapid fire never distorts
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -2;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.05;

      const master = ctx.createGain();
      master.gain.value = 0.96;

      comp.connect(limiter);
      limiter.connect(master);
      master.connect(ctx.destination);

      this.compressor = comp;
      this.limiter = limiter;
      this.masterGain = master;

      this.buildBuffers(ctx);
      this.buildReverbBuses(ctx);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private buildBuffers(ctx: AudioContext): void {
    const sr = ctx.sampleRate;

    // 1. Crisp broadband white noise (1.4s)
    const wLen = Math.floor(sr * 1.4);
    const wBuf = ctx.createBuffer(1, wLen, sr);
    const wData = wBuf.getChannelData(0);
    for (let i = 0; i < wLen; i++) {
      wData[i] = Math.random() * 2 - 1;
    }
    this.whiteNoise = wBuf;

    // 2. Dense pink-ish weighted noise for roaring muzzle blast & air displacement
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
      pData[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.2));
      b6 = white * 0.115926;
    }
    this.pinkNoise = pBuf;

    // 3. Razor-sharp supersonic transient crack buffer (160ms) with high-energy initial impulse
    const cLen = Math.floor(sr * 0.16);
    const cBuf = ctx.createBuffer(1, cLen, sr);
    const cData = cBuf.getChannelData(0);
    for (let i = 0; i < cLen; i++) {
      const t = i / sr;
      // N-wave-inspired sharp pressure spike + dense crackle burst
      const impulse = t < 0.0022 ? Math.sin((t / 0.0022) * Math.PI * 2) * (1 - t / 0.0022) : 0;
      const burstEnv = Math.exp(-t * 36);
      const grain = (Math.random() * 2 - 1) * (Math.random() > 0.28 ? 1 : 0.35);
      cData[i] = Math.max(-1, Math.min(1, impulse * 0.95 + grain * burstEnv * 0.92));
    }
    this.crackNoise = cBuf;

    // 4. Asymmetric hard-knee saturation curve (huge perceived loudness on mobile speakers)
    const samples = 1024;
    const hardArr = new ArrayBuffer(samples * 4);
    const hardCurve = new Float32Array(hardArr);
    const softArr = new ArrayBuffer(samples * 4);
    const softCurve = new Float32Array(softArr);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      const biased = x + 0.08 * x * x;
      hardCurve[i] = Math.tanh(biased * 3.8);
      softCurve[i] = Math.tanh(x * 2.2);
    }
    this.hardSatCurve = hardCurve;
    this.softSatCurve = softCurve;
  }

  private createReflectiveImpulse(
    ctx: AudioContext,
    durationSec: number,
    decayPower: number,
    taps: Array<{ ms: number; amp: number }>,
  ): AudioBuffer {
    const sr = ctx.sampleRate;
    const length = Math.floor(sr * durationSec);
    const buf = ctx.createBuffer(2, length, sr);

    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      // Diffuse decaying outdoor/wall tail
      for (let i = 0; i < length; i++) {
        const env = Math.pow(1 - i / length, decayPower);
        data[i] = (Math.random() * 2 - 1) * env * 0.42;
      }
      // Discrete physical early reflections (concrete walls / hills / buildings)
      for (const tap of taps) {
        const jitterMs = ch === 0 ? 0 : (Math.random() - 0.5) * 9;
        const startIdx = Math.floor(((tap.ms + jitterMs) / 1000) * sr);
        const width = Math.floor(0.018 * sr);
        for (let k = 0; k < width && startIdx + k < length; k++) {
          if (startIdx + k < 0) continue;
          const wEnv = Math.exp(-k / (width * 0.32));
          data[startIdx + k] += (Math.random() * 2 - 1) * tap.amp * wEnv;
        }
      }
    }
    return buf;
  }

  private buildReverbBuses(ctx: AudioContext): void {
    const target = this.compressor ?? ctx.destination;

    // Shared Room / Urban Courtyard bus (M416, AKM, UMP45)
    const roomSend = ctx.createGain();
    roomSend.gain.value = 1;
    const roomConv = ctx.createConvolver();
    roomConv.buffer = this.createReflectiveImpulse(ctx, 0.72, 3.1, [
      { ms: 16, amp: 0.72 },
      { ms: 34, amp: 0.54 },
      { ms: 61, amp: 0.42 },
      { ms: 108, amp: 0.30 },
      { ms: 168, amp: 0.20 },
      { ms: 260, amp: 0.12 },
    ]);
    const roomLP = ctx.createBiquadFilter();
    roomLP.type = 'lowpass';
    roomLP.frequency.value = 2600;
    const roomHP = ctx.createBiquadFilter();
    roomHP.type = 'highpass';
    roomHP.frequency.value = 180;
    roomSend.connect(roomConv);
    roomConv.connect(roomHP);
    roomHP.connect(roomLP);
    roomLP.connect(target);
    this.roomSend = roomSend;

    // Shared Outdoor Valley / Canyon Sniper bus (AWM iconic PUBG echo!)
    const sniperSend = ctx.createGain();
    sniperSend.gain.value = 1;
    const sniperConv = ctx.createConvolver();
    sniperConv.buffer = this.createReflectiveImpulse(ctx, 2.25, 2.15, [
      { ms: 28, amp: 0.85 },
      { ms: 78, amp: 0.68 },
      { ms: 165, amp: 0.55 },
      { ms: 285, amp: 0.42 },
      { ms: 460, amp: 0.32 },
      { ms: 690, amp: 0.22 },
      { ms: 990, amp: 0.14 },
      { ms: 1380, amp: 0.08 },
    ]);
    const sniperLP = ctx.createBiquadFilter();
    sniperLP.type = 'lowpass';
    sniperLP.frequency.value = 2200;
    const sniperHP = ctx.createBiquadFilter();
    sniperHP.type = 'highpass';
    sniperHP.frequency.value = 140;
    sniperSend.connect(sniperConv);
    sniperConv.connect(sniperHP);
    sniperHP.connect(sniperLP);
    sniperLP.connect(target);
    this.sniperSend = sniperSend;
  }

  private routeWet(source: AudioNode, wetAmount: number, sniper: boolean): void {
    const bus = sniper ? this.sniperSend : this.roomSend;
    if (!this.ctx || !bus || wetAmount <= 0) return;
    const sendGain = this.ctx.createGain();
    sendGain.gain.value = wetAmount;
    source.connect(sendGain);
    sendGain.connect(bus);
  }

  private playMechanicalClack(
    ctx: AudioContext,
    delaySec: number,
    freq: number,
    q: number,
    durSec: number,
    gainVal: number,
  ): void {
    if (!this.whiteNoise) return;
    const t = ctx.currentTime + delaySec;
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq, t);
    bp.frequency.exponentialRampToValueAtTime(Math.max(240, freq * 0.72), t + durSec);
    bp.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + durSec);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.compressor ?? ctx.destination);
    src.start(t);
    src.stop(t + durSec + 0.015);
  }

  private playBufferTwang(ctx: AudioContext, delaySec: number, freq: number, vol: number): void {
    const t = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.84, t + 0.065);
    g.gain.setValueAtTime(0.055 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.07);
    osc.connect(g);
    g.connect(this.compressor ?? ctx.destination);
    osc.start(t);
    osc.stop(t + 0.08);
  }

  private playShellClink(ctx: AudioContext, delaySec: number, vol: number, heavy = false): void {
    const now = ctx.currentTime + delaySec;
    const jitter = 0.92 + Math.random() * 0.16;
    const bounces = heavy ? [0, 0.12, 0.21] : [0, 0.085 + Math.random() * 0.025];
    bounces.forEach((bounce, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const bp = ctx.createBiquadFilter();
      osc.type = 'triangle';
      const base = (heavy ? 3150 : 4450) * (1 + idx * 0.09) * jitter;
      osc.frequency.setValueAtTime(base, now + bounce);
      osc.frequency.exponentialRampToValueAtTime(base * 0.9, now + bounce + 0.03);
      bp.type = 'bandpass';
      bp.frequency.value = base;
      bp.Q.value = 7.5;
      const peak = (idx === 0 ? 0.055 : idx === 1 ? 0.032 : 0.018) * vol;
      gain.gain.setValueAtTime(peak, now + bounce);
      gain.gain.exponentialRampToValueAtTime(0.0006, now + bounce + 0.045);
      osc.connect(bp);
      bp.connect(gain);
      gain.connect(this.compressor ?? ctx.destination);
      osc.start(now + bounce);
      osc.stop(now + bounce + 0.055);
    });
  }

  private playBoltCycle(ctx: AudioContext, delaySec: number, vol: number): void {
    // Iconic PUBG AWM 4-step heavy bolt-action cycle: lift -> pull back -> push -> lock
    this.playMechanicalClack(ctx, delaySec, 1950, 3.0, 0.045, 0.28 * vol);
    this.playMechanicalClack(ctx, delaySec + 0.12, 1280, 2.2, 0.09, 0.26 * vol);
    this.playMechanicalClack(ctx, delaySec + 0.30, 1520, 2.4, 0.075, 0.30 * vol);
    this.playMechanicalClack(ctx, delaySec + 0.39, 2450, 3.4, 0.042, 0.24 * vol);
    this.playBufferTwang(ctx, delaySec + 0.39, 320, vol * 0.9);
  }

  private playPunchOsc(
    ctx: AudioContext,
    startHz: number,
    endHz: number,
    durSec: number,
    gainVal: number,
    type: OscillatorType = 'triangle',
  ): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const shaper = ctx.createWaveShaper();
    if (this.softSatCurve) shaper.curve = this.softSatCurve;
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(endHz, now + durSec * 0.85);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durSec);
    osc.connect(shaper);
    shaper.connect(gain);
    gain.connect(this.compressor ?? ctx.destination);
    osc.start(now);
    osc.stop(now + durSec + 0.02);
  }

  public unlock(): void {
    this.ensureContext();
  }

  public playGunshot(weaponId: WeaponId, volumeScale = 1): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.whiteNoise || !this.pinkNoise || !this.crackNoise) return;
    const now = ctx.currentTime;
    const vol = Math.max(0.08, Math.min(1, volumeScale));
    const jitter = 0.94 + Math.random() * 0.12;
    const comp = this.compressor ?? ctx.destination;

    interface GunAcoustic {
      crackType: BiquadFilterType;
      crackHz: number;
      crackQ: number;
      crackGain: number;
      crackDur: number;
      bodyType: BiquadFilterType;
      bodyHz: number;
      bodyEndHz?: number;
      bodyQ: number;
      bodyGain: number;
      bodyDur: number;
      tailHz: number;
      tailEndHz?: number;
      tailQ: number;
      tailGain: number;
      tailDur: number;
      punch1: [number, number, number, number, OscillatorType];
      punch2?: [number, number, number, number, OscillatorType];
      wetCrack: number;
      wetBody: number;
      wetTail: number;
      sniperBus: boolean;
      clack?: [number, number, number, number, number];
      clack2?: [number, number, number, number, number];
      twangHz?: number;
      boltDelay?: number;
      shellDelay?: number;
      heavyShell?: boolean;
      shellVol: number;
    }

    const profiles: Record<WeaponId, GunAcoustic> = {
      m416: {
        crackType: 'highpass', crackHz: 1650, crackQ: 0.7, crackGain: 0.92, crackDur: 0.092,
        bodyType: 'bandpass', bodyHz: 980, bodyQ: 0.62, bodyGain: 0.98, bodyDur: 0.155,
        tailHz: 1450, tailQ: 0.72, tailGain: 0.42, tailDur: 0.16,
        punch1: [340, 118, 0.095, 0.55, 'triangle'],
        punch2: [188, 64, 0.11, 0.45, 'sine'],
        wetCrack: 0.36, wetBody: 0.44, wetTail: 0.40, sniperBus: false,
        clack: [0.01, 2850, 3.8, 0.026, 0.28],
        twangHz: 920, shellDelay: 0.27, shellVol: 0.65,
      },
      akm: {
        crackType: 'bandpass', crackHz: 1950, crackQ: 0.65, crackGain: 0.95, crackDur: 0.11,
        bodyType: 'lowpass', bodyHz: 1550, bodyEndHz: 210, bodyQ: 0.7, bodyGain: 1.08, bodyDur: 0.24,
        tailHz: 760, tailQ: 0.85, tailGain: 0.45, tailDur: 0.22,
        punch1: [295, 108, 0.125, 0.64, 'sawtooth'],
        punch2: [168, 58, 0.15, 0.56, 'triangle'],
        wetCrack: 0.42, wetBody: 0.52, wetTail: 0.45, sniperBus: false,
        clack: [0.011, 2150, 3.2, 0.032, 0.34],
        clack2: [0.048, 1680, 2.8, 0.028, 0.18],
        shellDelay: 0.31, shellVol: 0.72,
      },
      groza: {
        // PUBG Groza: aggressive roaring bullpup 7.62 rapid punch
        crackType: 'bandpass', crackHz: 2300, crackQ: 0.58, crackGain: 0.98, crackDur: 0.095,
        bodyType: 'lowpass', bodyHz: 1800, bodyEndHz: 250, bodyQ: 0.65, bodyGain: 1.12, bodyDur: 0.20,
        tailHz: 920, tailQ: 0.75, tailGain: 0.48, tailDur: 0.18,
        punch1: [315, 104, 0.11, 0.66, 'sawtooth'],
        punch2: [152, 52, 0.13, 0.58, 'sine'],
        wetCrack: 0.38, wetBody: 0.48, wetTail: 0.42, sniperBus: false,
        clack: [0.008, 2500, 3.1, 0.026, 0.36],
        clack2: [0.036, 1900, 3.4, 0.022, 0.22],
        shellDelay: 0.25, shellVol: 0.70,
      },
      aug: {
        // PUBG AUG: tight crisp high-velocity bullpup 5.56 snap
        crackType: 'highpass', crackHz: 1850, crackQ: 0.8, crackGain: 0.88, crackDur: 0.082,
        bodyType: 'bandpass', bodyHz: 1120, bodyQ: 0.72, bodyGain: 0.94, bodyDur: 0.145,
        tailHz: 1650, tailQ: 0.82, tailGain: 0.38, tailDur: 0.14,
        punch1: [365, 128, 0.088, 0.52, 'triangle'],
        punch2: [210, 74, 0.10, 0.40, 'sine'],
        wetCrack: 0.34, wetBody: 0.40, wetTail: 0.36, sniperBus: false,
        clack: [0.009, 3150, 4.2, 0.022, 0.25],
        twangHz: 1080, shellDelay: 0.24, shellVol: 0.60,
      },
      ump45: {
        crackType: 'bandpass', crackHz: 2400, crackQ: 1.05, crackGain: 0.66, crackDur: 0.062,
        bodyType: 'bandpass', bodyHz: 640, bodyQ: 0.75, bodyGain: 0.86, bodyDur: 0.105,
        tailHz: 1180, tailQ: 1.1, tailGain: 0.28, tailDur: 0.095,
        punch1: [320, 132, 0.08, 0.50, 'triangle'],
        wetCrack: 0.28, wetBody: 0.30, wetTail: 0.0, sniperBus: false,
        clack: [0.009, 2750, 3.6, 0.022, 0.24],
        shellDelay: 0.25, shellVol: 0.55,
      },
      vector: {
        // PUBG Vector: hyper-fast crisp zipper buzzsaw "BRRRRT"
        crackType: 'highpass', crackHz: 2600, crackQ: 1.0, crackGain: 0.58, crackDur: 0.044,
        bodyType: 'bandpass', bodyHz: 940, bodyQ: 0.9, bodyGain: 0.72, bodyDur: 0.068,
        tailHz: 1750, tailQ: 1.2, tailGain: 0.22, tailDur: 0.065,
        punch1: [390, 165, 0.052, 0.42, 'triangle'],
        wetCrack: 0.20, wetBody: 0.24, wetTail: 0.0, sniperBus: false,
        clack: [0.007, 3450, 4.5, 0.016, 0.22],
        shellDelay: 0.22, shellVol: 0.42,
      },
      dp28: {
        // PUBG DP-28: deep chunky rhythmic "THOOM-THOOM-THOOM" with pan-mag rattle
        crackType: 'bandpass', crackHz: 1550, crackQ: 0.55, crackGain: 0.92, crackDur: 0.125,
        bodyType: 'lowpass', bodyHz: 1220, bodyEndHz: 165, bodyQ: 0.65, bodyGain: 1.18, bodyDur: 0.28,
        tailHz: 620, tailQ: 0.75, tailGain: 0.55, tailDur: 0.26,
        punch1: [240, 86, 0.16, 0.72, 'triangle'],
        punch2: [138, 46, 0.19, 0.62, 'sine'],
        wetCrack: 0.46, wetBody: 0.56, wetTail: 0.50, sniperBus: false,
        clack: [0.014, 1480, 2.6, 0.042, 0.36],
        clack2: [0.058, 2900, 4.8, 0.025, 0.16], // subtle pan mag ring
        twangHz: 510, shellDelay: 0.33, shellVol: 0.78,
      },
      s12k: {
        // PUBG S12K 12-gauge shotgun: explosive wide wall-shaking boom!
        crackType: 'highpass', crackHz: 1050, crackQ: 0.5, crackGain: 1.2, crackDur: 0.145,
        bodyType: 'lowpass', bodyHz: 2400, bodyEndHz: 155, bodyQ: 0.6, bodyGain: 1.32, bodyDur: 0.36,
        tailHz: 540, tailEndHz: 180, tailQ: 0.55, tailGain: 0.85, tailDur: 0.46,
        punch1: [220, 62, 0.22, 0.85, 'sawtooth'],
        punch2: [115, 36, 0.28, 0.82, 'sine'],
        wetCrack: 0.58, wetBody: 0.68, wetTail: 0.62, sniperBus: false,
        clack: [0.016, 1320, 2.1, 0.055, 0.42],
        clack2: [0.16, 1780, 2.8, 0.06, 0.28], // semi-auto heavy action slam
        shellDelay: 0.36, heavyShell: true, shellVol: 0.90,
      },
      kar98k: {
        // PUBG Kar98k: iconic sharp classic rifle crack + rolling valley echo + bolt cycle
        crackType: 'highpass', crackHz: 1450, crackQ: 0.6, crackGain: 1.12, crackDur: 0.135,
        bodyType: 'lowpass', bodyHz: 2250, bodyEndHz: 220, bodyQ: 0.6, bodyGain: 1.15, bodyDur: 0.48,
        tailHz: 1180, tailEndHz: 360, tailQ: 0.72, tailGain: 0.68, tailDur: 0.78,
        punch1: [285, 96, 0.21, 0.68, 'triangle'],
        punch2: [132, 38, 0.28, 0.66, 'sine'],
        wetCrack: 0.68, wetBody: 0.84, wetTail: 0.80, sniperBus: true,
        clack: [0.01, 1980, 2.9, 0.036, 0.34],
        boltDelay: 0.38, shellDelay: 0.60, heavyShell: true, shellVol: 0.88,
      },
      m24: {
        // PUBG M24: iconic resonant metallic "KRA-SHH" snap + bolt cycle
        crackType: 'highpass', crackHz: 1320, crackQ: 0.65, crackGain: 1.14, crackDur: 0.145,
        bodyType: 'lowpass', bodyHz: 1950, bodyEndHz: 195, bodyQ: 0.65, bodyGain: 1.2, bodyDur: 0.56,
        tailHz: 880, tailEndHz: 290, tailQ: 0.82, tailGain: 0.72, tailDur: 0.84,
        punch1: [255, 84, 0.24, 0.74, 'triangle'],
        punch2: [122, 35, 0.32, 0.74, 'sine'],
        wetCrack: 0.72, wetBody: 0.88, wetTail: 0.82, sniperBus: true,
        clack: [0.012, 2350, 3.6, 0.035, 0.36],
        twangHz: 740,
        boltDelay: 0.40, shellDelay: 0.63, heavyShell: true, shellVol: 0.90,
      },
      awm: {
        // PUBG AWM (.338 Lapua Magnum): Earth-shaking BOOOM-CRACK + Rolling Valley Echo + Bolt Action
        crackType: 'highpass', crackHz: 1100, crackQ: 0.55, crackGain: 1.18, crackDur: 0.155,
        bodyType: 'lowpass', bodyHz: 2100, bodyEndHz: 175, bodyQ: 0.6, bodyGain: 1.28, bodyDur: 0.70,
        tailHz: 960, tailEndHz: 310, tailQ: 0.65, tailGain: 0.80, tailDur: 0.95,
        punch1: [260, 88, 0.28, 0.78, 'triangle'],
        punch2: [118, 34, 0.36, 0.82, 'sine'],
        wetCrack: 0.78, wetBody: 0.95, wetTail: 0.88, sniperBus: true,
        clack: [0.012, 1650, 2.5, 0.04, 0.36],
        boltDelay: 0.44, shellDelay: 0.68, heavyShell: true, shellVol: 0.96,
      },
      p92: {
        // PUBG P92 9mm pistol: crisp dry sidearm pop
        crackType: 'bandpass', crackHz: 2650, crackQ: 0.9, crackGain: 0.74, crackDur: 0.068,
        bodyType: 'bandpass', bodyHz: 880, bodyQ: 0.8, bodyGain: 0.78, bodyDur: 0.10,
        tailHz: 1650, tailQ: 0.9, tailGain: 0.28, tailDur: 0.11,
        punch1: [380, 148, 0.072, 0.46, 'triangle'],
        wetCrack: 0.30, wetBody: 0.32, wetTail: 0.24, sniperBus: false,
        clack: [0.008, 3250, 4.0, 0.022, 0.26],
        shellDelay: 0.24, shellVol: 0.50,
      },
    };

    const p = profiles[weaponId] ?? profiles.m416;

    // 1. Razor-sharp supersonic whip crack
    const crack = ctx.createBufferSource();
    crack.buffer = this.crackNoise;
    crack.playbackRate.value = jitter;
    const crackFilter = ctx.createBiquadFilter();
    crackFilter.type = p.crackType;
    crackFilter.frequency.setValueAtTime(p.crackHz * jitter, now);
    crackFilter.Q.value = p.crackQ;
    const crackSat = ctx.createWaveShaper();
    if (this.hardSatCurve) crackSat.curve = this.hardSatCurve;
    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(p.crackGain * vol, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + p.crackDur);

    crack.connect(crackFilter);
    crackFilter.connect(crackSat);
    crackSat.connect(crackGain);
    crackGain.connect(comp);
    this.routeWet(crackGain, p.wetCrack, p.sniperBus);

    // 2. Gas blast & chamber body roar
    const body = ctx.createBufferSource();
    body.buffer = this.pinkNoise;
    body.playbackRate.value = jitter * 0.96;
    const bodyFilter = ctx.createBiquadFilter();
    bodyFilter.type = p.bodyType;
    bodyFilter.frequency.setValueAtTime(p.bodyHz * jitter, now);
    if (p.bodyEndHz) {
      bodyFilter.frequency.exponentialRampToValueAtTime(p.bodyEndHz, now + p.bodyDur * 0.85);
    }
    bodyFilter.Q.value = p.bodyQ;
    const bodySat = ctx.createWaveShaper();
    if (this.softSatCurve) bodySat.curve = this.softSatCurve;
    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(p.bodyGain * vol, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + p.bodyDur);

    body.connect(bodyFilter);
    bodyFilter.connect(bodySat);
    bodySat.connect(bodyGain);
    bodyGain.connect(comp);
    this.routeWet(bodyGain, p.wetBody, p.sniperBus);

    // 3. Air-snap tail
    const tail = ctx.createBufferSource();
    tail.buffer = this.whiteNoise;
    tail.playbackRate.value = jitter * 0.92;
    const tailFilter = ctx.createBiquadFilter();
    tailFilter.type = 'bandpass';
    tailFilter.frequency.setValueAtTime(p.tailHz * jitter, now);
    if (p.tailEndHz) {
      tailFilter.frequency.exponentialRampToValueAtTime(p.tailEndHz, now + p.tailDur * 0.9);
    }
    tailFilter.Q.value = p.tailQ;
    const tailGain = ctx.createGain();
    tailGain.gain.setValueAtTime(p.tailGain * vol, now);
    tailGain.gain.exponentialRampToValueAtTime(0.001, now + p.tailDur);

    tail.connect(tailFilter);
    tailFilter.connect(tailGain);
    tailGain.connect(comp);
    if (p.wetTail > 0) this.routeWet(tailGain, p.wetTail, p.sniperBus);

    // 4. Mobile-speaker-tuned chest punch oscillators
    this.playPunchOsc(ctx, p.punch1[0] * jitter, p.punch1[1], p.punch1[2], p.punch1[3] * vol, p.punch1[4]);
    if (p.punch2) {
      this.playPunchOsc(ctx, p.punch2[0] * jitter, p.punch2[1], p.punch2[2], p.punch2[3] * vol, p.punch2[4]);
    }

    crack.start(now);
    crack.stop(now + p.crackDur + 0.03);
    body.start(now);
    body.stop(now + p.bodyDur + 0.06);
    tail.start(now);
    tail.stop(now + p.tailDur + 0.06);

    // 5. Mechanical action clacks, buffer spring, bolt-action cycle & shell clinks
    if (vol > 0.45) {
      if (p.clack) {
        this.playMechanicalClack(ctx, p.clack[0], p.clack[1], p.clack[2], p.clack[3], p.clack[4] * vol);
      }
      if (p.clack2) {
        this.playMechanicalClack(ctx, p.clack2[0], p.clack2[1], p.clack2[2], p.clack2[3], p.clack2[4] * vol);
      }
      if (p.twangHz) {
        this.playBufferTwang(ctx, 0.024, p.twangHz * jitter, vol * 0.45);
      }
      if (p.boltDelay) {
        this.playBoltCycle(ctx, p.boltDelay, vol * 0.92);
      }
      if (p.shellDelay) {
        this.playShellClink(ctx, p.shellDelay + Math.random() * 0.07, vol * p.shellVol, Boolean(p.heavyShell));
      }
    }
  }

  public playWeaponSwitch(weaponId: WeaponId): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (weaponId === 'awm' || weaponId === 'm24' || weaponId === 'kar98k') {
      this.playMechanicalClack(ctx, 0.0, 1200, 2.2, 0.06, 0.22);
      this.playMechanicalClack(ctx, 0.09, 2150, 3.2, 0.048, 0.24);
    } else if (weaponId === 's12k' || weaponId === 'dp28') {
      this.playMechanicalClack(ctx, 0.0, 1080, 2.0, 0.065, 0.24);
      this.playMechanicalClack(ctx, 0.09, 1750, 2.8, 0.05, 0.22);
    } else if (weaponId === 'akm' || weaponId === 'groza') {
      this.playMechanicalClack(ctx, 0.0, 1550, 2.8, 0.045, 0.22);
      this.playMechanicalClack(ctx, 0.08, 2400, 3.5, 0.038, 0.20);
    } else {
      this.playMechanicalClack(ctx, 0.0, 2250, 3.4, 0.035, 0.18);
      this.playMechanicalClack(ctx, 0.065, 3100, 4.0, 0.028, 0.16);
    }
  }

  public playHitMarker(headshot: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const comp = this.compressor ?? ctx.destination;

    if (headshot) {
      // Iconic PUBG helmet crack + ringing ping
      this.playMechanicalClack(ctx, 0, 3400, 1.8, 0.055, 0.34);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1920, now);
      osc.frequency.exponentialRampToValueAtTime(2480, now + 0.07);
      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain);
      gain.connect(comp);
      osc.start(now);
      osc.stop(now + 0.15);
    } else {
      // Meaty body hit thud + crisp tick
      this.playPunchOsc(ctx, 210, 75, 0.06, 0.28, 'sine');
      this.playMechanicalClack(ctx, 0, 1750, 2.5, 0.03, 0.18);
    }
  }

  public playReload(weaponId: WeaponId = 'm416'): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.whiteNoise) return;
    // Authentic mag-release -> pull -> slam-in -> bolt rack foley
    const slow = weaponId === 'awm' ? 1.25 : weaponId === 'akm' ? 1.08 : 1.0;
    this.playMechanicalClack(ctx, 0.0, 2150, 3.0, 0.04, 0.20);
    this.playMechanicalClack(ctx, 0.15 * slow, 980, 2.0, 0.11, 0.16);
    this.playMechanicalClack(ctx, 0.44 * slow, 680, 1.8, 0.08, 0.28);
    this.playMechanicalClack(ctx, 0.62 * slow, 1750, 2.6, 0.065, 0.24);
    this.playMechanicalClack(ctx, 0.72 * slow, 2550, 3.4, 0.048, 0.22);
    if (weaponId === 'awm') {
      this.playBufferTwang(ctx, 0.75 * slow, 300, 0.6);
    }
  }

  public playDamageTaken(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.playPunchOsc(ctx, 185, 58, 0.18, 0.42, 'sine');
    this.playMechanicalClack(ctx, 0, 920, 1.4, 0.05, 0.24);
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
    this.playMechanicalClack(ctx, 0, 2600, 4.5, 0.025, 0.22);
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
      gain.connect(this.limiter ?? ctx.destination);
      osc.start(now + i * 0.11);
      osc.stop(now + i * 0.11 + 0.48);
    });
  }
}

export const soundEngine = new TacticalAudioEngine();
