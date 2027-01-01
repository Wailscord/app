import { hslToRgb, hsl } from "@/utils/colorSpace";
import { chunkLottie } from "./chunkLottie";

const CHUNKS = ["81123bf1e2b44856", "07f3c260a1c0facc", "05f88e98148a1ac5", "da9a0916b8d73dc9", "cf8fa17844f21b7f", "2d0027f6ec4e289c",
  "98fba514dd0955f2", "6f494b9871de730b", "ff0e2ef1a73eb643", "6c0fbfd3e432a117", "6f009380d3551388", "03cbd375a5bc7b95",
  "1dc7762e02371130", "1b00bd452d9ff4fc", "9e9885618a5d3f61", "fb3f9ceb41584887", "8f3545abe8548836", "5885be920afa95b1"];

export interface BurstArt {
  seed: string;
  image: string;
  color: string;
}

export function burstIndex(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash << 5) - hash + seed.charCodeAt(i);
  return Math.abs(hash) % CHUNKS.length;
}

function shade(color: string, turn: number) {
  const { hue, saturation, lightness } = hsl(Number.parseInt(color.slice(1), 16));
  const base = hue < 30 ? hue + 30 : hue;
  const level = lightness > .8 ? lightness - .4 : lightness < .2 ? lightness + .15 : lightness;
  const rgb = hslToRgb((base - turn + 360) % 360, saturation, level);
  return [rgb >> 16, (rgb >> 8) & 255, rgb & 255].map((channel) => channel / 255).join(",");
}

export function recolorBurst(animation: string, color: string) {
  return animation.replaceAll("[1,0,0,", `[${shade(color, 120)},`).replaceAll("[0,0,1,", `[${shade(color, 240)},`);
}

async function imageRatio(src: string) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = src;
  await image.decode().catch(() => undefined);
  return image.naturalWidth ? image.naturalHeight / image.naturalWidth : 1;
}

export async function loadBurst({ seed, image, color }: BurstArt) {
  const [animation, ratio] = await Promise.all([chunkLottie(CHUNKS[burstIndex(seed)]), imageRatio(image)]);
  const height = 128 * ratio;
  const sized = ratio === 1 ? animation : animation.replace('"w":128,"h":128', `"w":128,"h":${height}`)
    .replace('"a":{"a":0,"k":[64,64', `"a":{"a":0,"k":[64,${height / 2}`);
  const data: { assets: { p: string }[] } = JSON.parse(recolorBurst(sized, color));
  data.assets[0].p = image;
  return { default: data };
}
