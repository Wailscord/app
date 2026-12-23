import { proxied } from "@/platform/native";
import { cdnSize } from "@/utils";
import type { GameAsset } from "@/discord/games";


export function gameAssetURL(id: string, asset?: GameAsset, size = 512): string | undefined {
    if (!asset) return;
    if (asset.type === "hash") return proxied(`https://cdn.discordapp.com/app-icons/${id}/${asset.value}.webp?size=${cdnSize(size * (globalThis.devicePixelRatio ?? 1))}&keep_aspect_ratio=true`);
    if (asset.type === "url") {
        try { if (new URL(asset.value).protocol === "https:") return proxied(asset.value); } catch { return; }
    }
}
