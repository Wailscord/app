export function resizeWaveform(samples: readonly number[], count: number, fluid: boolean): readonly number[] {
  if (samples.length === count) return samples;
  if (samples.length < count) {
    if (!fluid || !samples.length) return [...samples, ...Array<number>(count - samples.length).fill(0)];
    const scale = (samples.length - 1) / (count - 1);
    return Array.from({ length: count }, (_, i) => {
      const pos = Math.min(samples.length - 1, i * scale);
      const from = Math.floor(pos);
      const next = samples[Math.ceil(pos)];
      return samples[from] + (next - samples[from]) * (pos - from);
    });
  }
  let from = 0;
  const scale = samples.length / count;
  return Array.from({ length: count }, (_, i) => {
    const to = Math.round((i + 1) * scale);
    const size = to - from;
    let sum = 0;
    while (from < to) sum += samples[from++];
    return sum / size;
  });
}

export function voiceWidth(seconds: number) {
  const width = 40 + Math.min(1, Math.max(0, (seconds - 0.5) / 44.5)) * 254;
  return Math.floor((width + 4) / 6) * 6 - 4;
}
