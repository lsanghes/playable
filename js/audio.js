// Reference tone engine — three modes of playback

// Harmonic partials approximating a bowed string timbre
const PARTIALS = [
  { ratio: 1, gain: 0.50 },
  { ratio: 2, gain: 0.28 },
  { ratio: 3, gain: 0.14 },
  { ratio: 4, gain: 0.08 },
  { ratio: 5, gain: 0.04 },
  { ratio: 6, gain: 0.02 },
];

export class ReferenceToneEngine {
  constructor(audioContext) {
    this.ctx = audioContext;
    this.mode = 'simultaneous';
    this.targetFreq = null;
    this.activeOscs = [];
    this.activeGain = null;
    this.lastPingNote = null;
    this.lastPingTime = 0;
  }

  // Build a string-like voice: harmonics + low-pass filter -> masterGain
  _buildVoice(freq, masterGain) {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 3200;
    filter.Q.value = 0.8;
    filter.connect(masterGain);

    const oscs = PARTIALS.map(({ ratio, gain }) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq * ratio;
      g.gain.value = gain;
      osc.connect(g);
      g.connect(filter);
      return osc;
    });

    return oscs;
  }

  setMode(mode) {
    this.stopAll();
    this.mode = mode;
  }

  setTargetNote(frequency) {
    this.targetFreq = frequency;
    if (this.mode === 'simultaneous' && this.activeOscs.length) {
      const t = this.ctx.currentTime;
      this.activeOscs.forEach((osc, i) => {
        osc.frequency.setValueAtTime(frequency * PARTIALS[i].ratio, t);
      });
    }
  }

  startSimultaneous() {
    if (!this.targetFreq) return;
    this.stopAll();
    const masterGain = this.ctx.createGain();
    masterGain.gain.setValueAtTime(0.15, this.ctx.currentTime);
    masterGain.connect(this.ctx.destination);
    const oscs = this._buildVoice(this.targetFreq, masterGain);
    oscs.forEach(o => o.start());
    this.activeOscs = oscs;
    this.activeGain = masterGain;
  }

  stopSimultaneous() {
    this._fadeAndStop();
  }

  triggerPing(frequency) {
    const freq = frequency || this.targetFreq;
    if (!freq) return;

    // Debounce: don't re-ping the same note within 500ms
    const noteRound = Math.round(12 * Math.log2(freq / 440));
    const now = performance.now();
    if (noteRound === this.lastPingNote && now - this.lastPingTime < 500) return;
    this.lastPingNote = noteRound;
    this.lastPingTime = now;

    const masterGain = this.ctx.createGain();
    masterGain.connect(this.ctx.destination);
    const t = this.ctx.currentTime;
    masterGain.gain.setValueAtTime(0, t);
    masterGain.gain.linearRampToValueAtTime(0.22, t + 0.012);
    masterGain.gain.setValueAtTime(0.22, t + 0.08);
    masterGain.gain.linearRampToValueAtTime(0, t + 0.18);

    const oscs = this._buildVoice(freq, masterGain);
    oscs.forEach(o => { o.start(t); o.stop(t + 0.22); });
  }

  startDrone(frequency) {
    const freq = frequency || this.targetFreq;
    if (!freq) return;
    this.stopAll();
    const masterGain = this.ctx.createGain();
    masterGain.gain.setValueAtTime(0, this.ctx.currentTime);
    masterGain.gain.linearRampToValueAtTime(0.18, this.ctx.currentTime + 0.08);
    masterGain.connect(this.ctx.destination);
    const oscs = this._buildVoice(freq, masterGain);
    oscs.forEach(o => o.start());
    this.activeOscs = oscs;
    this.activeGain = masterGain;
    this.targetFreq = freq;
  }

  _fadeAndStop() {
    if (this.activeGain) {
      const now = this.ctx.currentTime;
      try {
        this.activeGain.gain.setValueAtTime(this.activeGain.gain.value, now);
        this.activeGain.gain.linearRampToValueAtTime(0, now + 0.06);
      } catch (e) {}
      const oscs = this.activeOscs;
      setTimeout(() => { oscs.forEach(o => { try { o.stop(); } catch (e) {} }); }, 100);
    }
    this.activeOscs = [];
    this.activeGain = null;
  }

  stopAll() {
    this._fadeAndStop();
  }
}
