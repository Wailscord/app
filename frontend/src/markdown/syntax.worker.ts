import { tokenize, type SyntaxRequest } from "./syntax";

self.onmessage = async ({ data }: MessageEvent<SyntaxRequest>) => {
  try {
    self.postMessage(await tokenize(data));
  } catch {
    self.postMessage(null);
  }
};
