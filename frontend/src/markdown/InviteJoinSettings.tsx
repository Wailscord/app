import { useId, useState } from "react";
import { Clickable, Switch, Text, TextInput } from "@/components/common";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, SettingsIcon } from "@/icons";
import { refreshed } from "@/stores/copyRefresh";
import type { Invite } from "@/stores/actions/guilds";
import { api } from "@/stores/actions/messages";
import { sharesActivityByDefault } from "@/stores/actions/activityPrivacy";
import { dmDefaultRestricted, setJoinPermissions } from "@/stores/actions/privacy";
import { getMember, useMemberStore } from "@/stores/member";
import { useUserStore } from "@/stores/user";
import { setting, useUserSetting } from "@/stores/userSettings";
import "./inviteJoinSettings.css";

export interface JoinSettings { nickname: string; messages: boolean; activity: boolean }

export function joinSettings(memberCount?: number): JoinSettings {
  return { nickname: "", messages: !dmDefaultRestricted(), activity: sharesActivityByDefault(memberCount) };
}

export async function saveJoinSettings(guildId: string, { nickname, messages, activity }: JoinSettings) {
  const { authSession, currentUserId } = useUserStore.getState();
  const current = () => useUserStore.getState().authSession === authSession;
  if (nickname.trim()) {
    const rename = () => {
      if (!current()) return unsubscribe();
      const member = getMember(guildId, currentUserId);
      if (!member || member.pending) return;
      unsubscribe();
      void api("PATCH", `/guilds/${guildId}/members/@me`, { nick: nickname }).catch(() => undefined);
    };
    const unsubscribe = useMemberStore.subscribe(rename);
    rename();
  }
  await setJoinPermissions(guildId, messages, activity);
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <div className="inviteJoinToggle">
    <Text variant="body-sm/medium" aria-hidden>{label}</Text>
    <Switch aria-label={label} checked={checked} onChange={onChange} />
  </div>;
}

export function InviteJoinSettings({ invite, value, onChange, disabled }: {
  invite: Invite; value: JoinSettings; onChange: (value: JoinSettings) => void; disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const sharing = useUserSetting(() => setting("status", "showCurrentGame") !== false);
  return <div className="inviteJoinSettings">
    <Clickable className="inviteJoinHeader" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
      <SettingsIcon size="refresh_sm" />
      <span>
        <Text variant="body-sm/medium">{t("A5wHQ/")}</Text>
        <Text variant="body-xs/medium" color="text-subtle">{t("UKCSEd")}</Text>
      </span>
      <ChevronSmallDownIcon size="sm" className={open ? "inviteJoinOpen" : undefined} />
    </Clickable>
    {open && <fieldset id={id} className="inviteJoinBody" disabled={disabled}>
      {invite.is_nickname_changeable && <TextInput label={t(refreshed("me1lRk", "U9EFrK"))} placeholder={t("09Q8yp")} maxLength={32}
        value={value.nickname} onChange={(nickname) => onChange({ ...value, nickname })} />}
      <Toggle label={t("/2ed37")} checked={value.messages} onChange={(messages) => onChange({ ...value, messages })} />
      {sharing && <Toggle label={t(refreshed("bN4m1G", "X1QfBD"))} checked={value.activity} onChange={(activity) => onChange({ ...value, activity })} />}
    </fieldset>}
  </div>;
}
