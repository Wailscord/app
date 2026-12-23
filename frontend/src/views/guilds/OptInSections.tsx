import { useMemo } from "react";
import { Avatar, Button, Clickable, Text, Tooltip } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { showToast } from "@/extensions/registry";
import { CircleXIcon, VoiceNormalIcon } from "@/icons";
import { channelPath, navigate } from "@/router";
import { getSelectedChannelId, getUser, getVoiceStatesForChannel, isThread, useVoiceStateStore } from "@/stores";
import { getActiveThreads, getChannel } from "@/stores/channel";
import { bulkAck } from "@/stores/actions/channels";
import { updateUserSettings } from "@/stores/actions";
import { canViewCommunity } from "@/stores/guildPages";
import { listedInCategory, setVoiceCategoryCollapsed, suggestedChannels, type VoiceSection } from "@/stores/optInSections";
import { getSidebarGroups } from "@/stores/sidebar";
import { displayAvatarURL } from "@/utils";
import { ChannelRow } from "./ChannelRows";

function firstListed(guildId: string) {
  if (canViewCommunity(guildId, "@home")) return "@home";
  for (const group of getSidebarGroups(guildId)) {
    if (group.pinned) continue;
    const channel = group.channels.find((entry) => listedInCategory(entry, null));
    if (channel) return channel.id;
  }
}

async function clearSuggested(guildId: string) {
  const selected = getSelectedChannelId();
  const channels = suggestedChannels(guildId, selected);
  const ids = channels.flatMap(({ id }) => [id, ...getActiveThreads(guildId, id).map((thread) => thread.id)]);
  const current = getChannel(selected);
  const leaves = !!current && channels.some(({ id }) => id === current.id || isThread(current) && id === current.parent_id);
  await updateUserSettings({ guilds: { guilds: { [guildId]: { guildRecentsDismissedAt: new Date().toISOString() } } } });
  void bulkAck(ids);
  const next = leaves && firstListed(guildId);
  if (next && getSelectedChannelId() === selected) navigate(channelPath(guildId, next));
}

export function SuggestedHeader({ guildId }: { guildId: string }) {
  const name = t("gKcrqM");
  return <li className="cat_containerDefault"><div className="cat_wrapperCommon cat_dismissible">
    <h3 className="cat_name">{name}</h3>
    <Tooltip text={t("5qNmsU")} labelChild={false}><Clickable className="cat_dismiss" aria-label={t("fS+WZ0", { categoryName: name })}
      onClick={() => { void clearSuggested(guildId).catch(() => showToast(t("uwV9V6"), { kind: "error" })); }}>
      <CircleXIcon size="custom" width={16} height={16} />
    </Clickable></Tooltip>
  </div></li>;
}

export function VoiceChannelSection({ guild, section }: { guild: Guild; section: VoiceSection }) {
  const { collapsed, groups } = section;
  return <div role="group">
    <li className="gcl_sectionDivider" role="separator" />
    {collapsed && groups.length > 0 && <li className="cat_containerDefault"><div className="cat_wrapperCommon"><h3 className="cat_name">{t("V/u9Dy")}</h3></div></li>}
    {groups.map(({ category, channels }) => <div key={category?.id ?? ""} role="group">
      {category && <li className="cat_containerDefault"><div className="cat_wrapperCommon"><h3 className="cat_name">{category.name}</h3></div></li>}
      {channels.map((channel) => <ChannelRow key={channel.id} channel={channel} guild={guild} collapsed={collapsed} />)}
    </div>)}
    <li className="cat_voiceToggle"><Button size="small" variant="secondary" fullWidth icon={VoiceNormalIcon} onClick={() => setVoiceCategoryCollapsed(guild.id, !collapsed)}>
      {t(collapsed ? "/eB9Bg" : "Q2gPWl")}
    </Button></li>
  </div>;
}

export function InVoiceBar({ section, onClick }: { section: VoiceSection; onClick(): void }) {
  const version = useVoiceStateStore((s) => s.v);
  const users = useMemo(() => section.groups.flatMap(({ channels }) => channels.flatMap(({ id }) => getVoiceStatesForChannel(id))), [section, version]);
  if (!users.length) return null;
  return <button type="button" className="ubar_pill ubar_voicePill" onClick={onClick}>
    <VoiceNormalIcon size="custom" width={14} height={14} />
    <Text tag="span" variant="body-xs/semibold" color="none">{t("fDlr+F", { count: users.length })}</Text>
    {users.slice(0, 4).map(({ user_id }) => {
      const user = getUser(user_id);
      return user && <Avatar key={user_id} size={16} aria-hidden src={displayAvatarURL(user, undefined, null)} />;
    })}
  </button>;
}
