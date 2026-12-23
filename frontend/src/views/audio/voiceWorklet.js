class VoiceInput extends AudioWorkletProcessor {
  frameSize = sampleRate / 50;
  used = 0;
  energy = 0;
  hangover = 0;
  pending = 0;
  run = 0;
  stopped = false;

  constructor({ processorOptions }) {
    super();
    this.listen = processorOptions.listen;
    this.stereo = processorOptions.stereo;
    this.samples = new Float32Array(this.frameSize * (this.stereo ? 2 : 1));
    this.gated = !this.stereo && !processorOptions.pushToTalk;
    if (this.gated) {
      this.setSensitivity(processorOptions);
      if (processorOptions.detectInput) this.resetDetection(0);
    }
    this.port.onmessage = ({ data }) => {
      if (data === "stop") this.stopped = true;
      else if (data === "ready") this.pending--;
      else if (data.resetDetection != null) this.resetDetection(data.resetDetection);
      else this.setSensitivity(data);
    };
  }

  resetDetection(generation) {
    this.generation = generation;
    this.silent = 0;
    this.audible = 0;
    this.warned = false;
  }

  detectInput() {
    if (this.energy > 0) {
      this.silent = 0;
      if (++this.audible !== 75) return;
      this.port.postMessage({ detected: true, generation: this.generation });
      this.generation = undefined;
    } else {
      this.audible = 0;
      if (this.warned || ++this.silent !== 250) return;
      this.warned = true;
      this.port.postMessage({ detected: false, generation: this.generation });
    }
  }

  setSensitivity({ autoThreshold, threshold }) {
    this.autoThreshold = autoThreshold;
    const db = autoThreshold ? -50 : Math.max(-100, Math.min(0, threshold));
    this.threshold = Math.fround(10 ** (db / 20));
    this.hangover = 0;
    this.used = 0;
    this.energy = 0;
  }

  voiced() {
    const rms = Math.fround(Math.sqrt(this.energy / this.used));
    const voiced = rms >= this.threshold;
    if (this.autoThreshold) {
      const target = Math.max(0.001, Math.min(0.02, rms * 3));
      this.threshold += (target - this.threshold) * (voiced ? 0.01 : 0.1);
    }
    return voiced;
  }

  process(inputs) {
    if (this.stopped) return false;
    const input = inputs[0][0];
    if (!input) return true;
    const right = inputs[0][1] ?? input;
    for (let i = 0; i < input.length; i++) {
      const sample = input[i];
      this.samples[this.used++] = sample;
      if (this.stereo) this.samples[this.used++] = right[i];
      if (this.gated) this.energy += sample * sample;
      if (this.used !== this.samples.length) continue;

      if (this.generation != null) this.detectInput();
      const voiced = !this.gated || this.voiced();
      if (this.listen) {
        this.run = voiced ? this.run + 1 : 0;
        if (this.run === 10) {
          this.run = 0;
          this.port.postMessage({ voiced: true });
        }
        this.energy = 0;
        this.used = 0;
        continue;
      }
      if ((voiced || this.hangover > 0) && this.pending < 3) {
        this.pending++;
        const samples = this.samples;
        const start = currentFrame + i + 1 - this.frameSize;
        this.port.postMessage({ samples, start }, [samples.buffer]);
        this.samples = new Float32Array(this.used);
      }
      this.hangover = voiced ? 10 : Math.max(0, this.hangover - 1);
      this.energy = 0;
      this.used = 0;
    }
    return true;
  }
}

registerProcessor("voice-input", VoiceInput);

class StreamAttenuation extends AudioWorkletProcessor {
  gain = 1;
  stopped = false;
  attack = Math.exp(-1 / (sampleRate * .01));
  release = Math.exp(-1 / (sampleRate * .2));

  constructor({ processorOptions }) {
    super();
    this.configure(processorOptions.strength);
    this.port.onmessage = ({ data }) => {
      if (data === "stop") this.stopped = true;
      else this.configure(data);
    };
  }

  configure(strength) {
    this.enabled = strength != null;
    const remaining = 1 - Math.min(100, Math.max(0, strength)) / 100;
    this.threshold = 10 ** ((-40 + 15 * remaining) / 10);
    const ratio = 1 / 15 + (.8 - 1 / 15) * remaining;
    this.exponent = (1 - ratio) / 2;
  }

  target(voice) {
    if (!voice) return 1;
    let power = 0;
    for (let i = 0; i < voice.length; i++) power += voice[i] * voice[i];
    power /= voice.length;
    return power > this.threshold ? (this.threshold / power) ** this.exponent : 1;
  }

  process(inputs, outputs) {
    if (this.stopped) return false;
    const left = inputs[0][0];
    if (!left) {
      this.gain = 1;
      return true;
    }
    const right = inputs[0][1] ?? left;
    const out = outputs[0];
    const target = this.enabled ? this.target(inputs[1][0]) : 1;
    if (!this.enabled || (target === 1 && this.gain > .99999)) {
      this.gain = 1;
      out[0].set(left);
      out[1].set(right);
      return true;
    }
    const smoothing = target < this.gain ? this.attack : this.release;
    let gain = this.gain;
    for (let i = 0; i < left.length; i++) {
      gain = target + (gain - target) * smoothing;
      out[0][i] = left[i] * gain;
      out[1][i] = right[i] * gain;
    }
    this.gain = gain;
    return true;
  }
}

registerProcessor("stream-attenuation", StreamAttenuation);
