const BANDS = 28;
const BEAT = 60 / 104;
const hz = (note) => 440 * 2 ** ((note - 69) / 12);
// Ля минор, фа, до, соль: аккорд на такт.
const CHORDS = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 55, 60, 64], [55, 59, 62, 67]];

/** Маленький синтезатор: мелодия сочиняется на ходу, файлов со звуком нет. */
export class Music {
  playing = false;
  async toggle() {
    if (!this.ctx) this.build();
    this.playing = !this.playing;
    clearInterval(this.timer);
    if (!this.playing) return void this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
    await this.ctx.resume();
    this.next = this.ctx.currentTime + 0.06;
    this.step = 0;
    this.out.gain.cancelScheduledValues(0);
    this.out.gain.setTargetAtTime(0.5, this.ctx.currentTime, 0.05);
    // В фоновой вкладке таймер срабатывает раз в секунду, поэтому запас больше секунды.
    const plan = () => { while (this.next < this.ctx.currentTime + 1.3) this.sixteenth(); };
    plan();
    this.timer = setInterval(plan, 200);
  }
  build() {
    const ctx = (this.ctx = new AudioContext());
    this.out = new GainNode(ctx, { gain: 0 });
    this.ear = new AnalyserNode(ctx, { fftSize: 2048, smoothingTimeConstant: 0.55, minDecibels: -78, maxDecibels: -22 });
    this.out.connect(new DynamicsCompressorNode(ctx)).connect(this.ear).connect(ctx.destination);
    this.data = new Uint8Array(this.ear.frequencyBinCount);
    this.echo = new DelayNode(ctx, { delayTime: BEAT * 0.75 });
    const back = new GainNode(ctx, { gain: 0.42 });
    this.echo.connect(back).connect(this.echo);
    this.echo.connect(new GainNode(ctx, { gain: 0.5 })).connect(this.out);
    this.noise = new AudioBuffer({ length: ctx.sampleRate / 10, sampleRate: ctx.sampleRate });
    const n = this.noise.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
  }
  voice(type, freq, at, length, volume, to = this.out, slide = 0) {
    const osc = new OscillatorNode(this.ctx, { type, frequency: freq });
    const env = new GainNode(this.ctx, { gain: 0 });
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(volume, at + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, at + length);
    if (slide) osc.frequency.exponentialRampToValueAtTime(slide, at + 0.11);
    osc.connect(env);
    env.connect(to);
    if (to === this.echo) env.connect(this.out);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }
  sixteenth() {
    const { step, next: at } = this;
    const chord = CHORDS[Math.floor(step / 16) % CHORDS.length];
    if (step % 4 === 0) this.voice('sine', 150, at, 0.3, 0.95, this.out, 44);
    if (step % 4 === 2) {
      const src = new AudioBufferSourceNode(this.ctx, { buffer: this.noise });
      const env = new GainNode(this.ctx, { gain: 0.16 });
      env.gain.setValueAtTime(0.16, at);
      env.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
      src.connect(new BiquadFilterNode(this.ctx, { type: 'highpass', frequency: 7000 })).connect(env).connect(this.out);
      src.start(at);
    }
    if ([0, 3, 6, 10, 14].includes(step % 16)) this.voice('triangle', hz(chord[0] - 12), at, 0.28, 0.5);
    if (step % 16 === 0) for (const note of chord) this.voice('sine', hz(note), at, BEAT * 4, 0.09);
    if (step % 2 === 0 || Math.random() < 0.25) {
      const note = chord[Math.floor(Math.random() * chord.length)] + (Math.random() < 0.4 ? 24 : 12);
      this.voice('triangle', hz(note), at, 0.34, 0.2, this.echo);
    }
    this.step++;
    this.next += BEAT / 4;
  }
  /** Громкость полос, от басов к высоким, шаг логарифмический. */
  read() {
    if (!this.ctx) return new Array(BANDS).fill(0);
    this.ear.getByteFrequencyData(this.data);
    const bin = this.ctx.sampleRate / this.ear.fftSize;
    return Array.from({ length: BANDS }, (_, i) => {
      const from = Math.floor((40 * 300 ** (i / BANDS)) / bin);
      const to = Math.max(from + 1, Math.ceil((40 * 300 ** ((i + 1) / BANDS)) / bin));
      let top = 0;
      for (let k = from; k < to; k++) top = Math.max(top, this.data[k]);
      return top / 255;
    });
  }
}
