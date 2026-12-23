import type { GameAsset } from "@/discord/games";
import { discordMediaURL } from "@/utils/externalURL";
import { gameAssetURL } from "@/views/gameProfile/media";

export function boardGameAsset(id: string, asset: GameAsset | undefined, size: number) {
  if (!asset || (asset.type === "url" ? !discordMediaURL(asset.value) : !/^[\w-]+$/.test(asset.value))) return;
  return gameAssetURL(id, asset, size);
}
