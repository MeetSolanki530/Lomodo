// Hands the microphone over in blocks of a twentieth of a second. Runs beside the page (src/lib/call/sound.ts).
registerProcessor('microphone', class extends AudioWorkletProcessor {
  block = new Float32Array(sampleRate / 20);
  filled = 0;
  process([[samples]]) {
    for (const sample of samples ?? []) {
      this.block[this.filled++] = sample;
      if (this.filled < this.block.length) continue;
      this.port.postMessage(this.block.slice());
      this.filled = 0;
    }
    return true;
  }
});
