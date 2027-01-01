import { Fragment, useState } from "react";
import { Button, Checkbox, NewBadge, SearchBar, Switch, Text, Tooltip, openContextMenu } from "@/components/common";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { PlusSmallIcon } from "@/icons";
import { getActiveThreads, isChannelOrParentOptedIn, isForumLike, useCan, useChannelTree, useCurrentUser, useGuildSettings, useGuildStore, useMember } from "@/stores";
import { channelBarrier } from "@/stores/channelAccess";
import { Markdown, parseTopic } from "@/markdown";
import { isNewChannel } from "@/stores/optInSections";
import { relativeTime } from "@/utils/dates";
import { Permissions } from "@/utils/permissions";
import { timestampFromId } from "@/utils/snowflake";
import { useGuildVoiceJoin } from "@/views/audio/GuildVoiceJoin";
import { ChannelContextMenu, openCreateChannelModal } from "@/views/menus";
import { ChannelBrowserIntro } from "./ChannelBrowserIntro";
import { ChannelIcon } from "./ChannelIcon";
import { browseGroups, needsInitialList, setChannelListed } from "./browseChannels";
import "./channelBrowser.css";

interface BrowserProps {
  guild: Guild;
  visit: (id: string, full: boolean) => void;
}

function VoiceAction({ channel }: { channel: Channel }) {
  return useGuildVoiceJoin(channel).button;
}

function menu(channel: Channel) {
  return (event: React.MouseEvent) => openContextMenu(event, (close) => <ChannelContextMenu channel={channel} onClose={close} />);
}

function ChannelDetails({ channel, guildId }: { channel: Channel; guildId: string }) {
  const posts = isForumLike(channel) ? getActiveThreads(guildId, channel.id).length : 0;
  const topic = channel.topic && <Markdown nodes={parseTopic(channel.topic)} />;
  const voice = channel.type === ChannelType.GUILD_VOICE || channel.type === ChannelType.GUILD_STAGE_VOICE;
  const active = voice ? undefined : t("8N0BHR", { timeAgo: relativeTime(timestampFromId(channel.last_message_id ?? channel.id)) });
  const parts = [posts > 0 && tx("z0qML2", { count: posts }), active, topic].filter(Boolean);
  return parts.length > 0 && <span className="channelBrowser-details">
    {parts.map((part, index) => <Fragment key={index}>{index > 0 && <i />}<Text tag="span" variant="body-xs/normal">{part}</Text></Fragment>)}</span>;
}

export function ChannelBrowser({ guild, visit }: BrowserProps) {
  const guildId = guild.id;
  const tree = useChannelTree(guildId);
  useMember(guildId, useCurrentUser()?.id);
  useGuildStore((s) => s.v);
  useGuildSettings(guildId);
  const manage = useCan(Permissions.MANAGE_CHANNELS, guild);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const groups = browseGroups(guildId, tree, query);
  const initial = needsInitialList(guildId);

  const checked = (channel: Channel) => initial ? channel.type !== ChannelType.GUILD_CATEGORY : isChannelOrParentOptedIn(channel);
  async function toggle(channel: Channel) {
    setSaving(true);
    try {
      await setChannelListed(guildId, channel.id, !checked(channel));
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), { kind: "error" });
    } finally {
      setSaving(false);
    }
  }
  function preference(channel: Channel, inherited = false) {
    const label = t(inherited ? "Lz94y1" : checked(channel) ? "3zySTA" : "9mysCh");
    return <Tooltip text={label} delay={inherited ? 500 : undefined}><span>
      <Checkbox checked={checked(channel)} disabled={saving || inherited} aria-label={`${label}: ${channel.name}`} onChange={() => void toggle(channel)} />
    </span></Tooltip>;
  }


  return <div className="channelBrowser">
    <div className="channelBrowser-search" onKeyDown={(event) => {
      if (event.nativeEvent.isComposing || !(event.target instanceof HTMLInputElement)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (query) setQuery("");
        else event.target.blur();
      } else if (event.key === "Enter" && groups.length) visit(groups[0].channels[0].id, event.shiftKey);
    }}>
      <SearchBar query={query} onChange={setQuery} size="md" placeholder={t("s5MnmC")} />
      {manage && <Button icon={PlusSmallIcon} onClick={() => openCreateChannelModal(guild)}>{t("CumH4u")}</Button>}
    </div>
    <ChannelBrowserIntro guild={guild} />
    {!groups.length && <Text role="status" className="channelBrowser-empty" color="text-subtle">{t(query.trim() ? "FVJt+8" : "f5cMAg")}</Text>}
    {groups.map(({ category, channels }) => {
      const inherited = category != null && isChannelOrParentOptedIn(category);
      return <section key={category?.id ?? "loose"}>
        <div className="channelBrowser-heading" onContextMenu={category ? menu(category) : undefined}>
          <Text variant="body-lg/medium" color="text-strong" lineClamp={1}>{category?.name ?? t("GSfOoo")}</Text>
          {category && <label><Text tag="span" variant="body-md/medium" color="text-strong">{t("mSQwnW")}</Text>
            <Switch checked={inherited} disabled={saving} onChange={() => void toggle(category)} aria-label={`${t("mSQwnW")}: ${category.name}`} /></label>}
        </div>
        <div className="channelBrowser-list">
          {channels.map((channel) => <div key={channel.id} className="channelBrowser-row" data-disabled={inherited} onContextMenu={menu(channel)}>
            <button type="button" className="channelBrowser-toggle" disabled={saving || inherited}
              aria-pressed={checked(channel)} onClick={() => void toggle(channel)}>
              <span className="channelBrowser-info">
                <span className="channelBrowser-name"><ChannelIcon channel={channel} guild={guild} />
                  <Text tag="span" variant="body-md/medium" color={inherited ? "text-muted" : "text-default"} lineClamp={1}>{channel.name}</Text>
                  {isNewChannel(channel) && <NewBadge />}</span>
                <ChannelDetails channel={channel} guildId={guildId} />
              </span>
            </button>
            <span className="channelBrowser-view">
              {channel.type === ChannelType.GUILD_VOICE && !channelBarrier(channel, guildId) ? <VoiceAction channel={channel} /> :
                <Button size="small" variant="overlay-primary" onClick={(event) => visit(channel.id, event.shiftKey)}>
                  {t(isForumLike(channel) || channel.type === ChannelType.GUILD_STAGE_VOICE ? "3xjX0U" : "vetGQs")}
                </Button>}
            </span>
            {preference(channel, inherited)}
          </div>)}
        </div>
      </section>;
    })}
  </div>;
}
