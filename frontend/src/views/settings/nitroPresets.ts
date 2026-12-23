import type { MessageKey } from "@/i18n";
import type { NameStyle } from "@/utils/displayNameOptions";
import type { ProfileTheme } from "@/utils/profileColors";

export interface NitroPreset { name: MessageKey; alt: MessageKey; theme: ProfileTheme; decoration?: string; style: NameStyle; header: string; banner: string; still: string }
const art = (hash: string) => `https://cdn.discordapp.com/assets/content/${hash}`;

export const nitroPresets: readonly NitroPreset[] = [
  { name: "TFc+iF", alt: "8Q9iXo", theme: [752280, 9215590], decoration: "1144059132517826601", style: { font_id: 4, effect_id: 5, colors: [959694] },
    header: art("40a2cdb8aa21896b989e8f90dfeb07664e730efea916d8f2da4cf80a5bf4e561.png"), banner: art("7f64544be702b2be6c8a06404ba7640492c9f681d5dca4d259203c2e261768fd.gif"),
    still: art("d906b2491d319e499d2d82d3a8e49ebff4d5c5c08fd1bf9ac1ef5d5ca243d3f1.png") },
  { name: "4g+5bq", alt: "y6WngK", theme: [1967991, 742532], style: { font_id: 8, effect_id: 3, colors: [2949343] },
    header: art("715a793e719371702a7b6d82742d0d3bfb2199ae54109798c3430ac73a1ffbcb.png"), banner: art("94a7319b29322a23ced6f5ed6b7021f57410d258a8da26380805f983ee828922.gif"),
    still: art("033a9e3a650f826b83d8c8a5413a23c85182d56221dd21c0fdf5269a4c60aa9f.png") },
  { name: "ycg1xj", alt: "bwRnYf", theme: [0, 4458504], decoration: "1144058522808614923", style: { font_id: 7, effect_id: 4, colors: [0xff0000] },
    header: art("ccbb01dbfb3ba764d94715bb65dbb00d61fa7edc32d6a6973199781ba1e2a02a.png"), banner: art("bb0cce9167be90490426d15e620f76a4808a5336bd90287a694906b727ce72d7.gif"),
    still: art("0289fe720d19eff17394700987549a1f669eeec9b3a43e79ee730bd6e114f82e.png") },
  { name: "9WLHvr", alt: "emZXBr", theme: [5123751, 590625], decoration: "1144058844004233369", style: { font_id: 3, effect_id: 4, colors: [3343795] },
    header: art("a50ef82c03a9cca459b0112b2f2d0265569ab80213093e79c42e14ef43c6d56c.png"), banner: art("b790b270feea90d345aba62f7c3fff9957659a38234ad6287e48654d537df4a6.gif"),
    still: art("27da67ecfa79217c4cce539d67600a07d47f7cfb6c48c1bebff5451e48861fcf.png") },
  { name: "UdNuqi", alt: "si7znt", theme: [6094952, 1007678], style: { font_id: 6, effect_id: 3, colors: [28737] },
    header: art("ae7fffcb9936e5e94291237db9a70306d696f967dff2ecaadc6601cee261e021.png"), banner: art("7e2098e376c104d5f03837013e243a21338970801c723fff9b2d5e2247afb411.gif"),
    still: art("b335c62eed1dc6782f2309e9692df3be8514ffa986a46d094b0371e4bdbca901.png") },
];

export function shuffledPreset(current?: NitroPreset, random = Math.random): NitroPreset {
  const others = nitroPresets.filter((preset) => preset !== current);
  return others[Math.floor(random() * others.length)];
}
