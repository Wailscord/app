import { compareIds, snowflake } from "@/utils/snowflake";
import { isHistoryMessage, MessageType } from "@/views/chat/constants";
import { getChannel } from "../channel";
import { canReadHistory } from "../channelAccess";
import { getOrCreate } from "../core";
import { on } from "../dispatcher";
import { getGuild } from "../guild";
import { useLurkingStore } from "../lurking";
import { type ClientMessage, useMessageStore } from "../message";
import { useUserStore } from "../user";
import { canWriteIncident, getIncident, type GuildIncident } from "./guildIncidents";
import { privatePanelSession } from "./privatePanelSession";

export const resolutionChoices = [
  { reason: "LEGITIMATE_ACTIVITY", label: "yeaXw5" },
  { reason: "DM_SPAM", label: "o++3B8" },
  { reason: "JOIN_RAID", label: "UfHAwZ" },
  { reason: "OTHER", label: "K3UWeR" },
] as const;
export type ResolutionReason = typeof resolutionChoices[number]["reason"];

type Detection = Pick<GuildIncident, "raid" | "spam">;
export interface IncidentResolution {
  guildId: string;
  matches(incident: Detection): boolean;
  current(): boolean;
  submit(selected: readonly ResolutionReason[]): Promise<void>;
}

interface ResolutionState {
  liveAlert?: { id: string; channelId: string };
  pending: boolean;
  accepted?: Detection & { alertId: string | null };
}
const resolutions = new Map<string, ResolutionState>();
const newResolution = (): ResolutionState => ({ pending: false });
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => resolutions.clear());
on<{ id: string }>("GUILD_DELETE", ({ id }) => { resolutions.delete(id); });

function isAlert(message: ClientMessage, guildId: string, channelId: string) {
  return message.type === MessageType.AUTO_MODERATION_ACTION && message.channel_id === channelId &&
    (message.guild_id == null || message.guild_id === guildId) && isHistoryMessage(message) && snowflake(message.id) &&
    message.embeds?.some((embed) => embed.type === "auto_moderation_notification");
}

on<ClientMessage>("MESSAGE_CREATE", (message) => {
  if (message.type !== MessageType.AUTO_MODERATION_ACTION) return;
  const channelId = message.channel_id;
  const guildId = getChannel(channelId)?.guild_id;
  if (!guildId || !isAlert(message, guildId, channelId)) return;
  const state = getOrCreate(resolutions, guildId, newResolution);
  if (compareIds(message.id, state.liveAlert?.id) > 0) state.liveAlert = { id: message.id, channelId };
});
on<{ channel_id: string; id?: string; ids?: string[] }>(["MESSAGE_DELETE", "MESSAGE_DELETE_BULK"], ({ channel_id, id, ids }) => {
  const guildId = getChannel(channel_id)?.guild_id;
  if (!guildId) return;
  const state = resolutions.get(guildId);
  const alert = state?.liveAlert;
  if (state && alert?.channelId === channel_id && (id === alert.id || ids?.includes(alert.id))) delete state.liveAlert;
});

function latestAlertId(guildId: string, { liveAlert }: ResolutionState) {
  const channel = getChannel(liveAlert?.channelId);
  let latest = liveAlert && channel?.guild_id === guildId && canReadHistory(channel) ? liveAlert.id : null;
  for (const [channelId, { messages }] of useMessageStore.getState().channels) {
    const source = getChannel(channelId);
    if (source?.guild_id !== guildId || !canReadHistory(source)) continue;
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i];
      if (compareIds(message.id, latest) <= 0) break;
      if (isAlert(message, guildId, channelId)) {
        latest = message.id;
        break;
      }
    }
  }
  return latest;
}

export function reviewIncidentResolution(guildId: string, mounted: () => boolean, alert?: string): IncidentResolution | undefined {
  const guild = getGuild(guildId);
  if (!guild || !canWriteIncident(guildId)) return;
  const { raid, spam } = getIncident(guild);
  if (!alert && !raid && !spam) return;
  const state = getOrCreate(resolutions, guildId, newResolution);
  const matches = (incident: Detection) => incident.raid === raid && incident.spam === spam;
  const alertId = alert ?? latestAlertId(guildId, state);
  const duplicate = () => state.pending || !!state.accepted && matches(state.accepted) && (!alert || state.accepted.alertId === alert);
  if (duplicate()) return;
  const { authSession } = useUserStore.getState();
  const { generation, sessionId } = useLurkingStore.getState();
  function current() {
    const gateway = useLurkingStore.getState();
    return authSession === useUserStore.getState().authSession && generation === gateway.generation && sessionId === gateway.sessionId &&
      resolutions.get(guildId) === state && canWriteIncident(guildId);
  }
  const session = privatePanelSession(() => mounted() && current());
  function beforeWrite() {
    const live = getGuild(guildId);
    if (!live || !matches(getIncident(live)) || !alert && latestAlertId(guildId, state) !== alertId) {
      throw new DOMException("The incident changed", "AbortError");
    }
  }
  async function submit(selected: readonly ResolutionReason[]) {
    session.assertCurrent();
    if (duplicate()) throw new DOMException("Already submitted", "AbortError");
    const reason = resolutionChoices.find((choice) => selected.includes(choice.reason))?.reason ?? "OTHER";
    state.pending = true;
    try {
      const receipt = await session.request("POST", `/guilds/${guildId}/auto-moderation/false-alarm`,
        { alert_message_id: alertId, reason }, undefined, beforeWrite);
      session.assertCurrent();
      if (receipt != null) throw new Error("Unexpected incident resolution receipt");
      state.accepted = { raid, spam, alertId };
    } finally { state.pending = false; }
  }
  return { guildId, matches, current, submit };
}
