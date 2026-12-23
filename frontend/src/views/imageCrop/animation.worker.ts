import { cropGif } from "./gif";
import { outputSize, type CropArea, type CropKind } from "./geometry";
import { cropWebP } from "./webp";

interface Request {
  file: File;
  area: CropArea;
  kind?: CropKind;
  size?: { width: number; height: number };
  webp: boolean;
}

function resizedGif(bytes: Uint8Array, area: CropArea, size: { width: number; height: number }, compress: boolean) {
  for (let attempt = 0; ; attempt++) {
    try {
      return { output: new Blob([cropGif(bytes, area, size)], { type: "image/gif" }), compressed: attempt > 0 };
    } catch (reason) {
      if (!compress || !(reason instanceof RangeError) || attempt >= 4) throw reason;
      size = { width: Math.max(1, Math.floor(size.width * 0.75)), height: Math.max(1, Math.floor(size.height * 0.75)) };
    }
  }
}

self.onmessage = async ({ data: { file, area, kind = "avatar", size: exact, webp } }: MessageEvent<Request>) => {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const size = exact ?? outputSize(area, kind);
    const { output, compressed } = webp ? { output: await cropWebP(bytes, area, size), compressed: false }
      : resizedGif(bytes, area, size, !exact && (kind === "avatar" || kind === "banner"));
    const reader = new FileReader();
    reader.onerror = () => self.postMessage({ tooLarge: false });
    reader.onload = () => self.postMessage({ result: reader.result, compressed });
    reader.readAsDataURL(output);
  } catch (reason) {
    self.postMessage({ tooLarge: reason instanceof RangeError });
  }
};
