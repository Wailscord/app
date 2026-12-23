import { Badge, Clickable, cx } from "@/components/common";
import { ChannelType, type Guild } from "@/discord/types";
import { t } from "@/i18n";
import { CompassIcon, GroupPlusIcon, PlusSmallIcon } from "@/icons";
import { channelPath, navigate, useRoute } from "@/router";
import { useHubDirectory } from "@/stores/actions/hubDirectory";
import { getGuildChannels, useChannelStore } from "@/stores/channel";
import { useReadStateStore } from "@/stores/readState";
import { timestampFromId } from "@/utils/snowflake";
import { openInviteModal } from "@/views/menus/InviteFriends";
import { openAddHubServer } from "./AddServerDialog";

export function HubSidebarHeader({ guild }: { guild: Guild }) {
  const channel = useChannelStore(() => getGuildChannels(guild.id).find(({ type }) => type === ChannelType.GUILD_DIRECTORY));
  const route = useRoute();
  const { entries } = useHubDirectory(channel?.id ?? "");
  const seen = useReadStateStore((state) => channel && state.states.get(channel.id)?.ackMessageId);
  const since = seen ? timestampFromId(seen) : Infinity;
  const fresh = [...entries?.values() ?? []].filter((entry) => Date.parse(entry.createdAt) > since).length;
  const selected = route.name === "channel" && channel != null && route.channelId === channel.id;
  const rows = [
    { id: "JOIN_SERVERS", icon: CompassIcon, label: t("K50GHd"), selected, open: () => channel && navigate(channelPath(guild.id, channel.id)) },
    { id: "ADD_SERVERS", icon: PlusSmallIcon, label: t("emRpdS"), selected: false, open: () => channel && openAddHubServer(channel.id) },
    { id: "INVITE_MEMBERS", icon: GroupPlusIcon, label: t("MJQOuJ"), selected: false, open: () => channel && openInviteModal(guild, channel) },
  ];
  return <>{rows.map(({ id, icon: Icon, label, selected, open }) => <li key={id} className="vc_containerDefault guilds-action">
    <div className={cx("ch_wrapper", selected && "ch_modeSelected")}>
      <Clickable id={`${id}-${guild.id}`} className="ch_link" role="treeitem" aria-selected={selected} aria-current={selected ? "page" : undefined} onClick={open}>
        <div className="ch_linkTop">
          <Icon size="md" className="ch_icon" />
          <div className="ch_name">{label}</div>
          {id === "JOIN_SERVERS" && fresh > 0 && <Badge count={Math.min(5, fresh)} />}
        </div>
      </Clickable>
    </div>
  </li>)}</>;
}
