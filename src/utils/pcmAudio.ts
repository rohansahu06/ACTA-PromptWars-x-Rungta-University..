export const TARGET_INPUT_SAMPLE_RATE = 16000;
export const OUTPUT_SAMPLE_RATE = 24000;
export const WAVEFORM_BARS = 24;

/**
 * Box-filtered downsampler to 16kHz mono so voice consonants remain clear
 * regardless of whether the hardware runs at 44.1kHz, 48kHz, or 96kHz.
 */
export function downsampleTo16k(input: Float32Array, sourceRate: number): Float32Array {
  if (sourceRate === TARGET_INPUT_SAMPLE_RATE) return input;
  const ratio = sourceRate / TARGET_INPUT_SAMPLE_RATE;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const result = new Float32Array(outputLength);

  if (ratio > 1) {
    for (let i = 0; i < outputLength; i += 1) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let sum = 0;
      for (let j = start; j < end; j += 1) {
        sum += input[j];
      }
      result[i] = sum / (end - start);
    }
    return result;
  }

  for (let i = 0; i < outputLength; i += 1) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    result[i] = s0 + (s1 - s0) * frac;
  }
  return result;
}

export function floatToPcm16Base64(floatSamples: Float32Array): string {
  const int16 = new Int16Array(floatSamples.length);
  for (let i = 0; i < floatSamples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, floatSamples[i]));
    int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i += 1) {
    float32[i] = int16[i] / 0x8000;
  }
  return float32;
}

export const WORKLET_PROCESSOR_SOURCE = `
class ActaMicProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._bufferSize = Math.max(1024, Math.round(sampleRate * 0.08));
    this._buffer = new Float32Array(this._bufferSize);
    this._offset = 0;
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channel = input[0];
    let idx = 0;
    while (idx < channel.length) {
      const remaining = this._bufferSize - this._offset;
      const copyCount = Math.min(remaining, channel.length - idx);
      this._buffer.set(channel.subarray(idx, idx + copyCount), this._offset);
      this._offset += copyCount;
      idx += copyCount;
      if (this._offset >= this._bufferSize) {
        const chunk = this._buffer.slice();
        this.port.postMessage(chunk, [chunk.buffer]);
        this._offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('acta-mic-processor', ActaMicProcessor);
`;

export function createOutputAudioContext(): AudioContext {
  try {
    return new AudioContext({ sampleRate: OUTPUT_SAMPLE_RATE });
  } catch {
    return new AudioContext();
  }
}
