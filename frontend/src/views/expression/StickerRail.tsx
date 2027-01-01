import { useMemo } from "react";
import { ClockIcon, NitroWheelIcon, StarIcon, StickerIcon } from "@/icons";
import { t } from "@/i18n";
import { getGuild } from "@/stores/guild";
import { GuildGlyph } from "./PickerParts";
import { PickerRail, type RailEntry } from "./PickerRail";
import { StickerImage } from "./StickerImage";
import type { StickerSection } from "./stickers";

interface IconProps {
  section: StickerSection;
  size: number;
  play?: boolean;
  locked?: boolean;
}

export function StickerSectionIcon({ section, size, play = false, locked }: IconProps) {
  const { kind, id, stickers } = section;
  if (kind === "pack") {
    const cover = stickers.find((s) => s.id === section.cover_sticker_id) ?? stickers[0];
    return <StickerImage size={size} sticker={cover} play={play} />;
  }
  if (kind === "guild") {
    const guild = getGuild(id);
    return guild && <GuildGlyph guild={guild} size={size} animate={play} locked={locked} />;
  }
  const Icon = kind === "favorite" ? StarIcon : kind === "recent" ? ClockIcon : NitroWheelIcon;
  return <Icon size="custom" width={size} height={size} color="currentColor" />;
}

function railEntry(section: StickerSection, next: StickerSection | undefined): RailEntry {
  const { id, kind, name, locked, stickers } = section;
  if (kind === "pack") return { id, label: name, tooltip: name, kind: "pack", render: (selected, { tile }) => <StickerSectionIcon section={section} size={tile} play={selected} /> };
  if (kind === "guild") return { id, label: name, tooltip: name, kind: "guild", lineAfter: stickers.length > 0 && next != null && next.kind !== "guild",
    render: (selected, { tile }) => <StickerSectionIcon section={section} size={tile} play={selected} locked={locked} /> };
  return { id, label: kind === "recent" ? t("RxAmVC") : name, kind: "icon", tight: kind === "favorite" && next?.kind === "recent",
    render: (_, { icon }) => <StickerSectionIcon section={section} size={icon} /> };
}

export function StickerRail({ sections, selected, jump }: { sections: StickerSection[]; selected?: string; jump(id: string): void }) {
  const entries = useMemo(() => sections.map((section, index) => railEntry(section, sections[index + 1])), [sections]);
  const first = sections.findIndex(({ kind }) => kind === "pack");
  const shown = first > 0 && sections.filter(({ kind, stickers }) => kind === "guild" && stickers.length > 0).length >= 7;
  return <PickerRail entries={entries} active={sections.findIndex(({ id }) => id === selected)} onJump={(index) => jump(sections[index].id)}
    shortcut={{ first, shown, icon: StickerIcon, label: t("eMPWlT") }} />;
}
