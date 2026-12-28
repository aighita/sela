/* AudioWorklet: mono PCM only, never sends audio to the speakers. */
class HumRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frames = 0;
    this.limit = sampleRate * 30;
  }
  process(inputs) {
    const channels = inputs[0];
    if (!channels?.length || this.frames >= this.limit) return true;
    const length = Math.min(channels[0].length, this.limit - this.frames);
    const mono = new Float32Array(length);
    for (const channel of channels) {
      for (let i = 0; i < length; i++) mono[i] += channel[i] / channels.length;
    }
    this.frames += length;
    this.port.postMessage(mono, [mono.buffer]);
    return true;
  }
}
registerProcessor('hum-recorder', HumRecorder);
