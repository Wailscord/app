import { useEffect, useRef, useState } from "react";
import { Button, Scroller, TabBar, Text } from "@/components/common";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { t } from "@/i18n";
import { ChannelListMagnifyingGlassIcon, SignPostIcon, XLargeIcon } from "@/icons";
import { channelPath, navigate, type Route } from "@/router";
import { useCan, useChannel, useCurrentUser, useGuild } from "@/stores";
import { canReadHistory, useAccess } from "@/stores/channelAccess";
import { canViewCommunity } from "@/stores/guildPages";
import { useRolePreview } from "@/stores/rolePreview";
import { Permissions } from "@/utils/permissions";
import { HeaderIcon } from "@/views/channelHeader/HeaderIcon";
import { MessageList } from "@/views/chat/MessageList";
import { Composer } from "@/views/composer";
import { openInviteModal } from "@/views/menus/InviteFriends";
import { browsableChannel } from "./browseChannels";
import { ChannelBrowser } from "./ChannelBrowser";
import { useTabScroller } from "@/router/tabScroll";
import { ChannelIcon } from "./ChannelIcon";
import { ChannelsAndRoles } from "./ChannelsAndRoles";
import { GuildArt } from "./Community";
import { GuildBadge } from "./GuildBadge";
import { guideAsset } from "./guideMedia";
import { GuideContent } from "./ServerGuide";
import "./communityPage.css";

type CommunityRoute = Extract<Route, { name: "community" }>;

function canPreview(channel: Channel | undefined, guildId: string): channel is Channel {
  return channel?.guild_id === guildId && (channel.type === ChannelType.GUILD_TEXT || channel.type === ChannelType.GUILD_ANNOUNCEMENT) && canReadHistory(channel);
}

function ChannelPreview({ channel, guildId, resource, close }: { channel: Channel; guildId: string; resource: boolean; close: () => void }) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const trigger = document.activeElement;
    panel.current?.focus({ preventScroll: true });
    return () => { if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true }); };
  }, []);
  return <aside tabIndex={-1} ref={panel} className="communityPreview" aria-label={channel.name ?? undefined} onKeyDown={(event) => {
    if (event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing) {
      event.stopPropagation();
      close();
    }
  }}>
    <header className="communityPageHeader"><ChannelIcon channel={channel} />
      <Text variant="body-md/semibold" color="text-strong" lineClamp={1}>{channel.name}</Text>
      <Button size="small" variant="secondary" onClick={() => navigate(channelPath(guildId, channel.id))}>{t("3xjX0U")}</Button>
      <HeaderIcon icon={XLargeIcon} label={t("DiGJy3")} onClick={close} />
    </header>
    <MessageList channelId={channel.id} guildId={guildId} />
    {!resource && <Composer channel={channel} />}
  </aside>;
}

function GuideHeader({ guild }: { guild: Guild }) {
  const preview = useRolePreview(guild.id);
  const invite = useCan(Permissions.CREATE_INSTANT_INVITE, guild) && !preview;
  const header = guild.home_header ? guideAsset("home-headers", guild.id, guild.home_header, 1096) : undefined;
  return <div className="guideHeader">
    <GuildArt guild={guild} header={header} />
    <div><h2>{guild.name}</h2><GuildBadge guild={guild} />
      {invite && <Button variant="secondary" size="small" onClick={() => openInviteModal(guild)}>{t("VINpSK")}</Button>}
    </div>
  </div>;
}

function CommunityView({ route, guild, account }: { route: CommunityRoute; guild: Guild; account: string }) {
  const { guildId, page, itemId } = route;
  const guide = page === "@home";
  const prompts = !guide && guild.features.includes("GUILD_ONBOARDING_HAS_PROMPTS");
  const customize = prompts && page === "customize-community";
  const browser = useTabScroller(!guide && !customize ? "main" : null);
  const [previewId, preview] = useState<string>();
  const channel = useChannel(previewId);
  const readable = useAccess(() => canPreview(channel, guildId));
  const showing = !customize && readable;
  useEffect(() => { if (!showing && previewId) preview(undefined); }, [showing, previewId]);
  const title = t(guide ? "VbpLyU" : prompts ? "h9mGOP" : "et6wav");
  const Icon = guide ? SignPostIcon : ChannelListMagnifyingGlassIcon;
  function visit(id: string, full: boolean) {
    const target = browsableChannel(guildId, id);
    if (!target || !canViewCommunity(guildId, page)) return;
    if (full || !canPreview(target, guildId)) navigate(channelPath(guildId, id));
    else preview(id);
  }
  function switchTab(id: string) {
    navigate(channelPath(guildId, id), { replace: true });
  }
  return <div className="communityPage">
    <section className="communityMain" aria-label={title}>
      <header className="communityPageHeader"><Icon aria-hidden /><h1>{title}</h1></header>
      {prompts && <TabBar className="communityTabs" selected={page} onSelect={switchTab} aria-label={title} items={[
        { id: "customize-community", label: t("H2cICW") }, { id: "channel-browser", label: t("et6wav") },
      ]} />}
      {guide ? <Scroller type="auto" fade className="communityScroll"><div className="serverGuide">
        <GuideHeader guild={guild} />
        <GuideContent guild={guild} accountId={account} itemId={itemId} visit={visit} />
      </div></Scroller> : <>
        {prompts && <ChannelsAndRoles guildId={guildId} userId={account} itemId={customize ? itemId : undefined}
          visible={customize} browse={() => switchTab("channel-browser")} />}
        {!customize && <Scroller ref={browser} type="auto" fade className="communityScroll"><ChannelBrowser guild={guild} visit={visit} /></Scroller>}
      </>}
    </section>
    {showing && channel && <ChannelPreview key={channel.id} channel={channel} guildId={guildId} resource={guide} close={() => preview(undefined)} />}
  </div>;
}

export function CommunityPage({ route }: { route: CommunityRoute }) {
  const account = useCurrentUser()?.id;
  const guild = useGuild(route.guildId);
  const allowed = useAccess(() => canViewCommunity(route.guildId, route.page));
  return account && guild && allowed ? <CommunityView key={`${account}:${route.page === "@home"}`} route={route} account={account} guild={guild} /> : null;
}
