import { t } from "@/i18n";
import { decodeSound } from "@/views/audio/soundPreview";

const audioTypes = new Set(["audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/ogg", "application/ogg", "audio/opus", "audio/x-opus+ogg", "video/mp4"]);
const extensions = [".mp3", ".wav", ".ogg", ".opus", ".x-wav", ".mp4"];
export const soundFileAccept = extensions.join(",");

export interface SoundClip {
  buffer: AudioBuffer;
  duration: number;
  bars: Float32Array;
  maxVolume: number;
}

export function waveform(data: Float32Array) {
  const count = Math.min(196, data.length);
  const bars = new Float32Array(count);
  let peak = 0;
  for (let i = 0, start = 0; i < count; i++) {
    const end = Math.floor((i + 1) * data.length / count);
    let total = 0;
    for (let j = start; j < end; j++) total += Math.abs(data[j]);
    bars[i] = total / (end - start);
    peak = Math.max(peak, bars[i]);
    start = end;
  }
  const loudness = bars.slice().sort()[Math.floor(count * 0.95)];
  if (peak) for (let i = 0; i < count; i++) bars[i] /= peak;
  return { bars, maxVolume: loudness > 0.3 ? 0.3 / loudness : 1 };
}

export async function loadClip(source: string | File, signal: AbortSignal): Promise<SoundClip> {
  if (typeof source !== "string" && !audioTypes.has(source.type)) {
    const unknown = !source.type || source.type === "application/octet-stream";
    const name = source.name.toLowerCase();
    if (!unknown || !extensions.some((ext) => name.endsWith(ext))) {
      throw new Error(t("2y3xGU", { fileType: source.type || source.name }));
    }
  }
  const buffer = await decodeSound(source, signal);
  signal.throwIfAborted();
  return { buffer, duration: Math.floor(buffer.duration * 1000), ...waveform(buffer.getChannelData(0)) };
}
