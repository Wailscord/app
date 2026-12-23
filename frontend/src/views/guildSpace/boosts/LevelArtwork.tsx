import { RiveArtwork } from "@/components/common/RiveArtwork";

const levelArt = {
  1: { artboard: "Gem L1", src: "https://cdn.discordapp.com/assets/content/43b5fa41a3e3cada2b5bb7dfdc456d22a834d01c2947ffc986b4996ee40c063b.riv" },
  2: { artboard: "Gem L2", src: "https://cdn.discordapp.com/assets/content/f6be7075b3756dfb89ce77617b82d7a9a863a31483e03dfedb07377038197910.riv" },
  3: { artboard: "Gem L3", src: "https://cdn.discordapp.com/assets/content/3f8d8cb2278b39eb8975ff5c252ed36a67addd54ae228a2b0d34691ddffa9104.riv" },
};
export function LevelArtwork({ level, reducedMotion }: { level: 1 | 2 | 3; reducedMotion: boolean }) {
  return <RiveArtwork {...levelArt[level]} stateMachine="SM_Hover" reducedMotion={reducedMotion} className="boostLevelArtwork" />;
}
