const PCM16_MAX = 32_767;

export function pcmToBase64(pcm: Uint8Array): string {
    let binary = "";
    const STEP = 32_768;
    for (let at = 0; at < pcm.length; at += STEP) {
        binary += String.fromCodePoint(...pcm.subarray(at, at + STEP));
    }
    return btoa(binary);
}

export function resample(samples: Float32Array, from: number, to: number): Float32Array {
    if (from === to) {
        return samples;
    }
    const ratio = from / to;
    const out = new Float32Array(Math.floor(samples.length / ratio));
    for (let at = 0; at < out.length; at += 1) {
        const position = at * ratio;
        const low = Math.floor(position);
        const high = Math.min(low + 1, samples.length - 1);
        out[at] = (samples[low] ?? 0) + ((samples[high] ?? 0) - (samples[low] ?? 0)) * (position - low);
    }
    return out;
}

export function toPcm16(samples: Float32Array) {
    const pcm = new Int16Array(samples.length);
    let energy = 0;
    for (let at = 0; at < samples.length; at += 1) {
        const clamped = Math.max(-1, Math.min(1, samples[at] ?? 0));
        energy += clamped * clamped;
        pcm[at] = Math.round(clamped * PCM16_MAX);
    }
    return { pcm: new Uint8Array(pcm.buffer), rms: Math.sqrt(energy / Math.max(1, samples.length)) };
}
