import { Button, Heading, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { useAccess } from "@/stores/channelAccess";
import { DiscoveryContent, dismissDiscoveryContent, isDiscoveryContentDismissed, useDiscoveryContentDismissed } from "@/stores/discovery";
import { can } from "@/stores/permission";
import { assetURL } from "@/utils/cdn";
import { Permissions } from "@/utils/permissions";
import { openGuildSettings } from "./settings";
import { SampleQuestion } from "./settings/ServerOnboardingOverview";

export function ChannelBrowserIntro({ guild }: { guild: Guild }) {
  const hidden = useDiscoveryContentDismissed(DiscoveryContent.CHANNEL_BROWSER_NUX);
  const manager = useAccess(() => can(Permissions.MANAGE_GUILD, guild) && can(Permissions.MANAGE_ROLES, guild));
  if (hidden) return null;
  const admin = manager && !guild.features.includes("GUILD_ONBOARDING_EVER_ENABLED");
  const dismiss = () => {
    const offer = admin && !isDiscoveryContentDismissed(DiscoveryContent.GUILD_HEADER_COMMUNITY_ONBOARDING_ADMIN_UPSELL);
    void dismissDiscoveryContent(offer ? DiscoveryContent.GUILD_HEADER_COMMUNITY_ONBOARDING_ADMIN_UPSELL : DiscoveryContent.CHANNEL_BROWSER_NUX).catch(() => undefined);
  };
  return <section className="channelBrowserIntro" data-admin={admin}>
    <Button className="channelBrowserIntroClose" variant="icon-only" size="tiny" icon={XSmallIcon} aria-label={t("WAI6xu")} onClick={dismiss} />
    {admin ? <><div><Heading variant="heading-lg/semibold">{t("AalzkJ")}</Heading><Text>{t("CXh95Z")}</Text>
      <Button variant="overlay-primary" onClick={() => { openGuildSettings(guild.id, "onboarding"); dismiss(); }}>{t("+OtO4e")}</Button></div>
      <div className="channelBrowserIntroSample"><SampleQuestion short /></div></>
      : <><img alt="" width={180} src={assetURL("b755a73425584e3c.svg")} />
        <div><Heading variant="heading-lg/semibold">{t("utqWEC")}</Heading><Text>{t("+9etcM")}</Text><Text>{tx("Z0axjk")}</Text></div></>}
  </section>;
}
