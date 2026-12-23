import { useMemo, useState } from "react";
import { Button, Checkbox, CopyButton, Modal, SearchBar, Text, TextArea } from "@/components/common";
import { t } from "@/i18n";
import { errorText } from "@/platform/native";
import { getChannel, getCurrentUserId, getFriendNickname, getGuild, getRelationships, getUser, isBlockedOrIgnored, isFriend, isPrivateChannel, useChannelStore, useCurrentUser, useGuildStore, useRelationshipStore, useUserStore } from "@/stores";
import { openPrivateChannel } from "@/stores/actions/misc";
import { sendMessage } from "@/stores/actions/messages";
import { createNonce } from "@/utils/snowflake";
import { displayName, privateChannelName } from "@/utils/names";
import { canForwardTo, searchDestinations, type Destination } from "@/views/chat/message/forwarding";

export interface MusicShareTarget { kind: "song" | "artist"; shareUrl: string; title: string; subtitle?: string | null; imageUrl?: string }
export function ShareMusic({ target, onClose }: { target: MusicShareTarget; onClose: () => void }) {
  const me = useCurrentUser();
  const channels = useChannelStore((state) => state.v);
  const guilds = useGuildStore((state) => state.v);
  const users = useUserStore((state) => state.v);
  const relationships = useRelationshipStore((state) => state.v);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [delivery] = useState(() => new Map<string, { channelId?: string; nonce: string; sent: boolean }>());
  const destinations = useMemo(() => {
    const rows: Destination[] = [];
    const known = new Set<string>();
    for (const channel of useChannelStore.getState().channels.values()) {
      if (!canForwardTo(channel)) continue;
      const privateChannel = isPrivateChannel(channel);
      const recipients = channel.recipient_ids?.flatMap((id) => getUser(id) ?? []) ?? channel.recipients ?? [];
      if (privateChannel) recipients.forEach((user) => known.add(user.id));
      const name = privateChannel ? privateChannelName(channel, recipients, getFriendNickname) : channel.name;
      if (!name) continue;
      const guild = getGuild(channel.guild_id)?.name;
      rows.push({ id: channel.id, name, channel, guild, search: `${name} ${guild ?? ""}`.toLocaleLowerCase() });
    }
    for (const relationship of getRelationships()) {
      if (!isFriend(relationship.id) || known.has(relationship.id) || isBlockedOrIgnored(relationship.id)) continue;
      const user = getUser(relationship.id) ?? relationship.user;
      if (user.id === me?.id || user.system) continue;
      const name = displayName(user, null, relationship);
      rows.push({ id: user.id, name, user, search: `${name} ${user.username}`.toLocaleLowerCase() });
    }
    return rows;
  }, [channels, guilds, users, relationships, me?.id]);
  const results = searchDestinations(destinations, query);
  const limit = me?.premium_type === 2 ? 4000 : 2000;
  const content = `${target.shareUrl}\n\n${comment}`;
  async function send() {
    if (!selected.length || pending || content.length > limit || !me) return;
    const account = me.id;
    setPending(true); setError("");
    try {
      for (const id of selected) {
        if (getCurrentUserId() !== account) throw new DOMException("The Discord session changed", "AbortError");
        let item = delivery.get(id);
        if (item?.sent) continue;
        const row = destinations.find((destination) => destination.id === id);
        if (!row || row.user && isBlockedOrIgnored(row.user.id)) throw new Error(t("iufib1"));
        item ??= { nonce: createNonce(), sent: false };
        delivery.set(id, item);
        item.channelId ??= row.channel?.id ?? await openPrivateChannel(id, false, "Server Hub");
        const channel = getChannel(item.channelId);
        if (!channel || !canForwardTo(channel)) throw new Error(t("RW4lJz"));
        const message = await sendMessage(item.channelId, content, { nonce: item.nonce, optimistic: false, location: "Server Hub", allowedMentions: { parse: [] } });
        if (!message) throw new Error(t("iufib1"));
        item.sent = true;
      }
      onClose();
    } catch (err) { setError(errorText(err)); }
    finally { setPending(false); }
  }
  return <Modal title={t("Ej3B3Y")} onClose={onClose} dismissable={!pending} footer={<>
    <CopyButton text={target.shareUrl} label={t("L/PwZf")} variant="secondary" />
    <Button disabled={!selected.length || pending || content.length > limit || !me} submitting={pending} onClick={() => void send()}>{t(error ? "w3ND8L" : "TXNS7S")}</Button>
  </>}><div className="hubWidgetForm">
    <div className="hubSharePreview">{target.imageUrl && <img src={target.imageUrl} alt="" />}<div><Text variant="body-md/semibold">{target.title}</Text>{target.subtitle && <Text color="text-subtle">{target.subtitle}</Text>}</div></div>
    <SearchBar query={query} onChange={setQuery} placeholder={t("5h0QOP")} />
    <div className="hubShareDestinations">{results.map((row) => <Checkbox key={row.id} checked={selected.includes(row.id)} disabled={pending || delivery.get(row.id)?.sent || selected.length >= 10 && !selected.includes(row.id)} onChange={(checked) => setSelected(checked ? [...selected, row.id] : selected.filter((id) => id !== row.id))}>{row.name}{row.guild && <Text tag="span" color="text-subtle"> {row.guild}</Text>}</Checkbox>)}{!results.length && <Text>{t("V6nAfF")}</Text>}</div>
    <TextArea label={t("COGMNC")} value={comment} disabled={pending || delivery.size > 0} onChange={setComment} maxLength={Math.max(0, limit - target.shareUrl.length - 2)} />
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
  </div></Modal>;
}
