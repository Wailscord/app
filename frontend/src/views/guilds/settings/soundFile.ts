import { toBase64 } from "@/views/composer/toBase64";

const SAMPLE_RATE = 48_000;
const PACKET_MS = 20;
const PACKET_FRAMES = SAMPLE_RATE * PACKET_MS / 1000;
const text = new TextEncoder();
const tags = text.encode("OpusTags\x08\0\0\0Wailscord\0\0\0\0");

function config(numberOfChannels: number): AudioEncoderConfig {
  return {
    codec: "opus",
    sampleRate: SAMPLE_RATE,
    numberOfChannels,
    bitrate: 128_000,
    opus: { format: "opus", frameDuration: PACKET_MS * 1000 },
  };
}

export async function canEncodeSound(): Promise<boolean> {
  if (typeof AudioEncoder !== "function" || typeof AudioData !== "function") return false;
  try {
    const support = await AudioEncoder.isConfigSupported(config(2));
    return support.supported === true;
  } catch {
    return false;
  }
}

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index << 24;
  for (let bit = 0; bit < 8; bit++) crc = (crc << 1) ^ (crc < 0 ? 0x04c11db7 : 0);
  return crc;
});

function page(packet: Uint8Array | EncodedAudioChunk, serial: number, sequence: number, granule: number, flags: number) {
  const segments = Math.floor(packet.byteLength / 255) + 1;
  const bytes = new Uint8Array(27 + segments + packet.byteLength);
  const view = new DataView(bytes.buffer);
  text.encodeInto("OggS", bytes);
  bytes[5] = flags;
  view.setBigUint64(6, BigInt(granule), true);
  view.setUint32(14, serial, true);
  view.setUint32(18, sequence, true);
  bytes[26] = segments;
  bytes.fill(255, 27, 27 + segments - 1);
  bytes[27 + segments - 1] = packet.byteLength % 255;
  const payload = bytes.subarray(27 + segments);
  if (packet instanceof Uint8Array) payload.set(packet);
  else packet.copyTo(payload);

  let crc = 0;
  for (const byte of bytes) crc = (crc << 8) ^ crcTable[(crc >>> 24) ^ byte];
  view.setUint32(22, crc, true);
  return bytes;
}

function opusHead(channels: number, description?: AllowSharedBufferSource) {
  const head = new Uint8Array(19);
  text.encodeInto("OpusHead", head);
  head[8] = 1;
  head[9] = channels;
  const view = new DataView(head.buffer);
  let preSkip = 312;
  if (description && description.byteLength >= head.length) {
    const data = ArrayBuffer.isView(description)
      ? new DataView(description.buffer, description.byteOffset, description.byteLength)
      : new DataView(description);
    preSkip = data.getUint16(10, true);
  }
  view.setUint16(10, preSkip, true);
  view.setUint32(12, SAMPLE_RATE, true);
  return { head, preSkip };
}

function selection(buffer: AudioBuffer, start: number, frames: number) {
  const numberOfFrames = (Math.ceil(frames / PACKET_FRAMES) + 1) * PACKET_FRAMES;
  const data = new Float32Array(numberOfFrames * buffer.numberOfChannels);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    data.set(buffer.getChannelData(channel).subarray(start, start + frames), channel * numberOfFrames);
  }
  return new AudioData({
    format: "f32-planar",
    numberOfChannels: buffer.numberOfChannels,
    sampleRate: SAMPLE_RATE,
    numberOfFrames,
    timestamp: 0,
    data,
    transfer: [data.buffer],
  });
}

export async function encodeSound(buffer: AudioBuffer, startMs: number, endMs: number): Promise<string> {
  const { numberOfChannels, sampleRate } = buffer;
  if (sampleRate !== SAMPLE_RATE || (numberOfChannels !== 1 && numberOfChannels !== 2)) {
    throw new RangeError("Expected mono or stereo audio at 48 kHz");
  }
  const start = Math.round(startMs * sampleRate / 1000);
  const end = Math.round(endMs * sampleRate / 1000);
  if (!(startMs >= 0 && endMs <= startMs + 5000 && end > start && end <= buffer.length)) {
    throw new RangeError("Invalid sound selection");
  }
  return `data:audio/ogg;base64,${await toBase64(await encodeOgg(buffer, start, end - start))}`;
}

export async function encodeOgg(buffer: AudioBuffer, start: number, frames: number): Promise<File> {
  const { numberOfChannels } = buffer;

  const packets: EncodedAudioChunk[] = [];
  let description: AllowSharedBufferSource | undefined;
  let failure: DOMException | undefined;
  const encoder = new AudioEncoder({
    output(packet, metadata) {
      description ??= metadata?.decoderConfig?.description;
      packets.push(packet);
    },
    error(error) { failure = error; },
  });
  try {
    encoder.configure(config(numberOfChannels));
    const audio = selection(buffer, start, frames);
    try {
      encoder.encode(audio);
    } finally {
      audio.close();
    }
    await encoder.flush();
  } catch (cause) {
    throw failure ?? cause;
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }

  const { head, preSkip } = opusHead(numberOfChannels, description);
  const finalGranule = preSkip + frames;
  const count = Math.ceil(finalGranule / PACKET_FRAMES);
  if (packets.length < count) throw new Error("Incomplete Opus audio");
  const serial = crypto.getRandomValues(new Uint32Array(1))[0];
  const pages = [page(head, serial, 0, 0, 2), page(tags, serial, 1, 0, 0)];
  for (let i = 0; i < count; i++) {
    const last = i === count - 1;
    pages.push(page(packets[i], serial, i + 2, last ? finalGranule : (i + 1) * PACKET_FRAMES, last ? 4 : 0));
  }
  return new File(pages, "sound.ogg");
}
