import type { Channel, Message } from "@/discord/types";
import { t, tx, type FormatValues } from "@/i18n";
import { CheckmarkSmallIcon, CircleErrorIcon, ClockWarningIcon, HammerIcon, TrashIcon, UserMinusIcon } from "@/icons";
import { channelPath, navigateToGuild } from "@/router";
import { canViewGuildContent, useAccess } from "@/stores/channelAccess";
import { isJoinedGuild, useGuild } from "@/stores/guild";
import { useMember } from "@/stores/member";
import { useUser, useUserStore } from "@/stores/user";
import { assetURL, displayName } from "@/utils";
import { Permissions } from "@/utils/permissions";
import { openGuildSettings } from "@/views/guilds/settings";
import { useSettingsPermissions } from "@/views/guilds/settings/access";
import { MessageType } from "../../constants";
import { Username } from "../Header";
import { SystemRow } from "./SystemRow";

interface NoticeProps { message: Message; channel: Channel; compact: boolean }

export function DiscoveryNotice({ message, channel, compact }: NoticeProps) {
  const id = channel.guild_id ?? message.message_reference?.guild_id;
  const guild = useGuild(id);
  const owner = useUserStore((s) => s.authSession);
  const permissions = useSettingsPermissions(guild);
  const visible = useAccess(() => !!id && isJoinedGuild(id) && canViewGuildContent(id));
  if (message.channel_id !== channel.id || (message.guild_id && channel.guild_id && message.guild_id !== channel.guild_id)) return null;
  const disqualified = message.type === MessageType.GUILD_DISCOVERY_DISQUALIFIED;
  const restored = message.type === MessageType.GUILD_DISCOVERY_REQUALIFIED;
  const icon = disqualified || restored
    ? <img alt="" src={assetURL(disqualified ? "49dd33256719a93e.svg" : "5c56b22c17556059.svg")} />
    : <CircleErrorIcon size="custom" width={20} height={20} color="var(--text-feedback-warning)" />;
  const key = disqualified ? "bYdG3f" : restored ? "tu6tOR" : message.type === MessageType.GUILD_DISCOVERY_GRACE_PERIOD_INITIAL_WARNING ? "vzfXql" : "/TfvyR";
  return <SystemRow message={message} compact={compact} icon={icon}>
    <span className="discoveryNotice">{tx(key, {
      guildName: visible && guild ? guild.name : t("wBceYP"), onClickGuild: "guild", onClick: "settings",
      $link: (children, key, action) => {
        if (!guild || !owner || !visible) return <span key={key}>{children}</span>;
        const valid = () => owner === useUserStore.getState().authSession && isJoinedGuild(guild.id) && canViewGuildContent(guild.id);
        if (action === "guild") return <a key={key} href={channelPath(guild.id)} onClick={(event) => {
          event.preventDefault();
          if (valid()) navigateToGuild(guild.id);
        }}>{children}</a>;
        if (action !== "settings" || !(permissions & Permissions.MANAGE_GUILD)) return <span key={key}>{children}</span>;
        return <button key={key} type="button" className="wc-focus-ring" onClick={() => {
          if (valid()) openGuildSettings(guild.id, "access-discoverable");
        }}>{children}</button>;
      },
    })}</span>
  </SystemRow>;
}

const reports = {
  [MessageType.REPORT_TO_MOD_DELETED_MESSAGE]: ["4023i8", TrashIcon],
  [MessageType.REPORT_TO_MOD_TIMEOUT_USER]: ["90r/sR", ClockWarningIcon],
  [MessageType.REPORT_TO_MOD_KICK_USER]: ["FAJmJV", UserMinusIcon],
  [MessageType.REPORT_TO_MOD_BAN_USER]: ["komFTv", HammerIcon],
  [MessageType.REPORT_TO_MOD_CLOSED_REPORT]: ["UE81zV", CheckmarkSmallIcon],
} as const;

export function ReportOutcome({ message, channel, values, compact }: NoticeProps & { values: FormatValues }) {
  const mention = message.mentions[0];
  const target = useUser(mention?.id) ?? mention;
  const member = useMember(channel.guild_id, target?.id);
  if (message.channel_id !== channel.id || (message.guild_id && channel.guild_id !== message.guild_id)) return null;
  const [key, Icon] = reports[message.type as keyof typeof reports];
  if (key !== "4023i8" && key !== "UE81zV" && !target) return null;
  return <SystemRow message={message} compact={compact} icon={<Icon size="sm" />}>
    {tx(key, {
      actorName: values.username, actorHook: values.usernameHook,
      targetName: target && displayName(target, member),
      targetHook: (_text, key) => target && <Username key={key} channel={channel} user={target} />,
    })}
  </SystemRow>;
}
