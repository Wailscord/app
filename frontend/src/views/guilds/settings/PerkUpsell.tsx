import type { ComponentType } from "react";
import { Text } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import type { Guild } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { GifIcon, ImagesIcon, ReactionIcon, ScreenArrowIcon, ShieldUserIcon, StarIcon, StickerIcon, UploadIcon, type IconProps } from "@/icons";
import { proxied } from "@/platform/native";
import { getUserExperimentBucket } from "@/stores/experiments";
import { murmurhash3 } from "@/utils/murmurhash";
import { boostTierLimits } from "@/views/guildSpace/boosts/BoostTierTable";
import { levelBoosts } from "@/views/guildSpace/boosts/model";
import { openModal } from "@/views/menus/shared";
import { GuildBadge } from "../GuildBadge";
import { BoostButton, useBoostsLeft } from "./BoostUpsell";
import "./perkUpsell.css";

type Perk = [ComponentType<IconProps>, string];
export type PerkKind = "role" | "banner" | "animatedBanner" | "invite" | "vanity";
const graphic = "https://cdn.discordapp.com/assets/content/a9ce5551f37c49862694d063777be6e02b9190ff9a205c7c62f5fe9cecb673de.svg";
const streamCopy = murmurhash3("2026-04-server-boost-copy-1440p");

const slots = (tier: 2 | 3): Perk => [StickerIcon, t("12vFYK", { numStickers: boostTierLimits[tier].stickers, numEmojis: boostTierLimits[tier].emoji })];
const stream = () => getUserExperimentBucket(streamCopy) === 1 ? t("7y2ina", { resolution: "1440p", framerate: boostTierLimits[2].framerate }) : t("oIKhwT");

function perks(kind: PerkKind): Perk[] {
  const role: Perk = [ShieldUserIcon, t("zZe94m")], vanity: Perk = [StarIcon, t("ThRK/u")], more: Perk = [ReactionIcon, t("SQV8g6")];
  switch (kind) {
    case "role": return [role, [ImagesIcon, t("n/HqCh")], slots(2), more];
    case "banner": return [role, slots(2), [ScreenArrowIcon, stream()], more];
    case "animatedBanner": return [slots(3), [UploadIcon, t("Tm40TZ")], vanity, more];
    case "vanity": return [vanity, [GifIcon, t("AU0zcQ")], slots(3), more];
    case "invite": return [[ImagesIcon, t("iGuEFe")], [StickerIcon, t("ZwOSdn")], [GifIcon, t("94l3Ul")], more];
  }
}

const tiers: Record<PerkKind, 1 | 2 | 3> = { role: 2, banner: 2, animatedBanner: 3, invite: 1, vanity: 3 };
const levels: Record<1 | 2 | 3, MessageKey> = { 1: "nzXtaS", 2: "h33/uW", 3: "BfF6ED" };

interface Props { guild: Guild; kind: PerkKind; preview?: string; onClose: () => void }

function PerkUpsell({ guild, kind, preview, onClose }: Props) {
  const left = useBoostsLeft(guild), tier = tiers[kind];
  const subtitle = preview && t(kind === "animatedBanner" ? "TR/Uyt" : "B253V6", { targetLevelOrPlan: t(levels[tier]) });
  return <IllustratedModal title={t(preview ? "rv2H+1" : "6Qbqxw")} subtitle={subtitle} graphic={proxied(graphic)} onClose={onClose}
    footer={<BoostButton guild={guild} required={levelBoosts[tier] - left} text={t("gKmQ1G")} gem />}>
    <div className="perkUpsell">
      {preview && <div className="perkUpsellBanner" style={{ backgroundImage: `url("${preview}")` }}><header><GuildBadge guild={guild} />
        <Text variant="heading-sm/semibold" lineClamp={1}>{guild.name}</Text></header></div>}
      {preview && <Text>{t("ZuItcI")}</Text>}
      <ul>{perks(kind).map(([Icon, text]) => <li key={text}><Icon size="custom" width={20} height={20} color="var(--text-muted)" aria-hidden />
        <Text tag="span" variant="body-sm/medium" color="text-muted">{text}</Text></li>)}</ul>
    </div>
  </IllustratedModal>;
}

export function openPerkUpsell(guild: Guild, kind: PerkKind, preview?: string) {
  openModal((close) => <PerkUpsell guild={guild} kind={kind} preview={preview} onClose={close} />);
}
