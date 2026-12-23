import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { getCurrentUser, useUserStore } from "@/stores";
import type { CommandOptionValue } from "@/stores/actions/composer";
import { createScheduledMessage } from "@/stores/actions/scheduledMessages";
import { messageLengthLimit } from "@/discord/nitroPerk";
import { outgoingContent } from "../content";
import { openSchedule } from "../Schedule";
import { explainScheduleFailure } from "../scheduleErrors";
import { requireBuiltin } from "./builtins";

export function openCommandSchedule(channel: Channel, options: CommandOptionValue[], input: {
  active(): boolean;
  onSuccess(timestamp: string): void;
  onCancel(): void;
}) {
  const message = options.find((option) => option.name === "message");
  if (!message || !("value" in message) || typeof message.value !== "string" || !message.value) throw new Error(t("JZJQL2"));
  const content = outgoingContent(message.value, channel.guild_id ?? null, { channelId: channel.id });
  const { users, currentUserId } = useUserStore.getState();
  const current = () => input.active() && useUserStore.getState().users === users;
  function validate() {
    if (!currentUserId) throw new Error(t("IYKTTc"));
    requireBuiltin(channel, "schedule");
    const maximum = messageLengthLimit(getCurrentUser()?.premium_type);
    if (content.length > maximum) throw new Error(t("ycEPx/", { maximum }));
  }
  validate();
  openSchedule({
    onCancel: () => { if (current()) input.onCancel(); },
    onSubmit: async (timestamp) => {
      if (!current()) return;
      validate();
      try {
        await createScheduledMessage(channel.id, timestamp, { content });
      } catch (error) {
        if (!current() || !explainScheduleFailure(error)) throw error;
        return input.onCancel();
      }
      if (current()) input.onSuccess(timestamp);
    },
  });
}
