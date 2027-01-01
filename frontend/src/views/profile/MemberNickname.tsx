import { useEffect, useRef, useState } from "react";
import { Button, Modal, Text, TextButton, TextInput } from "@/components/common";
import type { User } from "@/discord/types";
import { t } from "@/i18n";
import { DiscordAPIError, api } from "@/stores/actions/messages";
import { useAccess } from "@/stores/channelAccess";
import { getMember } from "@/stores";
import { displayName } from "@/utils";
import { moderationRights } from "./perms";
import "./moderation.css";

type FieldErrors = Partial<Record<"nick" | "username", { _errors?: { message?: string }[] }>>;

function nicknameError(error: unknown) {
  if (!(error instanceof DiscordAPIError)) return t("+gWbn7");
  const fields = error.body.errors as FieldErrors | undefined;
  const field = fields?.nick ?? fields?.username;
  return field ? field._errors?.[0]?.message || t("xex86n") : error.message;
}

export function MemberNickname({ guildId, user, onClose }: { guildId: string; user: User; onClose: () => void }) {
  const saved = getMember(guildId, user.id)?.nick ?? "";
  const allowed = useAccess(() => moderationRights(guildId, user.id)?.nickname === true);
  const [nick, setNick] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null), active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  async function submit() {
    if (busy || !allowed) return;
    if (nick === saved) { onClose(); return; }
    setBusy(true);
    setError("");
    try {
      await api("PATCH", `/guilds/${guildId}/members/${user.id}`, { nick });
      if (active.current) onClose();
    } catch (reason) {
      if (active.current) { setError(nicknameError(reason)); setBusy(false); }
    }
  }
  return <Modal title={t("dilOF6")} size="small" dismissable={!busy} onClose={onClose} footer={<>
    <Button variant="secondary" disabled={busy} onClick={onClose}>{t("ETE/oC")}</Button>
    <Button type="submit" form="member-nickname" submitting={busy} disabled={!allowed}>{t("R3BPH+")}</Button>
  </>}>
    <form id="member-nickname" className="memberNickname" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      {allowed && <Text className="memberNicknameNote">{t("dq3At2")}</Text>}
      <TextInput inputRef={input} label={t(allowed ? "621LJD" : "EyA4q5")} autoFocus spellCheck={false} maxLength={32} disabled={!allowed} value={nick}
        placeholder={displayName(user)} error={error} onChange={setNick} />
      {saved && allowed && <TextButton textVariant="body-sm/normal" onClick={() => { setNick(""); input.current?.focus(); }}>{t("aE02Rz")}</TextButton>}
    </form>
  </Modal>;
}
