import { useEffect, useMemo, useRef } from "react";
import { Select, Text } from "@/components/common";
import type { Guild, User } from "@/discord/types";
import { t, useLocale } from "@/i18n";
import { useMemberStore } from "@/stores/member";
import { activePrimaryGuild, selectableTags, type TagOption } from "@/stores/primaryGuild";
import { guildIconURL } from "@/utils/cdn";
import { guildAcronym } from "@/views/guilds/ordering";
import { TagLabel } from "@/views/guilds/ServerTag";
import { ProfileSection } from "./ProfileSection";
import { useSettingsModal } from "./store";

export function TagChoice({ option }: { option: TagOption }) {
  const url = guildIconURL(option, 32);
  return <span className="profileTag-choice">
    {url ? <img alt="" src={url} width={32} height={32} /> : <span aria-hidden>{guildAcronym(option.name)}</span>}
    <Text tag="span" lineClamp={1}>{option.name}</Text>
    <TagLabel tag={option} size={16} />
  </span>;
}

export function useProfileTag(guilds: readonly Guild[], user: User, draft: string | null | undefined) {
  const saved = activePrimaryGuild(user)?.identity_guild_id ?? null;
  const value = draft === undefined ? saved : draft;
  const locale = useLocale();
  const version = useMemberStore((s) => s.v);
  const choices = useMemo(() => selectableTags(guilds, user, value), [guilds, user, value, version, locale]);
  const selected = value ? choices.get(value) : undefined;
  return { value, saved, selected, choices, invalid: !!value && !selected && value !== saved };
}

export function ServerTagSetting({ tag, disabled, change }: {
  tag: ReturnType<typeof useProfileTag>; disabled: boolean; change: (id: string | null) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { choices, value, saved } = tag;
  const options = useMemo(() => Array.from(choices.values(), (option) => ({
    value: option.id, label: <TagChoice option={option} />,
  })), [choices]);
  useEffect(() => {
    const { adoptTag, nonce } = useSettingsModal.getState();
    if (!adoptTag) return;
    const frame = requestAnimationFrame(() => {
      if (useSettingsModal.getState().nonce !== nonce) return;
      useSettingsModal.setState({ adoptTag: undefined });
      ref.current?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  if (!options.length && !saved && !value) return null;
  return <ProfileSection ref={ref} title={t("Pdd1nd")} description={t("mlZ6Jx")}><div className="profileTag-setting">
    <Select aria-label={t("Pdd1nd")} options={options} value={value} onChange={change} maxVisibleItems={8}
      disabled={disabled} onClear={() => change(null)} placeholder={t("oPPY7R")} />
    {tag.invalid && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{t("RW4lJz")}</Text>}
  </div></ProfileSection>;
}
