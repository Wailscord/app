import { useEffect, useState } from "react";
import { Button, Modal, Spinner, Text } from "@/components/common";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { can, getChannel, getCurrentUserId, useChannel, useGuild } from "@/stores";
import { deletionBlock } from "@/stores/actions/channelProtection";
import { deleteChannel, deletePostStarter, getChannelDeletion } from "@/stores/actions/channels";
import { loadRoleCounts, useRoleCounts } from "@/stores/actions/roleMembers";
import { channelAccessMask, gatedBySubscription } from "@/stores/actions/serverOnboardingPromptsChannels";
import { isForumPost, isThread, isVoiceChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { useGuildEvents } from "@/stores/events";
import { getEveryoneRole, useSortedRoles } from "@/stores/guild";
import { hasPermission, parsePermissions, Permissions } from "@/utils/permissions";
import { ConjureRemoval } from "./ConjureRemoval";
import { canOpenGuildTab } from "./settings/access";

type Block = NonNullable<Awaited<ReturnType<typeof deletionBlock>>>;
interface Props {
  channel: Channel;
  close(): void;
  leaveSettings?(): void;
}

function CannotDelete({ guild, block, close, leaveSettings }: Omit<Props, "channel"> & { guild: Guild; block: Block }) {
  const page = block === "updates" ? "community" : "onboarding";
  async function go() {
    const { openGuildSettings } = await import("./settings");
    if (!canOpenGuildTab(guild.id, page)) return;
    close();
    leaveSettings?.();
    openGuildSettings(guild.id, page);
  }
  return <Modal title={t("TY/V+H")} size="small" onClose={close} footer={<Button onClick={close}>{t("BddRzS")}</Button>}>
    <Text>{tx(block === "updates" ? "kB1f+3" : block === "todo" ? "/rjozD" : "Nf5ptw", {
      reason: t("1B1/NB"), onClick: page, $link: (children, key) => canOpenGuildTab(guild.id, page) ?
        <button key={key} type="button" className="guildSafetyLink wc-focus-ring" onClick={go}>{children}</button> : children,
    })}</Text>
  </Modal>;
}

function useSubscriberCount(guild: Guild, channel: Channel) {
  const counts = useRoleCounts(guild.id);
  const roles = useSortedRoles(guild.id);
  const gated = !!gatedBySubscription(guild)?.(channel);
  useEffect(() => {
    if (gated) void loadRoleCounts(guild.id).catch(() => { });
  }, [gated, guild.id]);
  if (!gated || !counts) return 0;
  const mask = channelAccessMask(channel);
  const base = parsePermissions(getEveryoneRole(guild.id)?.permissions);
  const everyone = channel.permission_overwrites?.find(item => item.id === guild.id);
  const inherit = !(base & Permissions.VIEW_CHANNEL) && !(parsePermissions(everyone?.deny) & mask);
  let total = 0;
  for (const role of roles) {
    if (!role.tags?.subscription_listing_id) continue;
    const row = channel.permission_overwrites?.find(item => item.type === 0 && item.id === role.id);
    if (hasPermission(parsePermissions(row?.allow), mask) || inherit && hasPermission(parsePermissions(role.permissions), mask)) {
      total += counts.get(role.id) ?? 0;
    }
  }
  return total;
}

function DeleteConfirmation({ channel, guild, deletion, close, leaveSettings }: Props & { guild: Guild; deletion: "channel" | "message" }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const events = useGuildEvents(guild.id);
  const count = isVoiceChannel(channel) ? events.filter(event => event.channel_id === channel.id).length : 0;
  const subscribers = useSubscriberCount(guild, channel);
  const post = isForumPost(channel, getChannel(channel.parent_id));
  const title = t(deletion === "message" ? "xwMqD7" : post ? "nEOg1N" : isThread(channel) ? "H7vTe2" : channel.type === ChannelType.GUILD_CATEGORY ? "ifbXnL" : "8D8Rsb");
  const description = post ? deletion === "message" ? tx("RUHcyk") :
    tx(channel.owner_id === getCurrentUserId() && !can(Permissions.MANAGE_THREADS, channel) ? "6/pY2+" : "su3voL", { postName: channel.name ?? "" }) :
    tx(subscribers ? "+qkiT9" : "a6Gz9J", { channelName: channel.name ?? "", numGuildRoleSubscriptionMembers: subscribers });
  async function confirm() {
    setBusy(true);
    try {
      if (deletion === "message") await deletePostStarter(channel.id);
      else await deleteChannel(channel.id);
      close();
      leaveSettings?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("4sILBU"));
      setBusy(false);
    }
  }
  return <Modal title={title} size="small" onClose={close} footer={<>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
    <Button variant="danger" submitting={busy} onClick={confirm}>{title}</Button>
  </>}>
    <Text>{description}</Text>
    {count > 0 && <Text>{tx("Ze005A", { count })}</Text>}
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
  </Modal>;
}

export function DeleteChannelModal({ channel: initial, close, leaveSettings }: Props) {
  const channel = useChannel(initial.id);
  const guild = useGuild(initial.guild_id);
  const deletion = useAccess(() => getChannelDeletion(initial.id));
  const [block, setBlock] = useState<Block | "loading" | "failed" | undefined>("loading");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!channel || !guild || !deletion || channel.guild_id !== guild.id || channel.type !== initial.type) { close(); return; }
    let live = true;
    setBlock("loading");
    deletionBlock(channel.id).then(result => { if (live) setBlock(result); }, () => { if (live) setBlock("failed"); });
    return () => { live = false; };
  }, [initial.type, channel, guild, deletion, close, attempt]);
  if (!guild || !channel || !deletion) return null;
  if (block === "loading" || block === "failed") return <Modal title={t("8D8Rsb")} size="small" onClose={close}>
    {block === "loading" ? <Spinner /> : <><Text role="alert">{t("4sILBU")}</Text><Button onClick={() => retry(attempt + 1)}>{t("w3ND8L")}</Button></>}
  </Modal>;
  if (block) return <CannotDelete guild={guild} block={block} close={close} leaveSettings={leaveSettings} />;
  const confirm = <DeleteConfirmation channel={channel} guild={guild} deletion={deletion} close={close} leaveSettings={leaveSettings} />;
  if (channel.type !== ChannelType.GUILD_APP) return confirm;
  return <ConjureRemoval guildId={guild.id} source={{ kind: "channel", channel }} close={close} removed={() => { close(); leaveSettings?.(); }}>
    {confirm}
  </ConjureRemoval>;
}
