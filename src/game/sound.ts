/**
 * Zero-dependency Web Audio engine with pre-baked PCM AudioBuffers so playing
 * footsteps, jumps, and landings allocates zero oscillators or filters per sound
 * (eliminating audio-thread GC micro-stutters on dual-core 1.6 GHz CPUs).
 */
export interface RobloxSoundEngine {
  unlock: () => void;
  playJump: () => void;
  playStep: (onSpawn: boolean) => void;
  playLand: (impactSpeed: number) => void;
  updateFall: (fallingSpeed: number, active: boolean) => void;
  dispose: () => void;
}

function bakeJumpBuffer(ctx: AudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const dur = 0.13;
  const len = Math.floor(sr * dur);
  const buf = ctx.createBuffer(1, len, sr);
  const data = buf.getChannelData(0);

  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const freq = 185 * Math.pow(465 / 185, Math.min(1, t / 0.11));
    phase += (2 * Math.PI * freq) / sr;
    // Triangle wave approximation
    const tri = (2 / Math.PI) * Math.asin(Math.sin(phase));
    const env = t < 0.012 ? t / 0.012 : Math.pow(1 - (t - 0.012) / (dur - 0.012), 2.2);
    data[i] = tri * env * 0.16;
  }
  return buf;
}

function bakeStepBuffer(ctx: AudioContext, baseFreq: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const dur = 0.055;
  const len = Math.floor(sr * dur);
  const buf = ctx.createBuffer(1, len, sr);
  const data = buf.getChannelData(0);

  let phase = 0;
  let lastNoise = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const freq = baseFreq * Math.pow(75 / baseFreq, Math.min(1, t / 0.045));
    phase += (2 * Math.PI * freq) / sr;
    const body = Math.sin(phase) * 0.09;
    const raw = Math.random() * 2 - 1;
    // Simple 1-pole filtered noise tap
    lastNoise = lastNoise * 0.55 + raw * 0.45;
    const env = t < 0.004 ? t / 0.004 : Math.pow(1 - (t - 0.004) / (dur - 0.004), 2.8);
    data[i] = (body + lastNoise * 0.16) * env;
  }
  return buf;
}

function bakeLandBuffer(ctx: AudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const dur = 0.11;
  const len = Math.floor(sr * dur);
  const buf = ctx.createBuffer(1, len, sr);
  const data = buf.getChannelData(0);

  let phase = 0;
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const freq = 128 * Math.pow(42 / 128, Math.min(1, t / 0.09));
    phase += (2 * Math.PI * freq) / sr;
    const thud = Math.sin(phase) * 0.18;
    lp = lp * 0.78 + (Math.random() * 2 - 1) * 0.22;
    const env = Math.pow(1 - t / dur, 2.2);
    data[i] = (thud + lp * 0.22) * env;
  }
  return buf;
}

function bakeWindBuffer(ctx: AudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 1.0);
  const buf = ctx.createBuffer(1, len, sr);
  const data = buf.getChannelData(0);

  let lp = 0;
  for (let i = 0; i < len; i++) {
    lp = lp * 0.92 + (Math.random() * 2 - 1) * 0.08;
    // Soft seamless edge taper not needed because low-pass noise loops smoothly
    data[i] = lp * 0.32;
  }
  return buf;
}

export function createRobloxSounds(): RobloxSoundEngine {
  let ctx: AudioContext | null = null;
  let jumpBuf: AudioBuffer | null = null;
  let stepBaseBuf: AudioBuffer | null = null;
  let stepSpawnBuf: AudioBuffer | null = null;
  let landBuf: AudioBuffer | null = null;
  let windBuf: AudioBuffer | null = null;

  let fallSource: AudioBufferSourceNode | null = null;
  let fallGain: GainNode | null = null;
  let landGain: GainNode | null = null;
  let disposed = false;

  const ensureContext = (): AudioContext | null => {
    if (disposed) return null;
    if (!ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx({ latencyHint: 'playback' });

      jumpBuf = bakeJumpBuffer(ctx);
      stepBaseBuf = bakeStepBuffer(ctx, 155);
      stepSpawnBuf = bakeStepBuffer(ctx, 195);
      landBuf = bakeLandBuffer(ctx);
      windBuf = bakeWindBuffer(ctx);

      landGain = ctx.createGain();
      landGain.gain.value = 1;
      landGain.connect(ctx.destination);
    }
    return ctx;
  };

  const unlock = () => {
    const c = ensureContext();
    if (c && c.state === 'suspended') {
      c.resume().catch(() => {});
    }
  };

  const playOneShot = (buf: AudioBuffer | null, playbackRate = 1, gainScale = 1) => {
    if (!ctx || ctx.state !== 'running' || !buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = playbackRate;
    if (gainScale === 1) {
      src.connect(ctx.destination);
    } else if (landGain) {
      landGain.gain.value = gainScale;
      src.connect(landGain);
    }
    src.start();
  };

  const playJump = () => {
    playOneShot(jumpBuf, 1, 1);
  };

  const playStep = (onSpawn: boolean) => {
    const jitter = 0.92 + Math.random() * 0.16;
    playOneShot(onSpawn ? stepSpawnBuf : stepBaseBuf, jitter, 1);
  };

  const playLand = (impactSpeed: number) => {
    const intensity = Math.min(1, Math.max(0.3, impactSpeed / 95));
    playOneShot(landBuf, 0.94 + intensity * 0.12, intensity);
  };

  const updateFall = (fallingSpeed: number, active: boolean) => {
    if (!ctx || ctx.state !== 'running' || !windBuf) return;
    const shouldPlay = active && fallingSpeed > 52;

    if (shouldPlay && !fallSource) {
      const src = ctx.createBufferSource();
      src.buffer = windBuf;
      src.loop = true;

      const gain = ctx.createGain();
      gain.gain.value = 0.0001;

      src.connect(gain);
      gain.connect(ctx.destination);
      src.start();

      fallSource = src;
      fallGain = gain;
    }

    if (!fallGain || !fallSource) return;

    const now = ctx.currentTime;
    if (shouldPlay) {
      const t = Math.min(1, (fallingSpeed - 52) / 260);
      fallGain.gain.setTargetAtTime(0.08 + t * 0.45, now, 0.08);
      fallSource.playbackRate.setTargetAtTime(0.8 + t * 0.75, now, 0.08);
    } else {
      fallGain.gain.setTargetAtTime(0.0001, now, 0.05);
    }
  };

  const dispose = () => {
    disposed = true;
    try {
      fallSource?.stop();
    } catch {
      // ignore if already stopped
    }
    fallSource?.disconnect();
    fallGain?.disconnect();
    landGain?.disconnect();
    fallSource = null;
    fallGain = null;
    landGain = null;
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
  };

  return {
    unlock,
    playJump,
    playStep,
    playLand,
    updateFall,
    dispose,
  };
}
