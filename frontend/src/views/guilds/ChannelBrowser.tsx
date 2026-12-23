import { Fragment, useState } from "react";
import { Button, Checkbox, Heading, SearchBar, Text, Tooltip, openContextMenu } from "@/components/common";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { PlusSmallIcon } from "@/icons";
import { getActiveThreads, isChannelOrParentOptedIn, isForumLike, useCan, useChannelTree, useCurrentUser, useGuildSettings, useGuildStore, useMember } from "@/stores";
import { channelBarrier } from "@/stores/channelAccess";
import { relativeTime } from "@/utils/dates";
import { Permissions } from "@/utils/permissions";
import { timestampFromId } from "@/utils/snowflake";
import { useGuildVoiceJoin } from "@/views/audio/GuildVoiceJoin";
import { ChannelContextMenu, openCreateChannelModal } from "@/views/menus";
import { ChannelBrowserIntro } from "./ChannelBrowserIntro";
import { ChannelIcon } from "./ChannelIcon";
import { browsableChannel, browseGroups, needsInitialList, setChannelListed } from "./browseChannels";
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
  const topic = channel.topic?.replaceAll(/<#(\d+)>/g, (raw, id: string) => {
    const target = browsableChannel(guildId, id);
    return target ? `#${target.name}` : raw;
  });
  const voice = channel.type === ChannelType.GUILD_VOICE || channel.type === ChannelType.GUILD_STAGE_VOICE;
  const active = voice ? undefined : t("8N0BHR", { timeAgo: relativeTime(timestampFromId(channel.last_message_id ?? channel.id)) });
  const parts = [posts > 0 && tx("z0qML2", { count: posts }), active, topic].filter(Boolean);
  return parts.length > 0 && <Text tag="span" variant="body-xs/normal" color="text-subtle" lineClamp={2}>
    {parts.map((part, index) => <Fragment key={index}>{index > 0 && " \u00b7 "}{part}</Fragment>)}</Text>;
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
    const label = t(checked(channel) ? "3zySTA" : "9mysCh");
    return <Tooltip text={label}><span>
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
          <Heading variant="heading-sm/semibold">{category?.name ?? t("GSfOoo")}</Heading>
          {category && <Checkbox checked={inherited} disabled={saving} onChange={() => void toggle(category)}>{t("mSQwnW")}</Checkbox>}
        </div>
        <div className="channelBrowser-list">
          {channels.map((channel) => <div key={channel.id} className="channelBrowser-row" onContextMenu={menu(channel)}>
            <button type="button" className="channelBrowser-toggle" disabled={saving || inherited}
              aria-pressed={checked(channel)} onClick={() => void toggle(channel)}>
              <ChannelIcon channel={channel} guild={guild} />
              <span className="channelBrowser-info">
                <Text tag="span" variant="body-md/semibold" color="text-strong">{channel.name}</Text>
                <ChannelDetails channel={channel} guildId={guildId} />
              </span>
            </button>
            <span className="channelBrowser-view">
              {channel.type === ChannelType.GUILD_VOICE && !channelBarrier(channel, guildId) ? <VoiceAction channel={channel} /> :
                <Button size="small" variant="secondary" onClick={(event) => visit(channel.id, event.shiftKey)}>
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
