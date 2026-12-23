import { ChannelType } from "@/discord/types";
import { snowflake } from "@/utils/snowflake";
import { getChannel } from "../channel";
import { useLurkingStore } from "../lurking";
import { getSelectedChannelId, getSelectedGuildId } from "../selected";
import { acknowledgeGroupWarning, groupWarningDismissed, restriction, type Restriction } from "../sharedSpaces";
import { useUserStore } from "../user";
import { privatePanelSession } from "./privatePanelSession";

export function reviewSelectedGroup(id: string, mounted: () => boolean) {
  const channel = getChannel(id);
  const selected = () => getSelectedGuildId() == null && getSelectedChannelId() === id;
  if (!selected() || !snowflake(id) || channel?.type !== ChannelType.GROUP_DM || channel.guild_id != null ||
      channel.blocked_user_warning_dismissed === true || !channel.recipient_ids?.length || groupWarningDismissed(id)) return;
  const recipients = channel.recipient_ids;
  const peers = new Map<string, Restriction>();
  for (const user of recipients) {
    const kind = restriction(user);
    if (kind) peers.set(user, kind);
  }
  if (!peers.size) return;
  const { currentUserId, authSession } = useUserStore.getState();
  const { connected, generation } = useLurkingStore.getState();
  if (!currentUserId || !authSession || !connected) return;
  const session = privatePanelSession(() => mounted() && selected());
  const { owner_id, application_id } = channel;
  let handled = false;

  function current() {
    const latest = getChannel(id);
    const user = useUserStore.getState();
    const gateway = useLurkingStore.getState();
    if (!selected() || user.currentUserId !== currentUserId || user.authSession !== authSession || !gateway.connected ||
        gateway.generation !== generation || latest?.type !== ChannelType.GROUP_DM || latest.guild_id != null ||
        latest.owner_id !== owner_id || latest.application_id !== application_id || (!handled && latest.blocked_user_warning_dismissed === true)) return false;
    const ids = latest.recipient_ids;
    return ids?.length === recipients.length && recipients.every(user => ids.includes(user) && peers.get(user) === restriction(user));
  }

  function check() {
    if (!current()) throw new DOMException("The selected group changed", "AbortError");
  }

  async function decide(action: "stay" | "leave") {
    if (handled) return false;
    session.assertCurrent();
    check();
    handled = true;
    acknowledgeGroupWarning(id);
    void session.request("POST", `/channels/${id}/blocked-user-warning-dismissal`, undefined, undefined, check).catch(() => undefined);
    if (action === "leave") await session.request("DELETE", `/channels/${id}`, undefined, { silent: ["true"] }, check);
    return true;
  }
  return { peers, current, decide };
}
