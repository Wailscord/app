import { Text } from "@/components/common";
import type { Channel, Message } from "@/discord/types";
import { tx } from "@/i18n";
import { UserCheckIcon } from "@/icons";
import { useChannel } from "@/stores/channel";
import { useIsIgnored, useRelationship } from "@/stores/relationship";
import { useCurrentUser, useUser } from "@/stores/user";
import { Username } from "../Header";
import { friendAcceptedData } from "./friendAcceptedCopy";
import { SystemRow } from "./SystemRow";

type Props = { message: Message; channel: Channel; compact: boolean };

export function FriendAcceptedMessage({ message, channel, compact }: Props) {
  const current = useChannel(channel.id);
  const id = current?.recipient_ids?.[0] ?? current?.recipients?.[0]?.id;
  useCurrentUser();
  useUser(id);
  useRelationship(id ?? "");
  useIsIgnored(id ?? "");
  const data = friendAcceptedData(message, channel);
  if (!data) return null;
  const { user, own, note, username } = data;
  const label = note ? own ? "IquUXd" : "ZOZy2q" : own ? "S6PRsh" : "H/9Tlj";
  return <SystemRow message={message} compact={compact} icon={<UserCheckIcon size="sm" color="var(--status-positive)" />}>
    {tx(label, {
      username, usernameHook: (_children, key) => <Username key={key} user={user} channel={channel} />,
      note: note && <Text key="note" tag="span" variant="body-md/medium" color="text-strong">{note}</Text>,
    })}
  </SystemRow>;
}
