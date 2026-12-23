import type { MouseEvent, ReactNode } from "react";
import { openContextMenu, Text } from "@/components/common";
import type { Channel, User } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ContextMenu } from "@/components/common";
import { channelPath, navigate } from "@/router";
import { getChannel } from "@/stores";
import { isDeveloperMode, useUserSetting } from "@/stores/userSettings";
import { ChannelContextMenu } from "@/views/menus/ChannelContextMenu";
import { copyText } from "@/views/menus/shared";
import { UserContextMenu } from "@/views/profile/UserContextMenu";
import { providers } from "@/views/settings/connectionProviders";
import { channelName, type ResolvedLog } from "./resolve";
import { titleKey } from "./titles";

type Menu = (event: MouseEvent) => void;

function UserName({ user, onContextMenu }: { user: User; onContextMenu?: Menu }) {
  return <span className="auditUser" onContextMenu={onContextMenu}>
    <Text tag="span" variant="body-md/normal">{user.username}</Text>
    {user.discriminator && user.discriminator !== "0" && <Text tag="span" variant="body-xs/normal" className="auditDiscriminator">#{user.discriminator}</Text>}
  </span>;
}

const userMenu = (user: User, guildId: string): Menu => (event) =>
  openContextMenu(event, (close) => <UserContextMenu user={user} guildId={guildId} onClose={close} />);

export function AuditTitle({ log, guildId, leave }: { log: ResolvedLog; guildId: string; leave(): void }) {
  const channelMenu = (channel: Channel): Menu => (event) => openContextMenu(event, (close) => <ChannelContextMenu channel={channel} onClose={close}
    jump={() => { leave(); navigate(channelPath(guildId, channel.id)); }} />);
  const developer = useUserSetting(isDeveloperMode);
  const key = titleKey(log, !!log.member);
  if (!key) return null;
  const { user, target, member, channel, options } = log;
  const actor = () => user ? <UserName key="user" user={user} onContextMenu={userMenu(user, guildId)} />
    : options.integration_type != null ? providers[options.integration_type]?.[0] ?? t("n+olu7") : t("30mdIx");
  const copyMenu: Menu = (event) => openContextMenu(event, (close) => <ContextMenu onClose={close} aria-label={t("ogxXGq")}
    items={[{ type: "item", id: "devmode-copy-id", label: t("rCazna"), action: () => copyText(log.targetId ?? log.id) }]} />);
  const targetMenu = () => {
    const place = log.targetType === "channel" || log.targetType === "overwrite";
    const known = place ? getChannel(log.targetId) : undefined;
    if (known?.guild_id === guildId) return channelMenu(known);
    return place && developer ? copyMenu : undefined;
  };
  const named = (children: ReactNode, id: string) => typeof target === "object"
    ? <UserName key={id} user={target} onContextMenu={userMenu(target, guildId)} />
    : <span key={id} onContextMenu={targetMenu()}>{children}</span>;
  return <div className="auditTitleText">{tx(key, {
    user: "", target: typeof target === "object" ? target.username : target, subtarget: log.subtarget,
    channel: typeof channel === "object" ? channelName(channel) : channel, member: "",
    count: Number(options.members_removed) || options.count || "", uniqueCount: options.unique_count ?? "",
    userHook: actor, targetHook: named,
    memberHook: (_, id) => member ? <UserName key={id} user={member} onContextMenu={userMenu(member, guildId)} /> : <span key={id}>{t("30mdIx")}</span>,
    channelHook: (children, id) => <span key={id} onContextMenu={typeof channel === "object" ? channelMenu(channel) : undefined}>{children}</span>,
  })}</div>;
}
