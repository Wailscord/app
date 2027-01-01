import { auras, bases, hats, outfits, textures, wearables, type TextureName } from "./sceneAssets";
import type { Page } from "./flow";
import type { Character } from "./types";

export type Stage = "idle" | "introduction" | "face" | "outfit" | "hat" | "shoes" | "wearable" | "aura" | "finalize" | "exit";

const chapters: Record<Stage, number> = { idle: 0, introduction: 1, face: 2, outfit: 3, hat: 4, shoes: 5, wearable: 6, aura: 7, finalize: 8, exit: 9 };
const wireframe = "tex_wireframe_spritesheet";
const swappedIn = /^tex_(aura|base_\d+|outfit)_/;
const byId = /^tex_(headwear|shoes|wearable|face)_(\d+)_/;
const byFace = /^tex_face_([a-z]+)_/i;
const mobileLayout = /^tex_env_.*mobile/i;
const faces = ["chill", "crybaby", "bored", "lockedin", "smitten", "confused", "anxious", "sparkle", "rage", "sus", "spellbound", "spooked",
  "freefall", "possessed", "awkward"];
const names = Object.keys(textures) as TextureName[];

export interface SceneState {
  numbers: Record<string, number>;
  images: Record<string, TextureName>;
  parts: Set<TextureName>;
}

export function sceneStage(page: Page): Stage | undefined {
  if (page.kind === "introduction") return "introduction";
  if (page.kind === "edit" && page.trait !== "base") return page.trait;
}

export function sceneState(stage: Stage, { base, face, outfit, hat, shoes, wearable, aura }: Character): SceneState {
  const [outfitID, outfitTexture] = outfits[outfit];
  const ids = { faceID: face, shoesID: shoes, headwearID: hats[hat], wearableID: wearables[wearable], outfitID };
  const traits: Record<string, number> = { face, shoes, headwear: ids.headwearID, wearable: ids.wearableID };
  const images: Record<string, TextureName> = { auraImage: auras[aura], baseColorImage: bases[base] };
  for (let id = 1; id <= 14; id++) images[`outfit${String(id).padStart(2, "0")}Image`] = id === outfitID ? outfitTexture : "tex_none";
  const parts = new Set(names.filter((name) => {
    if (swappedIn.test(name) || mobileLayout.test(name)) return false;
    if (name === wireframe) return stage === "introduction" || stage === "finalize" || stage === "exit";
    const numbered = byId.exec(name);
    if (numbered) return traits[numbered[1]] === Number(numbered[2]);
    const named = byFace.exec(name);
    return !named || faces.indexOf(named[1].toLowerCase()) + 1 === face;
  }));
  return { numbers: { ...ids, chapterID: chapters[stage], mobileLift: 0, gradientLeftPosition: 100, gradientLeftOpacity: 100,
    gradientRightOpacity: 0, gradientRightPosition: 0, gradientTopOpacity: 0, gradientTopPosition: 0, gradientBottomOpacity: 0, gradientBottomPosition: 0 }, images, parts };
}

const scales = [1, 1.25, 1.5, 1.75, 2, 3, 4, 5];
const sheets: Record<string, readonly [columns: number, rows: number]> = {
  tex_wireframe_spritesheet: [12, 6], tex_wearable_10_sword_spritesheet: [5, 4],
  tex_wearable_11_deviantTail_smoke_active_spritesheet: [6, 8], tex_wearable_11_deviantTail_smoke_idle_spritesheet: [6, 8],
};

export function textureScale(width: number, height: number, density: number) {
  const needed = Math.max(width / 960, height / 540) * density;
  return scales.find((scale) => scale >= needed) ?? 5;
}

export function textureURL(name: TextureName, scale: number): string {
  const [hash, , width, height, baseWidth]: readonly [string, number, number, number, number?] = textures[name];
  const url = `https://cdn.discordapp.com/assets/content/${hash}.webp`;
  if (!baseWidth) return url;
  const limit = 4096 / Math.max(width, height);
  const ratio = Math.min(scale * baseWidth / width, limit);
  if (ratio >= 1 || (limit >= 1 && scale >= Math.round(width / baseWidth))) return url;
  const [columns, rows] = sheets[name] ?? (name.startsWith("tex_aura_") ? [5, 5] : [1, 1]);
  return `${url}?width=${columns * Math.round(width / columns * ratio)}&height=${rows * Math.round(height / rows * ratio)}`;
}
