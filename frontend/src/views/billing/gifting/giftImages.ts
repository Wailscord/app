import { assetURL } from "@/utils/cdn";

export const giftStyles: readonly number[] = [4, 5, 6, 7];

export const GIFT_HELP = "https://support.discord.com/hc/articles/360020776291";

const icons: Record<string, string> = {
  "590663762298667008": "2dee6e01eeecffcf.svg",
  "978380684370378762": "c47cde3effbffb30.svg",
  "521846918637420545": "5b41410c522dfd57.svg",
  "521847234246082599": "0a42f21f13b4957e.svg",
  "521842865731534868": "0a42f21f13b4957e.svg",
};

export function giftIcon(skuId: string) {
  const file = icons[skuId];
  if (file) return assetURL(file);
}
