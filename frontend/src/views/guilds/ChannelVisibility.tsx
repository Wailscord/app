import { RadioGroup } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { isThread, useCurrentUser } from "@/stores";
import { channelVisibilityLocked, useAccess } from "@/stores/channelAccess";
import type { channelSettingsForm, ChannelDraft } from "@/stores/actions/channelSettings";
import { ToggleSetting } from "@/views/settings/ui";
import { ControlField } from "./settings/fields";

export function ChannelVisibility({ channel, form, change, disabled }: {
  channel: Channel; form: ReturnType<typeof channelSettingsForm>; change: (draft: ChannelDraft) => void; disabled: boolean;
}) {
  const locked = useAccess(() => channelVisibilityLocked(channel));
  const me = useCurrentUser();
  if (!form.hasAgeRestriction) return isThread(channel) && <ToggleSetting title={t("TvUHTb")} subtitle={t("ddWXHa")} value={form.spoiler}
    disabled={disabled || locked} onChange={(spoiler) => change({ spoiler })} />;
  return <ControlField label={t("yLB4y2")} className="channelVisibility" disabled={disabled || locked}>
    <RadioGroup<typeof form.visibility> aria-label={t("yLB4y2")} value={form.visibility}
      disabled={disabled || locked} onChange={(value) => change({ nsfw: value === "nsfw", spoiler: value === "spoiler" })}
      options={[
        { value: "none", label: t("OtnNJE"), description: t("a5/7hX") },
        { value: "spoiler", label: t("TvUHTb"), description: t("ddWXHa") },
        ...(me?.nsfw_allowed !== false || form.nsfw
          ? [{ value: "nsfw" as const, label: t("Es25Yf"), description: t("9eUgwR") }] : []),
      ]} />
    {channel.linked_lobby != null && <InlineNotice type="warning">{t("EvavKG")}</InlineNotice>}
  </ControlField>;
}
