import { useSyncExternalStore } from "react";
import { Button, Heading, cx } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { BoostGemIcon, ImagePlusIcon } from "@/icons";
import { useCan } from "@/stores";
import { guideManagement } from "@/stores/actions/serverOnboardingGuidePolicy";
import { useRolePreview } from "@/stores/rolePreview";
import { assetURL, guildIconURL } from "@/utils/cdn";
import { Permissions } from "@/utils/permissions";
import { openBoostPerks } from "@/views/guildSpace/boosts/BoostPerks";
import { openInviteModal } from "@/views/menus/InviteFriends";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import { GuildBadge } from "./GuildBadge";
import { guideAsset } from "./guideMedia";
import { guildAcronym } from "./ordering";
import { openGuildSettings } from "./settings";

const ACRONYM_SIZES = [20, 20, 18, 18, 16, 14, 12];

function EditImage({ guild }: { guild: Guild }) {
  const unlocked = guild.features.includes("BANNER");
  return <div className="guideHeader-edit">
    <Button variant={unlocked ? "overlay-secondary" : "expressive"} icon={unlocked ? ImagePlusIcon : BoostGemIcon}
      onClick={() => openGuildSettings(guild.id, "onboarding-guide")}>{t(unlocked ? "b0y3DL" : "+7XY31")}</Button>
  </div>;
}

export function GuideHeader({ guild }: { guild: Guild }) {
  const preview = useRolePreview(guild.id);
  const invite = useCan(Permissions.CREATE_INSTANT_INVITE, guild) || !!guild.vanity_url_code;
  const manage = useCan(guideManagement, guild) && guild.features.includes("COMMUNITY");
  const light = useSyncExternalStore(subscribeAppearance, getEffectiveTheme, getEffectiveTheme) === "light";
  const header = guild.home_header ? guideAsset("home-headers", guild.id, guild.home_header, 1096) : undefined;
  const icon = guildIconURL(guild, 100);
  const acronym = guildAcronym(guild.name);
  return <div className="guideHeader">
    <div className="guideHeader-artWrapper">
      <div className={cx("guideHeader-art", !header && "placeholder")}
        style={{ backgroundImage: `url("${header ?? assetURL(light ? "3655f5d8659277b4.svg" : "36eaea47ad7cb391.svg")}")` }} />
      {manage && !preview && <EditImage guild={guild} />}
    </div>
    <div className="guideHeader-title">
      <div className="guideHeader-icon" aria-hidden style={icon ? { backgroundImage: `url("${icon}")` } : { fontSize: ACRONYM_SIZES[acronym.length] ?? ACRONYM_SIZES.at(-1) }}>
        {!icon && acronym}
      </div>
      <div className="guideHeader-name">
        <Heading variant="heading-xxl/semibold">{guild.name}</Heading>
        <GuildBadge guild={guild} size={24} onBoost={preview ? undefined : () => openBoostPerks(guild.id)} />
        {invite && !preview && <Button variant="secondary" onClick={() => openInviteModal(guild)}>{t("VINpSK")}</Button>}
      </div>
    </div>
  </div>;
}
