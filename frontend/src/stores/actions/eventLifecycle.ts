import { t } from "@/i18n";
import { Permissions, STAGE_MODERATOR } from "@/utils/permissions";
import { getChannel } from "../channel";
import { emit } from "../dispatcher";
import { eventStartAt } from "../eventRecurrence";
import { Active, Completed, getGuildEvent, getGuildEvents, Scheduled, Stage, type ScheduledEvent } from "../events";
import { canInChannel } from "../permission";
import { getStage } from "../stage";
import { canControlEvent, canEditEvent, canViewEvent } from "./events";
import { useUserStore } from "../user";
import { requestInSession } from "./messages";
import { endStage, saveStage } from "./stage";

export const startWindow = 15 * 60_000;

export function activeChannelEvent(channelId: string): ScheduledEvent | undefined {
  const guildId = getChannel(channelId)?.guild_id;
  if (!guildId) return;
  return getGuildEvents(guildId).find((event) => event.status === Active && event.channel_id === channelId && canViewEvent(event));
}

export function eventStage(event: ScheduledEvent) {
  if (event.entity_type !== Stage || !event.channel_id) return;
  const stage = getStage(event.channel_id);
  if (stage?.guild_id === event.guild_id && stage.guild_scheduled_event_id === event.id &&
      (event.entity_id == null || event.entity_id === stage.id)) return stage;
}

function controlsStage(event: ScheduledEvent) {
  return event.channel_id != null && canInChannel(Permissions.CONNECT | STAGE_MODERATOR, event.channel_id);
}

export function canStartEvent(event: ScheduledEvent, early = false) {
  if (!canEditEvent(event)) return false;
  const start = eventStartAt(event);
  if (start == null || (!early && !(start <= Date.now() + startWindow))) return false;
  if (!event.channel_id) return true;
  if (activeChannelEvent(event.channel_id)) return false;
  if (event.entity_type === Stage) return controlsStage(event) && !getStage(event.channel_id);
  return canInChannel(Permissions.CONNECT, event.channel_id);
}

export function canEndEvent(event: ScheduledEvent) {
  return event.status === Active && canControlEvent(event) &&
    (event.entity_type !== Stage || (controlsStage(event) && !!eventStage(event)));
}

function sameOccurrence(event: ScheduledEvent, current: ScheduledEvent) {
  return event === current || (current.id === event.id && current.guild_id === event.guild_id &&
    current.channel_id === event.channel_id && current.entity_type === event.entity_type &&
    current.scheduled_start_time === event.scheduled_start_time && eventStartAt(current) === eventStartAt(event));
}

export function sameEventDetails(event: ScheduledEvent, current: ScheduledEvent) {
  return sameOccurrence(event, current) && current.name === event.name &&
    current.privacy_level === event.privacy_level && current.entity_metadata?.location === event.entity_metadata?.location;
}

function sameDate(event: ScheduledEvent) {
  const current = getGuildEvent(event.guild_id, event.id);
  if (current && sameOccurrence(event, current)) return current;
}

async function changeStatus(event: ScheduledEvent, status: typeof Active | typeof Completed, beforeWrite?: () => void) {
  const path = `/guilds/${event.guild_id}/scheduled-events/${event.id}`;
  const { body: saved } = await requestInSession<ScheduledEvent>("PATCH", path, { status }, undefined, undefined, undefined, beforeWrite);
  if (saved?.id !== event.id || saved.guild_id !== event.guild_id || saved.channel_id !== event.channel_id ||
      saved.entity_type !== event.entity_type) throw new Error(t("+gWbn7"));
  const next = status === Completed && event.recurrence_rule && saved.status === Scheduled &&
    Date.parse(saved.scheduled_start_time) > Date.parse(event.scheduled_start_time);
  if (!next && saved.status !== status) throw new Error(t("+gWbn7"));
  const current = sameDate(event);
  if (current?.status !== event.status) return;
  emit("GUILD_SCHEDULED_EVENT_UPDATE", next ? saved : {
    guild_id: event.guild_id, id: event.id, status, entity_id: saved.entity_id ?? current.entity_id,
  });
}

export async function startEvent(event: ScheduledEvent, notify = false) {
  const current = getGuildEvent(event.guild_id, event.id);
  if (!current || event.status !== Scheduled || !sameEventDetails(event, current) || !canStartEvent(current, true)) {
    throw new Error(t("RW4lJz"));
  }
  if (current.entity_type === Stage && current.channel_id) {
    const stage = await saveStage(current.channel_id, undefined, current.name, notify, current.id);
    const latest = sameDate(current);
    if (!latest || getStage(current.channel_id)?.id !== stage.id) return;
    if (latest.status === Scheduled) {
      emit("GUILD_SCHEDULED_EVENT_UPDATE", { guild_id: current.guild_id, id: current.id, status: Active, entity_id: stage.id });
    }
  } else {
    await changeStatus(current, Active);
  }
  const active = getGuildEvent(event.guild_id, event.id);
  if (active?.status === Active && sameEventDetails(event, active) && canViewEvent(active)) return active;
}

export async function endEvent(event: ScheduledEvent): Promise<void> {
  const { authSession } = useUserStore.getState();
  const stage = eventStage(event);
  function validate() {
    const current = getGuildEvent(event.guild_id, event.id);
    if (useUserStore.getState().authSession !== authSession || !current || event.status !== Active || !sameEventDetails(event, current) ||
        current.entity_id !== event.entity_id || !canEndEvent(current) || eventStage(current) !== stage) throw new Error(t("RW4lJz"));
  }
  if (stage) await endStage(stage, validate);
  else await changeStatus(event, Completed, validate);
}
