import { useState } from "react";
import { Button, Modal, TextArea } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { getLocale, t, type MessageKey } from "@/i18n";
import { getSelectedMembers, selectMembers } from "@/stores/actions/bulkBan";
import { findListedMembers, MAX_LISTED_MEMBERS, memberListEntries, type MemberList } from "@/stores/actions/bulkModeration";
import { requestMembers } from "@/stores/actions/members";

const reasons: Record<MemberList["unmatched"][number]["reason"], MessageKey> = { outside: "J63jJO", ambiguous: "wCQ7ar", missing: "s5752J" };

function FoundNotice({ found: { ids, unmatched } }: { found: MemberList }) {
  const count = ids.length;
  if (!unmatched.length) return <InlineNotice role="status">{t("AKXptd", { count })}</InlineNotice>;
  const names = new Intl.ListFormat(getLocale()).format(unmatched.map(({ text, reason }) => t(reasons[reason], { entry: text })));
  return <InlineNotice type="warning">{t("4v3Uck", { count, unmatched: names })}</InlineNotice>;
}

export function SelectByList({ guildId, close }: { guildId: string; close(): void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<MemberList>();
  function change(value: string) {
    setText(value);
    setError("");
    setFailed(false);
    setFound(undefined);
  }
  async function find() {
    const entries = memberListEntries(text);
    if (!entries.length) return setError(t("BGdrAB"));
    if (entries.length > MAX_LISTED_MEMBERS) return setError(t("8B1n+M", { max: MAX_LISTED_MEMBERS }));
    setBusy(true);
    try { setFound(await findListedMembers(guildId, entries)); } catch { setFailed(true); }
    setBusy(false);
  }
  function select(ids: string[]) {
    requestMembers(guildId, ids);
    selectMembers(guildId, [...getSelectedMembers(guildId), ...ids]);
    close();
  }
  return <Modal title={t("57SgYx")} subtitle={t("X7ClgM", { max: MAX_LISTED_MEMBERS })} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    {found ? <Button disabled={!found.ids.length} onClick={() => select(found.ids)}>{t("b6K+9r", { count: found.ids.length })}</Button>
      : <Button submitting={busy} disabled={!text.trim()} onClick={() => void find()}>{t("hPpw6H")}</Button>}
  </>}>
    <div className="selectByList">
      {failed ? <InlineNotice type="critical" role="alert">{t("oQQn8z")}</InlineNotice> : found && <FoundNotice found={found} />}
      <TextArea label={t("qQBqNv")} rows={6} autoFocus disabled={busy} value={text} error={error} onChange={change} />
    </div>
  </Modal>;
}
