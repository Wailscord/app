import { detectImageType, readImageData } from "@/utils/imageType";

export const backgroundTypes = ["image/png", "image/jpeg", "image/gif", "video/mp4"];

async function mp4Header(file: File) {
  const header = new DataView(await file.slice(0, 16).arrayBuffer());
  if (header.byteLength < 16) return false;
  const size = header.getUint32(0);
  const brand = String.fromCharCode(...new Uint8Array(header.buffer, 8, 4));
  return size >= 16 && size < file.size && size % 4 === 0 && header.getUint32(4) === 0x66747970 &&
    /^(?:isom|iso[2-9]|mp4[12]|avc1|M4V |dash|MSNV)$/.test(brand);
}

export async function backgroundType(file: File) {
  if (file.size > 10 * 1024 * 1024) throw new RangeError("Background too large");
  const unknown = !file.type || file.type === "application/octet-stream";
  if (!unknown && !backgroundTypes.includes(file.type)) return;
  const type = await detectImageType(file) ?? (await mp4Header(file) ? "video/mp4" : undefined);
  if (!type || !backgroundTypes.includes(type) || !unknown && file.type !== type) return;
  return type;
}

async function readVideo(file: Blob, signal: AbortSignal) {
  const video = document.createElement("video");
  const url = URL.createObjectURL(file);
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
  const reader = new FileReader();
  try {
    await new Promise<void>((resolve, reject) => {
      deadline.throwIfAborted();
      deadline.onabort = () => reject(deadline.reason);
      video.onerror = () => reject(new Error("Invalid MP4"));
      video.onloadeddata = () => {
        if (video.videoWidth && video.videoHeight) resolve();
        else reject(new Error("Missing video track"));
      };
      video.preload = "auto";
      video.src = url;
    });
    return await new Promise<string>((resolve, reject) => {
      deadline.throwIfAborted();
      deadline.onabort = () => reader.abort();
      reader.onabort = () => reject(deadline.reason);
      reader.onerror = () => reject(reader.error);
      reader.onload = () => resolve(reader.result as string);
      reader.readAsDataURL(file);
    });
  } finally {
    deadline.onabort = null;
    video.onerror = video.onloadeddata = null;
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export async function readBackground(file: File, signal: AbortSignal) {
  const type = await backgroundType(file);
  signal.throwIfAborted();
  if (!type) throw new Error("Unsupported background");
  if (type === "video/mp4") {
    const video = file.type === type ? file : file.slice(0, file.size, type);
    return { video: true, source: await readVideo(video, signal) };
  }
  return { video: false, source: await readImageData(file, type) };
}
