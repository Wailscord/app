import { proxied } from "@/platform/native";

const START = "JSON.parse('";
const texts = new Map<string, Promise<string>>();

export function embeddedJSON(source: string) {
  const from = source.indexOf(START), to = source.lastIndexOf("')");
  if (from < 0 || to < from) throw new Error("This Discord asset has no animation.");
  return source.slice(from + START.length, to).replaceAll(/\\(['\\])/g, "$1");
}

async function download(chunk: string) {
  const response = await fetch(proxied(`https://discord.com/assets/${chunk}.js`) ?? "");
  if (!response.ok) throw new Error(`Discord returned ${response.status} for an animation.`);
  return embeddedJSON(await response.text());
}

export function chunkLottie(chunk: string): Promise<string> {
  let text = texts.get(chunk);
  if (!text) {
    text = download(chunk);
    text.catch(() => texts.delete(chunk));
    texts.set(chunk, text);
  }
  return text;
}
