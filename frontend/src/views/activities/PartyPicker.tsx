import { useState } from "react";
import { Avatar, Button, Heading, Modal, SearchBar, Text } from "@/components/common";
import { t } from "@/i18n";
import { userAvatarURL } from "@/utils/cdn";
import { useRecipients, type InviteRecipient } from "./activityInvite";

interface Props {
  account: string;
  app: { id: string; name: string };
  send(row: InviteRecipient): Promise<void>;
  onClose(): void;
}

export function PartyPicker({ account, app, send: invite, onClose }: Props) {
  const [query, search] = useState("");
  const [limit, setLimit] = useState(40);
  const [selected, select] = useState<InviteRecipient>();
  const [sent, setSent] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const rows = useRecipients(account, app.id, query, limit, "party");
  const title = t("2tN7ih", { name: app.name });
  async function send(row: InviteRecipient) {
    if (busy || sent.includes(row.key)) return;
    setBusy(true);
    try {
      await invite(row);
      setSent([...sent, row.key]);
    } catch { setFailed(true); }
    finally { setBusy(false); select(undefined); }
  }
  if (selected) return <Modal key="confirm" title={title} size="small" onClose={() => select(undefined)} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={() => select(undefined)}>{t("ETE/oC")}</Button>
    <Button submitting={busy} onClick={() => void send(selected)}>{t("BcAABv")}</Button>
  </>}>
    <div className="activityInviteReview">
      <Heading variant="heading-md/semibold"><bdi>{selected.label}</bdi></Heading>
      {selected.detail && <Text color="text-subtle"><bdi>{selected.detail}</bdi></Text>}
      <Text>{selected.user ? "This sends a direct message with your game invitation." : "Everyone in this conversation can see and use your invitation."}</Text>
    </div>
  </Modal>;
  return <Modal key="choose" title={title} subtitle={<>{t("qSHshq")}: {app.id}</>} onClose={onClose}
    footer={<Button onClick={onClose}>{t("XYt3Al")}</Button>}>
    <SearchBar query={query} onChange={(value) => { search(value); setLimit(40); }} placeholder={t("5h0QOP")} />
    {failed && <Text color="text-feedback-critical" role="alert">{t("I9hCsP")}</Text>}
    <div className="activityInviteList scroller-thin" onScroll={({ currentTarget: list }) => {
      if (rows.length === limit && list.scrollHeight - list.scrollTop - list.clientHeight < 120) setLimit(limit + 40);
    }}>
      {!rows.length && <Text color="text-subtle">{t("FVJt+8")}</Text>}
      {rows.map((row, i) => <div key={row.key}>
        {row.playing && !i && <Heading variant="heading-sm/semibold">{t("HBJiRR", { name: app.name })}</Heading>}
        {!row.playing && rows[i - 1]?.playing && <Heading variant="heading-sm/semibold">{t("Jf0OOQ")}</Heading>}
        <div className="activityInviteRow">
          {row.user && <Avatar size={32} src={userAvatarURL(row.user, false, 64)} />}
          <div className="activityInviteDestination"><Text variant="body-md/semibold"><bdi>{row.label}</bdi></Text>
            {row.detail && <Text variant="body-sm/normal" color="text-subtle"><bdi>{row.detail}</bdi></Text>}
          </div>
          <Button size="small" variant="secondary" disabled={sent.includes(row.key)} onClick={() => { setFailed(false); select(row); }}>
            {t(sent.includes(row.key) ? "i6A1Xw" : "6F9ivu")}
          </Button>
        </div>
      </div>)}
    </div>
  </Modal>;
}
