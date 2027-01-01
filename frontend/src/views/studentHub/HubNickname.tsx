import { useEffect, useId, useRef, useState, type SubmitEvent } from "react";
import { Button, Modal, TextInput } from "@/components/common";
import { useModalOpen } from "@/components/common/Modal";
import { t } from "@/i18n";
import { errorText } from "@/platform/native";
import { getCurrentUserId, useGuild, useMember } from "@/stores";
import { api } from "@/stores/actions/messages";

const asked = new Set<string>();

function HubNickname({ guildId, name, onClose }: { guildId: string; name: string; onClose: () => void }) {
  const [nick, setNick] = useState(""), [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const formId = useId();
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await api("PATCH", `/guilds/${guildId}/members/@me`, { nick });
      onClose();
    } catch (reason) { setError(errorText(reason)); setBusy(false); }
  }
  return <Modal title={t("d+6kzl", { guildName: name })} size="medium" onClose={onClose} footer={<>
    <Button variant="secondary" onClick={onClose}>{t("ETE/oC")}</Button>
    <Button type="submit" form={formId} submitting={busy} disabled={busy}>{t("Np4yXU")}</Button>
  </>}>
    <form id={formId} onSubmit={(event) => void submit(event)}>
      <TextInput autoFocus label={t("pt6jhx")} placeholder={t("RfWvWI")} description={t("VAaqfF")} value={nick} onChange={setNick} error={error} disabled={busy} />
    </form>
  </Modal>;
}

export function HubNicknamePrompt({ guildId }: { guildId: string }) {
  const account = getCurrentUserId();
  const guild = useGuild(guildId), member = useMember(guildId, account);
  const key = `${account}:${guildId}`;
  const [open, setOpen] = useState(false), opened = useRef(false), busy = useModalOpen();
  const wanted = guild?.features.includes("HUB") === true && member != null && member.nick == null;
  useEffect(() => {
    if (opened.current || busy || !wanted || asked.has(key)) return;
    opened.current = true;
    asked.add(key);
    setOpen(true);
  }, [wanted, busy, key]);
  return open && guild ? <HubNickname guildId={guildId} name={guild.name} onClose={() => setOpen(false)} /> : null;
}
