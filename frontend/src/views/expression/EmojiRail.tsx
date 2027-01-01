import { useMemo, type ComponentType } from "react";
import { cx, Tooltip } from "@/components/common";
import { WindowImage } from "@/components/common/WindowImage";
import { BicycleIcon, ClockIcon, FireIcon, FlagIcon, FoodIcon, GameControllerIcon, HeartIcon, NatureIcon, NitroWheelIcon, ObjectIcon,
  ReactionIcon, StarIcon, type IconProps } from "@/icons";
import { t } from "@/i18n";
import { getGuild } from "@/stores";
import { emojiURL } from "@/utils";
import { snowflake } from "@/utils/snowflake";
import { UNICODE_CATEGORIES } from "./emojiData";
import type { Section } from "./emojiGrid";
import { GuildGlyph, RailPill } from "./PickerParts";
import { PickerRail, type RailEntry } from "./PickerRail";

const ICONS: Record<string, ComponentType<IconProps>> = {
  top: FireIcon,
  recent: ClockIcon,
  favorites: StarIcon,
  people: ReactionIcon,
  nature: NatureIcon,
  food: FoodIcon,
  activity: GameControllerIcon,
  travel: BicycleIcon,
  objects: ObjectIcon,
  symbols: HeartIcon,
  flags: FlagIcon,
};

export function EmojiSectionIcon({ section, size }: { section: Section; size: number }) {
  const guild = getGuild(section.guildId);
  if (guild) return <GuildGlyph guild={guild} size={size} />;
  const Icon = ICONS[section.id] ?? NitroWheelIcon;
  return <Icon size="custom" width={size} height={size} color="currentColor" />;
}

function railEntry(section: Section, previous: Section | undefined, next: Section | undefined): RailEntry {
  const { id, name, packIcon, packId, locked, trial } = section;
  const guild = getGuild(section.guildId);
  const base = { id, label: name };
  if (guild) return { ...base, kind: "guild", tooltip: name, lineAfter: next != null && next.guildId == null,
    render: (selected, { tile }) => <GuildGlyph guild={guild} size={tile} animate={selected} locked={locked && !trial} /> };
  if (packId) return { ...base, kind: "emojiPack", tooltip: name, lineBefore: previous != null && !previous.packId, lineAfter: !next?.packId,
    render: (selected) => snowflake(packIcon) && <WindowImage src={emojiURL(packIcon, selected, 48)} alt="" /> };
  return { ...base, kind: "icon", tight: id !== "recent", render: (_, { icon }) => <EmojiSectionIcon section={section} size={icon} /> };
}

function BrowseButton({ discovery, browsing, onBrowse }: { discovery: boolean; browsing: boolean; onBrowse(): void }) {
  const label = t("3D0GLv");
  return <div className="emojiPackBrowseRow">
    <Tooltip text={label} position="right" labelChild={false}>
      <button type="button" className={cx("pickerRailItem emojiPackBrowseButton", discovery && "isNew")} data-kind="icon" data-selected={browsing}
        aria-label={discovery ? `${label}, ${t("y2b7CA")}` : label} onClick={onBrowse}>
        {browsing && <RailPill selected />}
        <NitroWheelIcon size="md" color="currentColor" />
      </button>
    </Tooltip>
  </div>;
}

interface Props {
  sections: Section[];
  active: number;
  discovery: boolean;
  browsing: boolean;
  onJump(index: number): void;
  onBrowse?(): void;
}

export function EmojiRail({ sections, active, discovery, browsing, onJump, onBrowse }: Props) {
  const entries = useMemo(() => sections.map((section, index) => railEntry(section, sections[index - 1], sections[index + 1])), [sections]);
  const first = sections.findIndex((s) => s.guildId == null && s.packId == null && UNICODE_CATEGORIES.some((id) => id === s.id));
  return <PickerRail entries={entries} active={active} onJump={onJump} header={onBrowse && <BrowseButton discovery={discovery} browsing={browsing} onBrowse={onBrowse} />}
    shortcut={{ first, shown: first >= 7, icon: ReactionIcon, label: t("dT0ctw") }} />;
}
