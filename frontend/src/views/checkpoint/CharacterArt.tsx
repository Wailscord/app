import { useMemo } from "react";
import { t, useLocale } from "@/i18n";
import { proxied } from "@/platform/native";
import { catalog, categoryName } from "./catalog";
import type { Character, Trait } from "./types";
import "./traits.css";

const behindBody = new Set([1, 6, 9, 11, 13]);
const backLayers: Trait[] = ["wearable", "base", "outfit", "shoes", "face", "hat", "aura"];
const frontLayers: Trait[] = ["base", "outfit", "shoes", "wearable", "face", "hat", "aura"];
const descriptionOrder: Trait[] = ["base", "face", "outfit", "hat", "shoes", "wearable", "aura"];

export function traitImage(hash: string) {
  return proxied(`https://cdn.discordapp.com/assets/content/${hash}.png`);
}

export function CharacterArt({ character, className }: { character: Character; className?: string }) {
  const locale = useLocale();
  const list = useMemo(() => new Intl.ListFormat(locale, { type: "conjunction" }), [locale]);
  const description: string[] = [];
  for (const trait of descriptionOrder) {
    const id = character[trait];
    const item = catalog[trait][id];
    if (!item) continue;
    if (item.outfit != null) {
      description.push(t("Z+HdIo", { category: t(categoryName.outfit), name: t(catalog.outfit[item.outfit].name) }));
      description.push(t("Z+HdIo", { category: t(categoryName.outfit_color), name: t(item.name) }));
    } else {
      description.push(t("Z+HdIo", { category: t(categoryName[trait]), name: t(item.name) }));
    }
  }
  const layers = behindBody.has(character.wearable) ? backLayers : frontLayers;
  return (
    <span className={className ? `cp-character ${className}` : "cp-character"} role="img"
      aria-label={t("mQNR4x", { traits: list.format(description) })}>
      {layers.map(trait => {
        const item = catalog[trait][character[trait]];
        return item && <img key={trait} src={traitImage(item.layer)} draggable={false} alt="" />;
      })}
    </span>
  );
}
