// YIN pitch detection algorithm for string instruments

export class PitchDetector {
  constructor(audioContext) {
    this.audioContext = audioContext;
    this.analyser = audioContext.createAnalyser();
    this.analyser.fftSize = 4096;
    this.buffer = new Float32Array(this.analyser.fftSize);
    this.stream = null;
    this.source = null;
    this._history = []; // frequency history for median smoothing
  }

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    this.source = this.audioContext.createMediaStreamSource(this.stream);
    this.source.connect(this.analyser);
    this._history = [];
  }

  stop() {
    if (this.source) {
      this.source.disconnect();
      this.source = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this._history = [];
  }

  detect() {
    this.analyser.getFloatTimeDomainData(this.buffer);

    let rms = 0;
    for (let i = 0; i < this.buffer.length; i++) {
      rms += this.buffer[i] * this.buffer[i];
    }
    rms = Math.sqrt(rms / this.buffer.length);
    if (rms < 0.01) {
      this._history = [];
      return null;
    }

    const result = this._yin(this.buffer, this.audioContext.sampleRate);
    if (!result) {
      this._history = [];
      return null;
    }

    // Median of last 3 detections suppresses single-frame harmonic jumps
    this._history.push(result.frequency);
    if (this._history.length > 3) this._history.shift();
    const sorted = [...this._history].sort((a, b) => a - b);
    const smoothedFreq = sorted[Math.floor(sorted.length / 2)];

    return { frequency: smoothedFreq, confidence: result.confidence };
  }

  _yin(buffer, sampleRate) {
    const halfLen = Math.floor(buffer.length / 2);
    const threshold = 0.15;

    // Step 1: Difference function
    const diff = new Float32Array(halfLen);
    for (let tau = 0; tau < halfLen; tau++) {
      let sum = 0;
      for (let i = 0; i < halfLen; i++) {
        const delta = buffer[i] - buffer[i + tau];
        sum += delta * delta;
      }
      diff[tau] = sum;
    }

    // Step 2: Cumulative mean normalized difference
    const cmndf = new Float32Array(halfLen);
    cmndf[0] = 1;
    let runningSum = 0;
    for (let tau = 1; tau < halfLen; tau++) {
      runningSum += diff[tau];
      cmndf[tau] = diff[tau] / (runningSum / tau);
    }

    // Step 3: Absolute threshold — first tau below threshold
    let tauEstimate = -1;
    for (let tau = 2; tau < halfLen; tau++) {
      if (cmndf[tau] < threshold) {
        while (tau + 1 < halfLen && cmndf[tau + 1] < cmndf[tau]) {
          tau++;
        }
        tauEstimate = tau;
        break;
      }
    }

    if (tauEstimate === -1) return null;

    // Step 4: Parabolic interpolation for sub-sample accuracy
    let betterTau = tauEstimate;
    if (tauEstimate > 0 && tauEstimate < halfLen - 1) {
      const s0 = cmndf[tauEstimate - 1];
      const s1 = cmndf[tauEstimate];
      const s2 = cmndf[tauEstimate + 1];
      const shift = (s2 - s0) / (2 * (2 * s1 - s2 - s0));
      if (isFinite(shift) && Math.abs(shift) < 1) {
        betterTau = tauEstimate + shift;
      }
    }

    const frequency = sampleRate / betterTau;
    const confidence = 1 - cmndf[tauEstimate];

    // String instruments: C2 (65Hz) to ~C6 (1047Hz)
    if (frequency < 60 || frequency > 1100) return null;

    return { frequency, confidence };
  }
}
