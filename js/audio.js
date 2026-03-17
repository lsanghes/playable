// Reference tone engine — three modes of playback

export class ReferenceToneEngine {
  constructor(audioContext) {
    this.ctx = audioContext;
    this.mode = 'simultaneous';
    this.targetFreq = null;
    this.activeOsc = null;
    this.activeGain = null;
    this.lastPingNote = null;
    this.lastPingTime = 0;
  }

  setMode(mode) {
    this.stopAll();
    this.mode = mode;
  }

  setTargetNote(frequency) {
    this.targetFreq = frequency;
    if (this.mode === 'simultaneous' && this.activeOsc) {
      this.activeOsc.frequency.setValueAtTime(frequency, this.ctx.currentTime);
    }
  }

  startSimultaneous() {
    if (!this.targetFreq) return;
    this.stopAll();
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(this.targetFreq, this.ctx.currentTime);
    gain.gain.setValueAtTime(0.15, this.ctx.currentTime);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    this.activeOsc = osc;
    this.activeGain = gain;
  }

  stopSimultaneous() {
    if (this.activeGain) {
      const now = this.ctx.currentTime;
      this.activeGain.gain.setValueAtTime(this.activeGain.gain.value, now);
      this.activeGain.gain.linearRampToValueAtTime(0, now + 0.05);
      const osc = this.activeOsc;
      setTimeout(() => { try { osc.stop(); } catch (e) {} }, 80);
      this.activeOsc = null;
      this.activeGain = null;
    }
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

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
    const t = this.ctx.currentTime;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.2, t + 0.01);
    gain.gain.setValueAtTime(0.2, t + 0.09);
    gain.gain.linearRampToValueAtTime(0, t + 0.1);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  startDrone(frequency) {
    const freq = frequency || this.targetFreq;
    if (!freq) return;
    this.stopAll();
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
    gain.gain.setValueAtTime(0, this.ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.2, this.ctx.currentTime + 0.05);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    this.activeOsc = osc;
    this.activeGain = gain;
    this.targetFreq = freq;
  }

  stopAll() {
    if (this.activeGain) {
      const now = this.ctx.currentTime;
      try {
        this.activeGain.gain.setValueAtTime(this.activeGain.gain.value, now);
        this.activeGain.gain.linearRampToValueAtTime(0, now + 0.05);
      } catch (e) {}
      const osc = this.activeOsc;
      setTimeout(() => { try { osc.stop(); } catch (e) {} }, 80);
    }
    this.activeOsc = null;
    this.activeGain = null;
  }
}
