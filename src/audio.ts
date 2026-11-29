// Sonido 100% sintetizado con Web Audio: no hacen falta archivos de audio.

type MusicMode = 'menu' | 'dive' | 'off';

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private musicFilter!: BiquadFilterNode;
  private noiseBuf!: AudioBuffer;
  private drone: AudioBufferSourceNode | null = null;
  private droneFilter!: BiquadFilterNode;
  private musicTimer: number | null = null;
  private nextNoteAt = 0;
  private mode: MusicMode = 'off';
  private depth = 0; // 0..1, oscurece la música al bajar
  private muted = false;
  private step = 0;
  private theme = 0; // océano
  private boss = false;
  private musicVol = 0.8;
  private sfxVol = 0.9;

  /** Volúmenes de música y efectos (0..1). */
  setVolumes(music: number, sfx: number): void {
    this.musicVol = music;
    this.sfxVol = sfx;
    if (!this.ctx) return;
    this.musicBus.gain.setTargetAtTime(0.35 * music * (this.boss ? 1.25 : 1), this.ctx.currentTime, 0.1);
    this.sfxBus.gain.setTargetAtTime(0.9 * sfx, this.ctx.currentTime, 0.05);
  }

  /** Tema musical del océano en el que estás. */
  setTheme(o: number): void {
    if (o === this.theme) return;
    this.theme = o;
  }

  /** Música de jefe (más rápida, con percusión). */
  setBoss(on: boolean): void {
    if (on === this.boss) return;
    this.boss = on;
    this.step = 0;
    this.setVolumes(this.musicVol, this.sfxVol);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** Debe llamarse desde un gesto del usuario (toque/clic). */
  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.9 * this.sfxVol;
      this.sfxBus.connect(this.master);
      this.musicFilter = this.ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = 2400;
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.35 * this.musicVol;
      this.musicFilter.connect(this.musicBus);
      this.musicBus.connect(this.master);
      // Eco suave para la música
      const delay = this.ctx.createDelay();
      delay.delayTime.value = 0.38;
      const fb = this.ctx.createGain();
      fb.gain.value = 0.35;
      this.musicFilter.connect(delay);
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(this.musicBus);

      const len = this.ctx.sampleRate * 2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        // ruido "marrón": más grave, suena a agua
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        d[i] = last * 3.5;
      }
      if (this.mode !== 'off') this.startMusicLoop();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  // ----------------------------------------------------------------- utilidades

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType = 'sine',
    vol = 0.3,
    when = 0,
    slideTo?: number,
    bus?: AudioNode,
  ): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(bus ?? this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noise(dur: number, vol: number, f0: number, f1: number, type: BiquadFilterType = 'lowpass', when = 0): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    f.Q.value = type === 'bandpass' ? 4 : 0.7;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.sfxBus);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  // ------------------------------------------------------------------ efectos

  click(): void {
    this.tone(660, 0.07, 'square', 0.08);
    this.tone(990, 0.06, 'square', 0.06, 0.04);
  }

  denied(): void {
    this.tone(180, 0.18, 'square', 0.08, 0, 120);
  }

  buy(): void {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.12, 'triangle', 0.15, i * 0.05));
  }

  launch(kind: string): void {
    if (kind === 'cannon') {
      this.tone(120, 0.5, 'sine', 0.6, 0, 35);
      this.noise(0.6, 0.6, 1800, 120);
    } else if (kind === 'catapult') {
      this.noise(0.35, 0.25, 400, 2000, 'bandpass');
      this.tone(200, 0.15, 'triangle', 0.2, 0, 90);
    } else if (kind === 'slingshot') {
      this.tone(220, 0.25, 'sawtooth', 0.12, 0, 900);
      this.noise(0.3, 0.15, 800, 3000, 'bandpass');
    } else {
      this.tone(150, 0.2, 'sine', 0.3, 0, 400);
      this.tone(300, 0.25, 'triangle', 0.1, 0.02, 700);
    }
  }

  perfect(): void {
    [784, 988, 1318].forEach((f, i) => this.tone(f, 0.15, 'triangle', 0.14, i * 0.06));
  }

  splash(): void {
    this.noise(0.7, 0.55, 3000, 200);
    this.tone(400, 0.25, 'sine', 0.15, 0.05, 120);
  }

  catchFish(value: number): void {
    const base = 700 + Math.min(600, value * 25);
    this.tone(base, 0.08, 'sine', 0.18);
    this.tone(base * 1.5, 0.12, 'sine', 0.14, 0.06);
  }

  gold(): void {
    [880, 1108, 1318, 1760].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.16, i * 0.06));
  }

  hurt(): void {
    this.tone(220, 0.3, 'sawtooth', 0.22, 0, 70);
    this.noise(0.2, 0.25, 900, 200);
  }

  bite(): void {
    this.noise(0.12, 0.5, 2500, 300);
    this.tone(110, 0.35, 'square', 0.25, 0.02, 45);
  }

  air(): void {
    for (let i = 0; i < 4; i++) this.tone(300 + i * 140, 0.09, 'sine', 0.15, i * 0.05, 700 + i * 160);
  }

  pickup(): void {
    [392, 523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.12, 'square', 0.08, i * 0.05));
  }

  shoot(): void {
    this.noise(0.18, 0.3, 4000, 600, 'bandpass');
    this.tone(900, 0.12, 'triangle', 0.1, 0, 300);
  }

  hit(): void {
    this.tone(300, 0.1, 'square', 0.15, 0, 150);
  }

  kill(): void {
    [440, 330, 247, 165].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.18, i * 0.07));
    [659, 988].forEach((f, i) => this.tone(f, 0.14, 'sine', 0.12, 0.3 + i * 0.07));
  }

  slash(): void {
    this.noise(0.12, 0.35, 6000, 1500, 'highpass');
    this.tone(1200, 0.06, 'triangle', 0.06, 0, 600);
  }

  zap(): void {
    this.tone(90, 0.3, 'sawtooth', 0.18, 0, 60);
    this.noise(0.25, 0.3, 5000, 2000, 'bandpass');
    for (let i = 0; i < 4; i++) this.tone(800 + Math.random() * 1200, 0.04, 'square', 0.05, i * 0.04);
  }

  chest(): void {
    this.tone(200, 0.15, 'triangle', 0.2, 0, 120);
    [523, 659, 784, 1046, 1318, 1568].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.14, 0.12 + i * 0.06));
  }

  growl(): void {
    this.tone(70, 0.4, 'sawtooth', 0.12, 0, 50);
    this.noise(0.4, 0.15, 400, 150);
  }

  boost(): void {
    this.noise(1.2, 0.3, 2500, 300, 'bandpass');
  }

  current(): void {
    this.noise(0.8, 0.12, 300, 1200, 'bandpass');
  }

  dash(): void {
    this.noise(0.35, 0.35, 600, 4000, 'bandpass');
    this.tone(260, 0.2, 'triangle', 0.12, 0, 700);
  }

  sonar(): void {
    this.tone(1400, 0.6, 'sine', 0.18, 0, 1300);
    this.tone(1400, 0.5, 'sine', 0.06, 0.45, 1300);
  }

  shield(): void {
    for (let i = 0; i < 5; i++) this.tone(400 + i * 120, 0.12, 'sine', 0.12, i * 0.04, 600 + i * 150);
  }

  pop(): void {
    this.noise(0.12, 0.3, 3000, 800, 'bandpass');
    this.tone(700, 0.08, 'sine', 0.12, 0, 300);
  }

  lowO2(): void {
    this.tone(880, 0.08, 'square', 0.07);
  }

  goal(): void {
    const notes = [523, 659, 784, 1046, 784, 1046, 1318];
    notes.forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.18, i * 0.11));
    this.tone(261, 1.2, 'sine', 0.2, 0.3);
  }

  outOfAir(): void {
    [392, 349, 311, 262].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.16, i * 0.16));
  }

  coinCount(): void {
    this.tone(1200 + Math.random() * 300, 0.04, 'square', 0.04);
  }

  // ------------------------------------------------------------------ música

  setMusic(mode: MusicMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.stopMusicLoop();
    if (this.ctx && mode !== 'off') this.startMusicLoop();
  }

  setDepth(f: number): void {
    this.depth = Math.max(0, Math.min(1, f));
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.musicFilter.frequency.setTargetAtTime(2400 - this.depth * 1800, t, 0.5);
    if (this.drone) this.droneFilter.frequency.setTargetAtTime(500 - this.depth * 320, t, 0.5);
  }

  private startMusicLoop(): void {
    if (!this.ctx) return;
    this.nextNoteAt = this.ctx.currentTime + 0.1;
    this.step = 0;
    if (this.mode === 'dive') {
      // Rumor submarino de fondo
      this.drone = this.ctx.createBufferSource();
      this.drone.buffer = this.noiseBuf;
      this.drone.loop = true;
      this.droneFilter = this.ctx.createBiquadFilter();
      this.droneFilter.type = 'lowpass';
      this.droneFilter.frequency.value = 500;
      const g = this.ctx.createGain();
      g.gain.value = 0.18;
      this.drone.connect(this.droneFilter);
      this.droneFilter.connect(g);
      g.connect(this.master);
      this.drone.start();
    }
    this.musicTimer = window.setInterval(() => this.scheduleMusic(), 120);
  }

  private stopMusicLoop(): void {
    if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
    this.musicTimer = null;
    if (this.drone) {
      try {
        this.drone.stop();
      } catch {
        /* ya parado */
      }
      this.drone = null;
    }
  }

  private drum(kind: 'kick' | 'snare' | 'hat' | 'tom', when: number, vol = 1): void {
    if (!this.ctx) return;
    if (kind === 'kick') this.tone(120, 0.25, 'sine', 0.35 * vol, when, 40, this.musicBus);
    else if (kind === 'tom') this.tone(160, 0.3, 'sine', 0.22 * vol, when, 70, this.musicBus);
    else if (kind === 'snare') this.noise(0.14, 0.22 * vol, 3000, 1200, 'bandpass', when);
    else this.noise(0.04, 0.08 * vol, 9000, 7000, 'highpass', when);
  }

  private scheduleMusic(): void {
    if (!this.ctx) return;
    // Cada océano tiene su escala, ritmo y timbre
    const THEMES = [
      { scale: [261.6, 293.7, 329.6, 392, 440, 523.3, 587.3, 659.3], roots: [130.8, 110, 87.3, 98], beat: 0.36, wave: 'triangle' as OscillatorType, chance: 0.6, perc: 'hat' },
      { scale: [220, 246.9, 261.6, 293.7, 329.6, 370, 440, 493.9], roots: [110, 98, 123.5, 82.4], beat: 0.42, wave: 'sine' as OscillatorType, chance: 0.55, perc: 'tom' },
      { scale: [523.3, 587.3, 659.3, 784, 880, 1046.5, 1174.7], roots: [130.8, 146.8, 110, 123.5], beat: 0.62, wave: 'sine' as OscillatorType, chance: 0.35, perc: '' },
      { scale: [164.8, 174.6, 207.7, 220, 246.9, 261.6, 329.6], roots: [82.4, 87.3, 73.4, 82.4], beat: 0.4, wave: 'sawtooth' as OscillatorType, chance: 0.35, perc: 'tom' },
      { scale: [110, 130.8, 146.8, 164.8, 196, 220], roots: [55, 58.3, 49, 55], beat: 0.8, wave: 'sine' as OscillatorType, chance: 0.25, perc: '' },
    ];
    if (this.mode === 'dive' && this.boss) {
      // Jefe: menor armónica, rápido, bajo pulsante y batería
      const scale = [220, 246.9, 261.6, 293.7, 329.6, 349.2, 415.3, 440];
      const roots = [110, 87.3, 98, 82.4];
      const beat = 0.2;
      while (this.nextNoteAt < this.ctx.currentTime + 0.4) {
        const when = this.nextNoteAt - this.ctx.currentTime;
        const s = this.step++;
        const root = roots[Math.floor(s / 16) % roots.length];
        this.tone(root * (s % 2 ? 2 : 1), beat * 0.9, 'sawtooth', 0.09, when, undefined, this.musicFilter);
        if (s % 4 === 0) this.drum('kick', when);
        if (s % 8 === 4) this.drum('snare', when);
        if (s % 2 === 1) this.drum('hat', when, 0.8);
        if (s % 4 === 2 && Math.random() < 0.7) this.tone(scale[Math.floor(Math.random() * scale.length)] * 2, beat * 1.6, 'square', 0.035, when, undefined, this.musicFilter);
        this.nextNoteAt += beat;
      }
      return;
    }
    const th = this.mode === 'menu' ? THEMES[0] : THEMES[this.theme % THEMES.length];
    const beat = this.mode === 'menu' ? 0.42 : th.beat + this.depth * 0.15;
    while (this.nextNoteAt < this.ctx.currentTime + 0.4) {
      const when = this.nextNoteAt - this.ctx.currentTime;
      const s = this.step++;
      // Bajo cada 8 pasos
      if (s % 8 === 0) {
        const root = th.roots[Math.floor(s / 8) % th.roots.length];
        this.tone(root, beat * 7, 'sine', 0.22, when, undefined, this.musicFilter);
        this.tone(root * 1.5, beat * 7, 'sine', 0.08, when, undefined, this.musicFilter);
      }
      // Percusión suave
      if (this.mode === 'dive' && th.perc) {
        if (th.perc === 'hat' && s % 2 === 1) this.drum('hat', when, 0.6);
        if (th.perc === 'tom' && s % 4 === 0) this.drum('tom', when, 0.6);
      }
      // Melodía aleatoria pero suave
      if (Math.random() < (this.mode === 'menu' ? 0.7 : th.chance)) {
        const top = this.depth > 0.6 ? Math.max(4, th.scale.length - 3) : th.scale.length;
        const f = th.scale[Math.floor(Math.random() * top)];
        this.tone(f, beat * (this.theme === 2 ? 3.5 : 1.8), th.wave, th.wave === 'sawtooth' ? 0.035 : 0.07, when, undefined, this.musicFilter);
      }
      // Abismo: cantos de ballena lejanos
      if (this.mode === 'dive' && this.theme === 4 && s % 24 === 0) this.tone(180, 2.4, 'sine', 0.05, when, 120, this.musicFilter);
      this.nextNoteAt += beat;
    }
  }

  /** Golpe orquestal para la presentación de un jefe. */
  bossIntro(): void {
    this.tone(55, 1.6, 'sawtooth', 0.35, 0, 40);
    this.tone(82.4, 1.6, 'sawtooth', 0.2, 0, 60);
    this.noise(1.4, 0.5, 400, 80);
    [220, 261.6, 329.6, 440].forEach((f, i) => this.tone(f, 0.6, 'square', 0.06, 0.5 + i * 0.12));
  }
}

export const audio = new AudioEngine();
