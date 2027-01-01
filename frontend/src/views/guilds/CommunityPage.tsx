import { useEffect, useState } from "react";
import { Badge, NewBadge, Scroller, TabBar } from "@/components/common";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { t } from "@/i18n";
import { ChannelListMagnifyingGlassIcon, SignPostIcon } from "@/icons";
import { channelPath, navigate, type Route } from "@/router";
import { useChannel, useChannelTree, useCurrentUser, useGuild } from "@/stores";
import { loadMessages } from "@/stores/actions/messages";
import { canReadHistory, useAccess } from "@/stores/channelAccess";
import { canViewCommunity } from "@/stores/guildPages";
import { newChannelIds } from "@/stores/optInSections";
import { browsableChannel, browseGroups } from "./browseChannels";
import { ChannelBrowser } from "./ChannelBrowser";
import { useTabScroller } from "@/router/tabScroll";
import { ChannelPreview, usePreviewSize } from "./ChannelPreview";
import { ChannelsAndRoles } from "./ChannelsAndRoles";
import { GuidePage } from "./ServerGuide";
import "./communityPage.css";

type CommunityRoute = Extract<Route, { name: "community" }>;

function canPreview(channel: Channel | undefined, guildId: string): channel is Channel {
  return channel?.guild_id === guildId && (channel.type === ChannelType.GUILD_TEXT || channel.type === ChannelType.GUILD_ANNOUNCEMENT) && canReadHistory(channel);
}

function BrowseLabel({ guildId }: { guildId: string }) {
  const tree = useChannelTree(guildId);
  const fresh = useAccess(() => newChannelIds(guildId).length > 0);
  const count = browseGroups(guildId, tree, "").reduce((total, { channels }) => total + channels.length, 0);
  return <>{t("et6wav")}{fresh ? <NewBadge /> : count > 0 && <Badge count={count} className="communityTabCount" />}</>;
}

function CommunityView({ route, guild, account }: { route: CommunityRoute; guild: Guild; account: string }) {
  const { guildId, page, itemId } = route;
  const guide = page === "@home";
  const prompts = !guide && guild.features.includes("GUILD_ONBOARDING_HAS_PROMPTS");
  const customize = prompts && page === "customize-community";
  const browser = useTabScroller(!guide && !customize ? "main" : null);
  const [previewed, preview] = useState<{ id: string; resource?: string }>();
  const channel = useChannel(previewed?.id);
  const { measure, size, crowded } = usePreviewSize(guide);
  const readable = useAccess(() => canPreview(channel, guildId));
  const showing = !customize && readable;
  useEffect(() => { if (!showing && previewed) preview(undefined); }, [showing, previewed]);
  const title = t(guide ? "VbpLyU" : prompts ? "h9mGOP" : "et6wav");
  const Icon = guide ? SignPostIcon : ChannelListMagnifyingGlassIcon;
  function visit(id: string, full: boolean, resource?: string) {
    const target = browsableChannel(guildId, id);
    if (!target || !canViewCommunity(guildId, page)) return;
    const previewable = canPreview(target, guildId);
    if (resource !== undefined && previewable) loadMessages(id, { around: id, flash: false }).catch((error: unknown) => console.error("[guide] first messages", error));
    if (full || !previewable) navigate(channelPath(guildId, id));
    else preview({ id, resource });
  }
  function switchTab(id: string) {
    navigate(channelPath(guildId, id), { replace: true });
  }
  return <div className="communityPage" ref={measure}>
    <section className="communityMain" aria-label={title}>
      <header className="communityPageHeader"><Icon aria-hidden /><h1>{guide && <span className="hiddenVisually">{guild.name} </span>}{title}</h1></header>
      {prompts && <TabBar className="communityTabs" selected={page} onSelect={switchTab} aria-label={title} items={[
        { id: "customize-community", label: t("H2cICW") }, { id: "channel-browser", label: <BrowseLabel guildId={guildId} />, "aria-label": t("et6wav") },
      ]} />}
      {guide ? <Scroller type="auto" fade className="communityScroll">
        <GuidePage guild={guild} accountId={account} itemId={itemId} crowded={showing && crowded} visit={visit} />
      </Scroller> : <>
        {prompts && <ChannelsAndRoles guildId={guildId} userId={account} itemId={customize ? itemId : undefined}
          visible={customize} browse={() => switchTab("channel-browser")} />}
        {!customize && <Scroller ref={browser} type="auto" fade className="communityScroll"><ChannelBrowser guild={guild} visit={visit} /></Scroller>}
      </>}
    </section>
    {showing && channel && <ChannelPreview key={channel.id} channel={channel} guildId={guildId} resource={previewed?.resource} size={size} close={() => preview(undefined)} />}
  </div>;
}

export function CommunityPage({ route }: { route: CommunityRoute }) {
  const account = useCurrentUser()?.id;
  const guild = useGuild(route.guildId);
  const allowed = useAccess(() => canViewCommunity(route.guildId, route.page));
  return account && guild && allowed ? <CommunityView key={`${account}:${route.page === "@home"}`} route={route} account={account} guild={guild} /> : null;
}
