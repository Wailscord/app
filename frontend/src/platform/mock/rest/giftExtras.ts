import emojiAssets from "@/markdown/emoji/assets.json";
import { notFound, ok, type Route } from "./core";

function tier(key: string, threshold: number, art: keyof typeof emojiAssets) {
  return { key, name: key, requirements: [{ threshold }], simple_icon_url: `https://cdn.discordapp.com/assets/${emojiAssets[art]}.svg` };
}

export const giftExtraRoutes: Route[] = [{
  method: "GET", pattern: /^\/users\/@me\/badges\/17$/,
  handler: () => new URLSearchParams(globalThis.location?.search).get("gifts") === "extras" ? ok({
    badge_id: 17, current_tier: "Silver", next_tier: "Gold", progress: [{ current: 7, threshold: 10 }],
    tiers: [tier("Bronze", 1, "1f380"), tier("Silver", 5, "1f381"), tier("Gold", 10, "1f3c6"), tier("Diamond", 25, "1f48e")],
  }) : notFound("Badge"),
}];
